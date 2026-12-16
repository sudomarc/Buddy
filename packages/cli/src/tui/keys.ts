import { StringDecoder } from "node:string_decoder";

export type KeyName =
  | "char"
  | "enter"
  | "backspace"
  | "delete"
  | "up"
  | "down"
  | "left"
  | "right"
  | "home"
  | "end"
  | "escape"
  | "tab"
  | "ctrl+a"
  | "ctrl+c"
  | "ctrl+d"
  | "ctrl+e"
  | "ctrl+l"
  | "ctrl+u"
  | "ctrl+w";

export interface Key {
  name: KeyName;
  /** The typed character, present only for `char`. */
  char?: string;
}

const ESCAPE_TIMEOUT_MS = 40;

export interface RawInput extends NodeJS.EventEmitter {
  isTTY?: boolean;
  setRawMode?: (mode: boolean) => void;
}

/**
 * Reads key presses from a raw terminal stream.
 *
 * The reader owns no terminal state; the caller enables raw mode so the same
 * reader can be driven by a test double.
 */
export class KeyReader {
  private readonly decoder = new StringDecoder("utf8");
  private buffer = "";
  private readonly queue: Key[] = [];
  private pending: ((key: Key) => void) | undefined;
  private pendingReject: ((error: Error) => void) | undefined;
  private escapeTimer: NodeJS.Timeout | undefined;
  private closed = false;
  private readonly cancelListeners = new Set<() => void>();
  private readonly emergencyListeners = new Map<string, Set<() => void>>();
  private emergencyBuffer = "";

  constructor(private readonly stream: RawInput) {
    this.stream.on("data", this.onData);
    this.stream.on("end", this.onEnd);
  }

  /** Waits for the next key press. */
  next(signal?: AbortSignal): Promise<Key> {
    if (signal?.aborted) {
      return Promise.reject(signal.reason instanceof Error ? signal.reason : new Error("Input aborted."));
    }
    const queued = this.queue.shift();
    if (queued) return Promise.resolve(queued);
    if (this.closed) return Promise.reject(new Error("Input stream closed."));
    return new Promise<Key>((resolve, reject) => {
      const cleanup = (): void => signal?.removeEventListener("abort", onAbort);
      const onResolve = (key: Key): void => { cleanup(); resolve(key); };
      const onReject = (error: Error): void => { cleanup(); reject(error); };
      const onAbort = (): void => {
        if (this.pending !== onResolve) return;
        this.pending = undefined;
        this.pendingReject = undefined;
        cleanup();
        reject(signal?.reason instanceof Error ? signal.reason : new Error("Input aborted."));
      };
      this.pending = onResolve;
      this.pendingReject = onReject;
      signal?.addEventListener("abort", onAbort, { once: true });
    });
  }

  close(): void {
    this.closed = true;
    this.stream.off("data", this.onData);
    this.stream.off("end", this.onEnd);
    if (this.escapeTimer) clearTimeout(this.escapeTimer);
    const reject = this.pendingReject;
    this.pending = undefined;
    this.pendingReject = undefined;
    reject?.(new Error("Input stream closed."));
  }

  private readonly onData = (chunk: Buffer | string): void => {
    this.buffer += typeof chunk === "string" ? chunk : this.decoder.write(chunk);
    this.drain();
  };

  private readonly onEnd = (): void => {
    this.closed = true;
    const reject = this.pendingReject;
    this.pending = undefined;
    this.pendingReject = undefined;
    reject?.(new Error("Input stream closed."));
  };

  private drain(): void {
    for (;;) {
      const extracted = extractKey(this.buffer);
      if (!extracted) break;
      this.buffer = this.buffer.slice(extracted.length);
      this.push(extracted.key);
    }
    if (this.buffer === "\u001b" && this.escapeTimer === undefined) {
      this.escapeTimer = setTimeout(() => {
        this.escapeTimer = undefined;
        if (this.buffer === "\u001b") {
          this.buffer = "";
          this.push({ name: "escape" });
        }
      }, ESCAPE_TIMEOUT_MS);
      this.escapeTimer.unref?.();
    }
  }

