import type { Styler } from "./ansi.js";
import { terminalWidth, truncate, visibleWidth } from "./ansi.js";
import { type KeyReader, type LineReader, type RawInput } from "./keys.js";

export interface PickerItem {
  value: string;
  label: string;
  detail?: string;
  /** Marks the currently configured choice. */
  current?: boolean;
}

export interface PickerOptions {
  input: RawInput;
  output: NodeJS.WritableStream & { columns?: number };
  styler: Styler;
  /** True when the input is a terminal that can deliver key presses. */
  interactive: boolean;
  /** Shared key reader used when the input is a terminal. */
  keys?: KeyReader;
  /** Reads whole lines when the input is not a terminal. */
  lines: LineReader;
}

/**
 * Asks the user to choose one item.
 *
 * On a terminal the list is navigated with the arrow keys; without a terminal
 * the same list is printed with numbers and read from standard input, so the
 * flow stays usable from scripts and tests.
 */
export async function selectOne(
  title: string,
  items: PickerItem[],
  options: PickerOptions,
): Promise<string | undefined> {
  if (items.length === 0) return undefined;
  if (!options.interactive || !options.keys) return selectFromLine(title, items, options);
  return selectInteractively(title, items, options);
}

async function selectInteractively(
  title: string,
  items: PickerItem[],
  options: PickerOptions,
): Promise<string | undefined> {
  const reader = options.keys;
  if (!reader) return undefined;
  let selected = Math.max(0, items.findIndex((item) => item.current));

  const render = (): void => {
    const lines = renderLines(title, items, selected, options);
    const width = terminalWidth(options.output);
    const rendered = lines.map((line) => fit(line, width));
    options.output.write(`${rendered.join("\n")}\n`);
  };

  const clear = (lineCount: number): void => {
    if (lineCount <= 0) return;
    options.output.write(`\u001b[${lineCount}A`);
    for (let index = 0; index < lineCount; index += 1) {
      options.output.write("\r\u001b[2K\n");
    }
  };

  const lineCount = renderLines(title, items, selected, options).length;
  render();

  for (;;) {
    const key = await reader.next();
    if (key.name === "up" || (key.name === "char" && key.char === "k")) {
      selected = (selected - 1 + items.length) % items.length;
      clear(lineCount);
      render();
      continue;
    }
    if (key.name === "down" || (key.name === "char" && key.char === "j")) {
      selected = (selected + 1) % items.length;
      clear(lineCount);
      render();
      continue;
    }
    if (key.name === "enter") {
      clear(lineCount);
      const item = items[selected];
      options.output.write(`${options.styler.muted("Selected:")} ${options.styler.accent(item?.label ?? "")}\n`);
      return item?.value;
    }
    if (key.name === "escape" || key.name === "ctrl+c") {
      clear(lineCount);
      options.output.write(`${options.styler.muted("Cancelled.")}\n`);
      return undefined;
    }
  }
}

async function selectFromLine(
  title: string,
  items: PickerItem[],
  options: PickerOptions,
): Promise<string | undefined> {
  const lines = renderLines(title, items, -1, options);
  options.output.write(`${lines.join("\n")}\n`);

  for (;;) {
    const answer = await options.lines.next();
    if (answer === undefined) return undefined;
    const trimmed = answer.trim();
    if (trimmed.length === 0) {
      options.output.write(`${options.styler.muted("Cancelled.")}\n`);
      return undefined;
    }
    const index = Number.parseInt(trimmed, 10);
    if (!Number.isInteger(index) || index < 1 || index > items.length) {
      options.output.write(`${options.styler.danger(`Enter a number between 1 and ${items.length}.`)}\n`);
      continue;
    }
    const item = items[index - 1];
    if (!item) return undefined;
    options.output.write(`${options.styler.muted("Selected:")} ${options.styler.accent(item.label)}\n`);
    return item.value;
  }
}

function renderLines(title: string, items: PickerItem[], selected: number, options: PickerOptions): string[] {
  const { styler } = options;
  const lines: string[] = [styler.forest(title)];
  items.forEach((item, index) => {
    const marker = index === selected ? styler.accent("▸") : " ";
    const label = index === selected ? styler.accent(item.label) : item.label;
    const current = item.current ? styler.muted(" (current)") : "";
    const detail = item.detail ? styler.muted(` — ${item.detail}`) : "";
    lines.push(`${marker} ${label}${current}${detail}`);
  });
  lines.push(styler.muted("↑/↓ move · enter select · esc cancel"));
  return lines;
}

function fit(line: string, width: number): string {
  if (visibleWidth(line) <= width) return line;
  return truncate(line, Math.max(0, width - 1));
}
