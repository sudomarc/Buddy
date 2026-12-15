import type { Styler } from "./ansi.js";
import { type KeyReader, type RawInput } from "./keys.js";

export interface PromptOptions {
  input: RawInput;
  output: NodeJS.WriteStream;
  styler: Styler;
  /** True when the input is a terminal that can echo a hidden value. */
  interactive: boolean;
  /** Shared key reader used when the input is a terminal. */
  keys?: KeyReader;
}

/** Reads a visible single-line answer. */
export async function promptText(label: string, options: PromptOptions): Promise<string | undefined> {
  const reader = options.interactive ? options.keys : undefined;
  if (!reader) return undefined;

  let value = "";
  options.output.write(`${label} `);

  for (;;) {
    const key = await reader.next();
    if (key.name === "char" && key.char !== undefined) {
      value += key.char;
      options.output.write(key.char);
      continue;
    }
    if (key.name === "backspace") {
      if (value.length === 0) continue;
      value = value.slice(0, -1);
      options.output.write("\b \b");
      continue;
    }
    if (key.name === "enter") {
      options.output.write("\n");
      return value.trim();
    }
    if (key.name === "ctrl+c" || key.name === "escape") {
      options.output.write(`\n${options.styler.muted("Cancelled.")}\n`);
      return undefined;
    }
  }
}

/**
 * Reads a secret without echoing it.
 *
 * The terminal never receives the value, only one asterisk per character, so
 * the key cannot be recovered from a screen recording or a scrollback buffer.
 * Without a terminal there is no safe way to read a secret, so the caller is
 * expected to use an explicit file or standard-input flow instead.
 */
export async function readSecret(label: string, options: PromptOptions): Promise<string | undefined> {
  const reader = options.interactive ? options.keys : undefined;
  if (!reader) return undefined;

  let value = "";
  options.output.write(`${label} `);

  for (;;) {
    const key = await reader.next();
    if (key.name === "char" && key.char !== undefined) {
      value += key.char;
      options.output.write("*");
      continue;
    }
    if (key.name === "backspace") {
      if (value.length === 0) continue;
      value = value.slice(0, -1);
      options.output.write("\b \b");
      continue;
    }
    if (key.name === "enter") {
      options.output.write("\n");
      return value.trim();
    }
    if (key.name === "ctrl+c" || key.name === "escape") {
      options.output.write(`\n${options.styler.muted("Cancelled.")}\n`);
      return undefined;
    }
  }
}