  /**
   * Registers a listener for the interrupt key.
   *
   * While a listener is registered the interrupt key is consumed by the
   * listener instead of the normal key queue, so an in-flight turn can be
   * cancelled without the key also reaching the line editor.
   */
  onCancel(listener: () => void): () => void {
    this.cancelListeners.add(listener);
    return () => {
      this.cancelListeners.delete(listener);
    };
  }

  /** Consume an emergency slash command even while another consumer waits on next(). */
  onEmergencyCommand(command: string, listener: () => void): () => void {
    if (!command.startsWith("/") || command.length < 2) {
      throw new TypeError("Emergency commands must be slash-prefixed.");
    }
    const listeners = this.emergencyListeners.get(command) ?? new Set<() => void>();
    listeners.add(listener);
    this.emergencyListeners.set(command, listeners);
    return () => {
      listeners.delete(listener);
      if (listeners.size === 0) this.emergencyListeners.delete(command);
      if (this.emergencyListeners.size === 0) this.flushEmergencyBuffer();
    };
  }

  private push(key: Key): void {
    if (key.name === "ctrl+c" && this.cancelListeners.size > 0) {
      this.flushEmergencyBuffer();
      for (const listener of [...this.cancelListeners]) listener();
      return;
    }

    if (this.emergencyListeners.size > 0) {
      if (key.name === "char" && key.char !== undefined) {
        const candidate = this.emergencyBuffer + key.char;
        if ([...this.emergencyListeners.keys()].some((command) => command.startsWith(candidate))) {
          this.emergencyBuffer = candidate;
          return;
        }
        this.flushEmergencyBuffer();
        this.pushNormal(key);
        return;
      }
      if (key.name === "enter" && this.emergencyBuffer.length > 0) {
        const listeners = this.emergencyListeners.get(this.emergencyBuffer);
        if (listeners) {
          this.emergencyBuffer = "";
          for (const listener of [...listeners]) listener();
          return;
        }
      }
      this.flushEmergencyBuffer();
    }

    this.pushNormal(key);
  }

  private flushEmergencyBuffer(): void {
    const pending = this.emergencyBuffer;
    this.emergencyBuffer = "";
    for (const char of pending) this.pushNormal({ name: "char", char });
  }

  private pushNormal(key: Key): void {
    const resolve = this.pending;
    if (resolve) {
      this.pending = undefined;
      this.pendingReject = undefined;
      resolve(key);
      return;
    }
    this.queue.push(key);
  }
}

/** Extracts one key press from the front of a buffer, if one is complete. */
export function extractKey(buffer: string): { key: Key; length: number } | undefined {
  if (buffer.length === 0) return undefined;
  const first = buffer[0];

  if (first === "\u001b") {
    if (buffer.length === 1) return undefined;
    const second = buffer[1];
    if (second === "[" || second === "O") {
      const final = findSequenceEnd(buffer, 2);
      if (final === undefined) return undefined;
      const sequence = buffer.slice(0, final + 1);
      return { key: mapControlSequence(sequence), length: final + 1 };
    }
    return { key: { name: "escape" }, length: 1 };
  }

  switch (first) {
    case "\r":
    case "\n":
      return { key: { name: "enter" }, length: 1 };
    case "\u007f":
    case "\b":
      return { key: { name: "backspace" }, length: 1 };
    case "\t":
      return { key: { name: "tab" }, length: 1 };
    case "\u0001":
      return { key: { name: "ctrl+a" }, length: 1 };
    case "\u0003":
      return { key: { name: "ctrl+c" }, length: 1 };
    case "\u0004":
      return { key: { name: "ctrl+d" }, length: 1 };
    case "\u0005":
      return { key: { name: "ctrl+e" }, length: 1 };
    case "\u000c":
      return { key: { name: "ctrl+l" }, length: 1 };
    case "\u0015":
      return { key: { name: "ctrl+u" }, length: 1 };
    case "\u0017":
      return { key: { name: "ctrl+w" }, length: 1 };
    default:
      break;
  }

  const codePoint = buffer.codePointAt(0);
  if (codePoint === undefined) return undefined;
  const character = String.fromCodePoint(codePoint);
  return { key: { name: "char", char: character }, length: character.length };
}

