import { createStyler, detectColorDepth, detectTheme } from "./ansi.js";
import type { TerminalIo } from "./commands.js";
import { KeyReader, LineReader, type RawInput } from "./keys.js";

/**
 * Builds the terminal interface used by the interactive commands.
 *
 * The key reader is shared by every component so that keys typed while a
 * picker is open are not lost between readers.
 */
export function createTerminalIo(
  env: NodeJS.ProcessEnv = process.env,
  input: RawInput = process.stdin,
  output: NodeJS.WriteStream = process.stdout,
): TerminalIo {
  const interactive = input.isTTY === true && env.TERM !== "dumb";
  const styler = createStyler(detectTheme(env), interactive ? detectColorDepth(env) : "none");
  const keys = interactive ? new KeyReader(input) : undefined;
  let lineReader: LineReader | undefined;
  return {
    input,
    output,
    styler,
    interactive,
    ...(keys ? { keys } : {}),
    get lines(): LineReader {
      lineReader ??= new LineReader(input);
      return lineReader;
    },
  };
}

/** Runs a callback with the terminal in raw mode, restoring it afterwards. */
export async function withRawMode<T>(input: RawInput, run: () => Promise<T>): Promise<T> {
  const setRawMode = input.setRawMode?.bind(input);
  if (!setRawMode) return run();
  setRawMode(true);
  try {
    return await run();
  } finally {
    setRawMode(false);
  }
}
