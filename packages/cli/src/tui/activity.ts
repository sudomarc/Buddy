type JsonRecord = Record<string, unknown>;

function isRecord(value: unknown): value is JsonRecord {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function stringValue(args: JsonRecord, key: string): string | undefined {
  const value = args[key];
  return typeof value === "string" ? value : undefined;
}

function displayValue(value: unknown): string {
  if (typeof value === "string") return JSON.stringify(value);
  try {
    const encoded = JSON.stringify(value);
    return encoded === undefined ? String(value) : encoded;
  } catch {
    return "[unavailable]";
  }
}

/** A user-facing action label; internal tool identifiers and raw JSON stay hidden. */
export function describeToolAction(name: string, args: JsonRecord): string {
  const path = stringValue(args, "path");
  switch (name) {
    case "get_time":
      return "Check the current UTC time";
    case "fs_read":
      return "Read file" + (path === undefined ? "" : " · " + displayValue(path));
    case "fs_list":
      return "List directory" + (path === undefined ? "" : " · " + displayValue(path)) + " · one level";
    case "fs_stat":
      return "Inspect file or folder" + (path === undefined ? "" : " · " + displayValue(path));
    case "fs_search": {
      const query = stringValue(args, "query");
      return "Search names" + (query === undefined ? "" : " for " + displayValue(query))
        + (path === undefined ? "" : " in " + displayValue(path));
    }
    case "fs_write":
      return "Write file" + (path === undefined ? "" : " · " + displayValue(path));
    case "fs_delete":
      return "Delete" + (args.recursive === true ? " folder recursively" : " path") + (path === undefined ? "" : " · " + displayValue(path));
    case "shell_run": {
      const command = stringValue(args, "command");
      const cwd = stringValue(args, "cwd");
      return "Run shell command" + (command === undefined ? "" : " · " + displayValue(command))
        + (cwd === undefined ? "" : " in " + displayValue(cwd));
    }
    case "web_fetch": {
      const url = stringValue(args, "url");
      return "Fetch URL" + (url === undefined ? "" : " · " + displayValue(url));
    }
    case "computer_capture_screen":
      return "Capture the desktop screen";
    case "computer_move_pointer":
      return "Move pointer to " + String(args.x ?? "?") + ", " + String(args.y ?? "?");
    case "computer_click_pointer":
      return "Click " + String(args.button ?? "left") + " mouse button";
    case "computer_drag_pointer":
      return "Drag the pointer";
    case "computer_scroll_pointer":
      return "Scroll the desktop";
    case "computer_type_text":
      return "Type text into the desktop";
    case "computer_press_keys":
      return "Press keyboard keys";
    case "computer_list_windows":
      return "List open desktop windows";
    case "computer_focus_window":
      return "Focus a desktop window";
    default:
      return "Run " + name.replace(/[_-]+/g, " ");
  }
}

/** Render exact, reviewable arguments without exposing credential-like values. */
export function describeToolArguments(args: JsonRecord): string[] {
  return Object.entries(args).map(([key, value]) => {
    const label = key.replace(/([a-z0-9])([A-Z])/g, "$1 $2").replace(/[_-]+/g, " ");
    if (/(?:secret|password|token|credential|authorization|cookie|(?:^|[_-])key$|(?:api|private|access|refresh|auth)key)/i.test(key)) {
      return label + ": [hidden]";
    }
    return label + ": " + displayValue(value);
  });
}

/**
 * Summarize successful tool results for the terminal. The original result is
 * still passed unchanged to the agent; only this presentation is condensed.
 */
export function summarizeToolResult(name: string, content: string): string[] {
  let value: unknown;
  try {
    value = JSON.parse(content) as unknown;
  } catch {
    const plain = content.replace(/\u001b\[[0-?]*[ -/]*[@-~]/g, "").replace(/[\u0000-\u001f\u007f]/g, " ");
    return [plain.length > 180 ? plain.slice(0, 179) + "…" : plain || "Tool completed."];
  }

  if (!isRecord(value)) return ["Tool completed."];
  if (name === "get_time" && typeof value.time === "string") {
    return ["Current time (UTC) · " + value.time];
  }
  if (name === "fs_read") {
    const path = typeof value.path === "string" ? value.path : "the requested file";
    return ["File contents read · " + displayValue(path) + " · available to BUDDY for analysis"];
  }
  if (name === "fs_list" && Array.isArray(value.entries)) {
    const entries = value.entries.filter(isRecord);
    const folders = entries.filter((entry) => entry.isDirectory === true).length;
    const files = entries.length - folders;
    const lines = [
      entries.length + " entries · " + folders + (folders === 1 ? " folder" : " folders") + " · " + files + (files === 1 ? " file" : " files"),
    ];
    for (const entry of entries.slice(0, 8)) {
      const nameValue = typeof entry.name === "string" ? entry.name : "unnamed entry";
      const kind = entry.isDirectory === true ? "Folder" : "File";
      const size = entry.isDirectory === true || typeof entry.size !== "number"
        ? ""
        : " · " + formatBytes(entry.size);
      lines.push(kind + " · " + displayValue(nameValue) + size);
    }
    if (entries.length > 8) lines.push("and " + (entries.length - 8) + " more entries");
    return lines;
  }
  if (name === "fs_stat" && isRecord(value.info)) {
    const info = value.info;
    const label = info.isDirectory === true ? "Folder" : "File";
    const fileName = typeof info.name === "string" ? info.name : value.path;
    const lines = [label + " · " + displayValue(fileName)];
    if (typeof info.size === "number") lines.push("Size · " + formatBytes(info.size));
    if (typeof info.modifiedAt === "string") lines.push("Modified · " + info.modifiedAt);
    if (typeof info.permissions === "string") lines.push("Permissions · " + info.permissions);
    return lines;
  }
  if (name === "fs_search" && Array.isArray(value.results)) {
    const results = value.results.filter(isRecord);
    const lines = [results.length + " matching names found"];
    for (const entry of results.slice(0, 8)) {
      const path = typeof entry.path === "string" ? entry.path : "unknown path";
      lines.push(displayValue(path));
    }
    if (results.length > 8) lines.push("and " + (results.length - 8) + " more matches");
    return lines;
  }
  if (name === "fs_write") {
    const path = typeof value.path === "string" ? value.path : "the requested file";
    const bytes = typeof value.bytesWritten === "number" ? " · " + formatBytes(value.bytesWritten) : "";
    return ["File written · " + displayValue(path) + bytes];
  }
  if (name === "fs_delete") {
    const path = typeof value.path === "string" ? value.path : "the requested path";
    return ["Deleted · " + displayValue(path)];
  }
  if (name === "shell_run") {
    const exitCode = typeof value.exitCode === "number" ? value.exitCode : value.signal !== null ? "signal " + String(value.signal) : "unknown";
    const lines = ["Shell command finished · exit " + exitCode + (value.timedOut === true ? " · timed out" : "") + (value.truncated === true ? " · output truncated" : "")];
    const firstOutput = typeof value.stdout === "string" && value.stdout.trim() ? value.stdout.trim() : typeof value.stderr === "string" ? value.stderr.trim() : "";
    if (firstOutput) {
      const cleaned = firstOutput.replace(/\u001b\[[0-?]*[ -/]*[@-~]/g, "").replace(/[\u0000-\u001f\u007f]/g, " ");
      lines.push(cleaned.length > 180 ? cleaned.slice(0, 179) + "…" : cleaned);
    }
    return lines;
  }
  if (name === "web_fetch") {
    const url = typeof value.url === "string" ? value.url : "the requested URL";
    const status = typeof value.status === "number" ? " · HTTP " + value.status : "";
    const bytes = typeof value.bytes === "number" ? " · " + formatBytes(value.bytes) : "";
    const truncated = value.truncated === true ? " · truncated" : "";
    return ["Fetched URL · " + displayValue(url) + status + bytes + truncated];
  }
  if (name === "computer_capture_screen" && value.captured === true) {
    const dimensions = typeof value.width === "number" && typeof value.height === "number"
      ? " · " + value.width + " × " + value.height
      : "";
    return ["Screenshot captured" + dimensions];
  }
  if (typeof value.message === "string") return [value.message];
  if (typeof value.status === "string") return ["Status · " + value.status];
  if (typeof value.success === "boolean") {
    return [value.success ? "Action completed successfully" : "Action did not complete"];
  }
  return ["Tool completed · result returned to BUDDY"];
}

function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 0) return "unknown size";
  if (bytes < 1024) return bytes + " B";
  if (bytes < 1024 * 1024) return (bytes / 1024).toFixed(1) + " KiB";
  return (bytes / (1024 * 1024)).toFixed(1) + " MiB";
}
