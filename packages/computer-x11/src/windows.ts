export interface NativeWindow {
  id: string;
  numericId: number;
  desktop: number;
  pid: number;
  x: number;
  y: number;
  width: number;
  height: number;
  className: string;
  title: string;
}

const windowLine = /^(0x[0-9a-fA-F]+)\s+(-?\d+)\s+(\d+)\s+(-?\d+)\s+(-?\d+)\s+(\d+)\s+(\d+)\s+(\S+)\s+(\S+)\s*(.*)$/;

/** Parses the tabular output of `wmctrl -l -p -G -x`. */
export function parseWindowList(output: string): NativeWindow[] {
  const windows: NativeWindow[] = [];
  for (const line of output.split(/\r?\n/)) {
    if (!line.trim()) continue;
    const match = windowLine.exec(line);
    if (!match) throw new Error("The window manager returned an unrecognized window list.");
    const id = normalizeWindowId(match[1] ?? "");
    const numericId = parseWindowId(id);
    windows.push({
      id,
      numericId,
      desktop: Number.parseInt(match[2] ?? "0", 10),
      pid: Number.parseInt(match[3] ?? "0", 10),
      x: Number.parseInt(match[4] ?? "0", 10),
      y: Number.parseInt(match[5] ?? "0", 10),
      width: Number.parseInt(match[6] ?? "0", 10),
      height: Number.parseInt(match[7] ?? "0", 10),
      className: match[8] ?? "",
      title: match[10] ?? "",
    });
  }
  return windows;
}

export function parseWindowId(windowId: string): number {
  if (!/^0x[0-9a-fA-F]{1,8}$/.test(windowId)) {
    throw new TypeError("windowId must be a hexadecimal X11 window identifier.");
  }
  const value = Number.parseInt(windowId.slice(2), 16);
  if (!Number.isSafeInteger(value) || value < 1) {
    throw new TypeError("windowId must identify a real X11 window.");
  }
  return value;
}

export function normalizeWindowId(windowId: string): string {
  return formatWindowId(parseWindowId(windowId));
}

export function formatWindowId(value: number): string {
  if (!Number.isSafeInteger(value) || value < 1 || value > 0xffff_ffff) {
    throw new TypeError("X11 window identifiers must be 32-bit positive integers.");
  }
  return `0x${value.toString(16).padStart(8, "0")}`;
}

export function parseActiveWindowId(output: string): number | undefined {
  const value = Number.parseInt(output.trim(), 10);
  if (!Number.isSafeInteger(value) || value < 1) return undefined;
  return value;
}

/** WM_CLASS is usually `instance.class`; expose the class name as the application. */
export function applicationName(className: string): string {
  const trimmed = className.trim();
  if (!trimmed || trimmed === "N/A") return "unknown";
  const parts = trimmed.split(".").filter(Boolean);
  return parts.at(-1) ?? "unknown";
}
