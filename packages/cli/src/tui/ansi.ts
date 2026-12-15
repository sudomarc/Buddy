/** Terminal presentation helpers shared by the BUDDY terminal interface. */

export type TerminalTheme = "light" | "dark";
export type ColorDepth = "truecolor" | "ansi256" | "none";

export interface Palette {
  /** Primary accent: mineral green for highlights and the prompt marker. */
  accent: string;
  /** Structural green: headings, rules and provider names. */
  forest: string;
  /** Secondary green used for values and tool results. */
  mineral: string;
  /** De-emphasised text such as hints and timestamps. */
  muted: string;
  /** Errors and destructive labels. */
  danger: string;
  /** Horizontal rules. */
  rule: string;
}

const DARK_PALETTE: Palette = {
  accent: "#b8e56a",
  forest: "#7fbf8f",
  mineral: "#a8c686",
  muted: "#9aa08c",
  danger: "#ff8a7a",
  rule: "#3f4a3c",
};

const LIGHT_PALETTE: Palette = {
  accent: "#4f7a16",
  forest: "#2f5d40",
  mineral: "#6b8e3a",
  muted: "#5b6152",
  danger: "#a3281f",
  rule: "#c9c4b4",
};

/**
 * Picks a palette that stays readable on the terminal background.
 *
 * `COLORFGBG` is the only portable signal available (`fg;bg`), so it decides
 * when it is present. `BUDDY_TUI_THEME` overrides the guess explicitly.
 */
export function detectTheme(env: NodeJS.ProcessEnv = process.env): TerminalTheme {
  const override = env.BUDDY_TUI_THEME?.trim().toLowerCase();
  if (override === "light" || override === "dark") return override;

  const colorFgBg = env.COLORFGBG?.trim();
  if (colorFgBg) {
    const parts = colorFgBg.split(";");
    const background = parts[parts.length - 1]?.trim();
    if (background !== undefined && background !== "") {
      const value = Number.parseInt(background, 10);
      if (Number.isFinite(value) && value >= 0 && value <= 15) return value >= 7 ? "light" : "dark";
    }
  }
  return "dark";
}

export function detectColorDepth(env: NodeJS.ProcessEnv = process.env): ColorDepth {
  if (env.NO_COLOR !== undefined) return "none";
  const term = env.TERM?.trim().toLowerCase();
  if (term === "dumb") return "none";
  const colorTerm = env.COLORTERM?.trim().toLowerCase() ?? "";
  if (colorTerm.includes("truecolor") || colorTerm.includes("24bit")) return "truecolor";
  if (term !== undefined && term.includes("256")) return "ansi256";
  return "ansi256";
}

export interface Styler {
  readonly enabled: boolean;
  accent(text: string): string;
  forest(text: string): string;
  mineral(text: string): string;
  muted(text: string): string;
  danger(text: string): string;
  rule(text: string): string;
  bold(text: string): string;
  heading(text: string): string;
  inverse(text: string): string;
}

export function createStyler(theme: TerminalTheme, depth: ColorDepth): Styler {
  const palette = theme === "light" ? LIGHT_PALETTE : DARK_PALETTE;
  const paint = (color: string) => (text: string) => colorize(text, color, depth);
  const bold = (text: string) => (depth === "none" ? text : `\u001b[1m${text}\u001b[22m`);

  return {
    enabled: depth !== "none",
    accent: paint(palette.accent),
    forest: paint(palette.forest),
    mineral: paint(palette.mineral),
    muted: paint(palette.muted),
    danger: paint(palette.danger),
    rule: paint(palette.rule),
    bold,
    heading: (text: string) => bold(paint(palette.forest)(text)),
    inverse: (text: string) => (depth === "none" ? text : `\u001b[7m${text}\u001b[27m`),
  };
}

function colorize(text: string, hex: string, depth: ColorDepth): string {
  if (depth === "none") return text;
  const [r, g, b] = hexToRgb(hex);
  if (depth === "truecolor") return `\u001b[38;2;${r};${g};${b}m${text}\u001b[39m`;
  return `\u001b[38;5;${rgbToAnsi256(r, g, b)}m${text}\u001b[39m`;
}

function hexToRgb(hex: string): [number, number, number] {
  const value = hex.replace("#", "");
  return [
    Number.parseInt(value.slice(0, 2), 16),
    Number.parseInt(value.slice(2, 4), 16),
    Number.parseInt(value.slice(4, 6), 16),
  ];
}

/** Maps an RGB colour to the closest xterm-256 index. */
export function rgbToAnsi256(r: number, g: number, b: number): number {
  const grayscale = Math.round((r + g + b) / 3);
  if (Math.abs(r - g) < 10 && Math.abs(g - b) < 10) {
    if (grayscale < 8) return 16;
    if (grayscale > 248) return 231;
    return 232 + Math.round(((grayscale - 8) / 247) * 24);
  }

  let best = 16;
  let bestDistance = Number.POSITIVE_INFINITY;
  for (let index = 0; index < 216; index += 1) {
    const level = index % 36;
    const offset = Math.floor(index / 36);
    const cube = level < 36
      ? [
          Math.floor(level / 6) === 0 ? 0 : 55 + (Math.floor(level / 6) - 1) * 40,
          level % 6 === 0 ? 0 : 55 + (level % 6 - 1) * 40,
          offset === 0 ? 0 : 55 + (offset - 1) * 40,
        ]
      : [0, 0, 0];
    const distance = (r - cube[0]!) ** 2 + (g - cube[1]!) ** 2 + (b - cube[2]!) ** 2;
    if (distance < bestDistance) {
      bestDistance = distance;
      best = 16 + index;
    }
  }
  return best;
}

const ANSI_PATTERN = /\u001b\[[0-9;]*[A-Za-z]/g;

/** Removes escape sequences so widths and assertions can work on plain text. */
export function stripAnsi(text: string): string {
  return text.replace(ANSI_PATTERN, "");
}

/** Display width of a string, ignoring escape sequences. */
export function visibleWidth(text: string): number {
  return [...stripAnsi(text)].length;
}

/** Truncates text to a visible width, keeping escape sequences intact. */
export function truncate(text: string, width: number): string {
  if (width <= 0) return "";
  if (visibleWidth(text) <= width) return text;

  const budget = width - 1;
  let visible = 0;
  let output = "";
  let index = 0;
  while (index < text.length && visible < budget) {
    const character = text[index] ?? "";
    if (character === "\u001b") {
      const match = /^\u001b\[[0-9;]*[A-Za-z]/.exec(text.slice(index));
      if (match) {
        output += match[0];
        index += match[0].length;
        continue;
      }
    }
    output += character;
    visible += 1;
    index += character.length;
  }
  return `${output}…`;
}

/** Pads text to a visible width. */
export function padToWidth(text: string, width: number): string {
  const padding = width - visibleWidth(text);
  return padding > 0 ? `${text}${" ".repeat(padding)}` : text;
}

/**
 * Usable terminal width.
 *
 * Some pseudo-terminals report zero columns, so a non-positive value falls
 * back to the default instead of collapsing every line.
 */
export function terminalWidth(output: { columns?: number }, fallback = 80): number {
  const columns = output.columns;
  return typeof columns === "number" && columns > 0 ? columns : fallback;
}