function findSequenceEnd(buffer: string, start: number): number | undefined {
  for (let index = start; index < buffer.length; index += 1) {
    const code = buffer.charCodeAt(index);
    if (code >= 0x40 && code <= 0x7e) return index;
  }
  return undefined;
}

function mapControlSequence(sequence: string): Key {
  const final = sequence[sequence.length - 1] ?? "";
  switch (final) {
    case "A":
      return { name: "up" };
    case "B":
      return { name: "down" };
    case "C":
      return { name: "right" };
    case "D":
      return { name: "left" };
    case "H":
      return { name: "home" };
    case "F":
      return { name: "end" };
    case "~": {
      const parameter = sequence.slice(2, -1).split(";")[0];
      if (parameter === "3") return { name: "delete" };
      if (parameter === "1" || parameter === "7") return { name: "home" };
      if (parameter === "4" || parameter === "8") return { name: "end" };
      return { name: "escape" };
    }
    default:
      return { name: "escape" };
  }
}

/**
 * Reads lines from a stream that is not in raw mode.
 *
 * The reader keeps the remainder of a chunk, so several lines delivered in one
 * read are not lost between calls.
 */
export class LineReader {
  private buffer = "";
  private readonly lines: string[] = [];
  private waiting: ((line: string | undefined) => void) | undefined;
  private ended = false;

  constructor(private readonly stream: NodeJS.EventEmitter) {
    this.stream.on("data", this.onData);
    this.stream.on("end", this.onEnd);
  }

  /** Waits for the next line, or undefined at the end of the stream. */
  next(): Promise<string | undefined> {
    const queued = this.lines.shift();
    if (queued !== undefined) return Promise.resolve(queued);
    if (this.ended) return Promise.resolve(undefined);
    return new Promise((resolve) => {
      this.waiting = resolve;
    });
  }

  close(): void {
    this.stream.off("data", this.onData);
    this.stream.off("end", this.onEnd);
  }

  private readonly onData = (chunk: Buffer | string): void => {
    this.buffer += typeof chunk === "string" ? chunk : chunk.toString("utf8");
    let newline = this.buffer.indexOf("\n");
    while (newline !== -1) {
      const line = this.buffer.slice(0, newline).replace(/\r$/, "");
      this.buffer = this.buffer.slice(newline + 1);
      this.deliver(line);
      newline = this.buffer.indexOf("\n");
    }
  };

  private readonly onEnd = (): void => {
    this.ended = true;
    if (this.buffer.length > 0) {
      const line = this.buffer.replace(/\r$/, "");
      this.buffer = "";
      this.deliver(line);
    }
    this.finish();
  };

  private deliver(line: string): void {
    const waiting = this.waiting;
    if (waiting) {
      this.waiting = undefined;
      waiting(line);
      return;
    }
    this.lines.push(line);
  }

  private finish(): void {
    const waiting = this.waiting;
    if (waiting) {
      this.waiting = undefined;
      waiting(undefined);
    }
  }
}

/** Reads a single line from a stream that is not in raw mode. */
export function readLine(stream: NodeJS.EventEmitter): Promise<string | undefined> {
  return new Promise((resolve) => {
    let buffer = "";
    const onData = (chunk: Buffer | string) => {
      buffer += typeof chunk === "string" ? chunk : chunk.toString("utf8");
      const newline = buffer.indexOf("\n");
      if (newline !== -1) {
        cleanup();
        resolve(buffer.slice(0, newline).replace(/\r$/, ""));
      }
    };
    const onEnd = () => {
      cleanup();
      resolve(buffer.length > 0 ? buffer.replace(/\r$/, "") : undefined);
    };
    const cleanup = () => {
      stream.off("data", onData);
      stream.off("end", onEnd);
    };
    stream.on("data", onData);
    stream.on("end", onEnd);
  });
}
