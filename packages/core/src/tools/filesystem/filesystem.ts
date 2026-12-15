import { readFile, writeFile, appendFile, unlink, mkdir, rm, readdir, stat, copyFile, rename, watch, constants } from "node:fs/promises";
import { resolve, relative, basename, dirname, extname } from "node:path";
import type { FilesystemToolContext, FilesystemToolResult, FileInfo } from "./types.js";
import { createFilesystemTool, resolvePath, validateFileSize } from "./types.js";

/** Read a file. */
export const readTool = createFilesystemTool(
  {
    name: "fs_read",
    description: "Read a file from the filesystem.",
    parameters: {
      type: "object",
      properties: {
        path: { type: "string", description: "Path to file to read" },
        encoding: { type: "string", enum: ["utf8", "base64"], default: "utf8" },
        offset: { type: "integer", minimum: 0, default: 0 },
        length: { type: "integer", minimum: 1, maximum: 10 * 1024 * 1024 },
      },
      required: ["path"],
      additionalProperties: false,
    },
  },
  async (args, context) => {
    const path = resolvePath(args.path as string, context.allowedRoots);
    const encoding = (args.encoding as "utf8" | "base64") || "utf8";
    const offset = (args.offset as number) || 0;
    const length = args.length as number | undefined;

    const handle = await open(path, "r");
    try {
      const statInfo = await stat(path);
      const fileSize = statInfo.size;
      const length = args.length ? Math.min(args.length as number, fileSize - offset) : fileSize - offset;

      if (length <= 0) {
        return { type: "read", path, content: "", encoding: "utf8" };
      }

      const buffer = Buffer.alloc(length);
      await handle.read(buffer, 0, length, offset);
      await handle.close();

      const content = encoding === "base64" ? buffer.toString("base64") : buffer.toString("utf8");
      return { type: "read", path, content, encoding };
    } finally {
      await handle.close();
    }
  }
);

/** Write a file. */
import { open } from "node:fs/promises";

export const writeTool = createFilesystemTool(
  {
    name: "fs_write",
    description: "Write content to a file, creating directories if needed.",
    parameters: {
      type: "object",
      properties: {
        path: { type: "string", description: "Path to file to write" },
        content: { type: "string", description: "Content to write" },
        encoding: { type: "string", enum: ["utf8", "base64"], default: "utf8" },
        createDirs: { type: "boolean", default: true },
      },
      required: ["path", "content"],
      additionalProperties: false,
    },
  },
  async (args, context) => {
    const path = resolvePath(args.path as string, context.allowedRoots);
    const content = args.content as string;
    const encoding = (args.encoding as "utf8" | "base64") || "utf8";
    const createDirs = (args.createDirs as boolean) ?? true;

    const buffer = encoding === "base64" ? Buffer.from(args.content as string, "base64") : Buffer.from(args.content as string, "utf8");
    validateFileSize(buffer.length, context.maxFileSize);

    if ((args.createDirs as boolean) ?? true) {
      await mkdir(dirname(path), { recursive: true });
    }

    await writeFile(path, buffer);
    return { type: "write", path, bytesWritten: buffer.length };
  }
);

/** Append to a file. */
export const appendTool = createFilesystemTool(
  {
    name: "fs_append",
    description: "Append content to a file.",
    parameters: {
      type: "object",
      properties: {
        path: { type: "string", description: "Path to file to append to" },
        content: { type: "string", description: "Content to append" },
        encoding: { type: "string", enum: ["utf8", "base64"], default: "utf8" },
      },
      required: ["path", "content"],
      additionalProperties: false,
    },
  },
  async (args, context) => {
    const path = resolvePath(args.path as string, context.allowedRoots);
    const content = args.content as string;
    const encoding = (args.encoding as "utf8" | "base64") || "utf8";

    const buffer = encoding === "base64" ? Buffer.from(args.content as string, "base64") : Buffer.from(args.content as string, "utf8");
    validateFileSize(buffer.length, context.maxFileSize);

    await appendFile(path, buffer);
    return { type: "append", path, bytesAppended: buffer.length };
  }
);

/** Delete a file or directory. */
export const deleteTool = createFilesystemTool(
  {
    name: "fs_delete",
    description: "Delete a file or directory.",
    parameters: {
      type: "object",
      properties: {
        path: { type: "string", description: "Path to file or directory to delete" },
        recursive: { type: "boolean", default: false },
      },
      required: ["path"],
      additionalProperties: false,
    },
  },
  async (args, context) => {
    const path = resolvePath(args.path as string, context.allowedRoots);
    const recursive = (args.recursive as boolean) ?? false;

    try {
      if (recursive) {
        await rm(path, { recursive: true, force: true });
      } else {
        await unlink(path);
      }
      return { type: "delete", path, success: true };
    } catch (err) {
      const error = err as NodeJS.ErrnoException;
      if (error.code === "ENOENT") {
        return { type: "delete", path, success: false };
      }
      if (error.code === "EISDIR" && !recursive) {
        throw new Error("Path is a directory. Use recursive: true to delete directories.");
      }
      throw err;
    }
  }
);

/** Create a directory. */
export const mkdirTool = createFilesystemTool(
  {
    name: "fs_mkdir",
    description: "Create a directory.",
    parameters: {
      type: "object",
      properties: {
        path: { type: "string", description: "Path to directory to create" },
        recursive: { type: "boolean", default: true },
        mode: { type: "integer", minimum: 0o600, maximum: 0o777, default: 0o755 },
      },
      required: ["path"],
      additionalProperties: false,
    },
  },
  async (args, context) => {
    const path = resolvePath(args.path as string, context.allowedRoots);
    const recursive = (args.recursive as boolean) ?? true;
    const mode = (args.mode as number) ?? 0o755;

    await mkdir(path, { recursive, mode });
    return { type: "mkdir", path, success: true };
  }
);

/** List directory contents. */
export const listTool = createFilesystemTool(
  {
    name: "fs_list",
    description: "List directory contents.",
    parameters: {
      type: "object",
      properties: {
        path: { type: "string", description: "Path to directory to list" },
        recursive: { type: "boolean", default: false },
        includeHidden: { type: "boolean", default: false },
      },
      additionalProperties: false,
    },
  },
  async (args, context) => {
    const path = resolvePath(args.path as string, context.allowedRoots);
    const recursive = (args.recursive as boolean) ?? false;
    const includeHidden = (args.includeHidden as boolean) ?? false;

    const entries = await readdir(path, { withFileTypes: true, recursive });

    const results: FileInfo[] = [];
    for (const entry of entries) {
      if (!includeHidden && entry.name.startsWith(".")) continue;

      const fullPath = resolve(path, entry.name);
      const statInfo = await stat(fullPath);

      results.push({
        path: relative(process.cwd(), fullPath),
        name: entry.name,
        isDirectory: entry.isDirectory(),
        size: statInfo.size,
        modifiedAt: statInfo.mtime.toISOString(),
        permissions: (statInfo.mode & 0o777).toString(8).padStart(3, "0"),
      });
    }

    return { type: "list", path, entries: results };
  }
);

/** Copy a file or directory. */
export const copyTool = createFilesystemTool(
  {
    name: "fs_copy",
    description: "Copy a file or directory.",
    parameters: {
      type: "object",
      properties: {
        source: { type: "string", description: "Source path" },
        destination: { type: "string", description: "Destination path" },
        overwrite: { type: "boolean", default: false },
      },
      required: ["source", "destination"],
      additionalProperties: false,
    },
  },
  async (args, context) => {
    const source = resolvePath(args.source as string, context.allowedRoots);
    const destination = resolvePath(args.destination as string, context.allowedRoots);
    const overwrite = (args.overwrite as boolean) ?? false;

    const statInfo = await stat(source);
    if (statInfo.isDirectory()) {
      // For directories, we need to recursively copy
      // For now, just copy file
      if (!overwrite) {
        try { await stat(destination); throw new Error("Destination exists and overwrite is false"); } catch {}
      }
      await copyFile(source, destination);
    } else {
      if (!overwrite) {
        try { await stat(destination); throw new Error("Destination exists and overwrite is false"); } catch {}
      }
      await copyFile(source, destination);
    }

    return { type: "copy", source, destination, success: true };
  }
);

/** Move/rename a file or directory. */
export const moveTool = createFilesystemTool(
  {
    name: "fs_move",
    description: "Move or rename a file or directory.",
    parameters: {
      type: "object",
      properties: {
        source: { type: "string", description: "Source path" },
        destination: { type: "string", description: "Destination path" },
        overwrite: { type: "boolean", default: false },
      },
      required: ["source", "destination"],
      additionalProperties: false,
    },
  },
  async (args, context) => {
    const source = resolvePath(args.source as string, context.allowedRoots);
    const destination = resolvePath(args.destination as string, context.allowedRoots);
    const overwrite = (args.overwrite as boolean) ?? false;

    if (!overwrite) {
      try { await stat(destination); throw new Error("Destination exists and overwrite is false"); } catch {}
    }

    await rename(source, destination);
    return { type: "move", source, destination, success: true };
  }
);

/** Get file/directory info. */
export const statTool = createFilesystemTool(
  {
    name: "fs_stat",
    description: "Get file or directory information.",
    parameters: {
      type: "object",
      properties: {
        path: { type: "string", description: "Path to get info for" },
      },
      required: ["path"],
      additionalProperties: false,
    },
  },
  async (args, context) => {
    const path = resolvePath(args.path as string, context.allowedRoots);
    const statInfo = await stat(path);

    const info: FileInfo = {
      path: args.path as string,
      name: basename(path),
      isDirectory: statInfo.isDirectory(),
      size: statInfo.size,
      modifiedAt: statInfo.mtime.toISOString(),
      permissions: (statInfo.mode & 0o777).toString(8).padStart(3, "0"),
    };

    return { type: "stat", path, info };
  }
);

/** Search for files. */
export const searchTool = createFilesystemTool(
  {
    name: "fs_search",
    description: "Search for files matching a query.",
    parameters: {
      type: "object",
      properties: {
        path: { type: "string", description: "Directory to search in" },
        query: { type: "string", description: "Search query (substring match on filename)" },
        recursive: { type: "boolean", default: true },
        maxResults: { type: "integer", minimum: 1, maximum: 1000, default: 100 },
      },
      required: ["path", "query"],
      additionalProperties: false,
    },
  },
  async (args, context) => {
    const path = resolvePath(args.path as string, context.allowedRoots);
    const query = (args.query as string).toLowerCase();
    const recursive = (args.recursive as boolean) ?? true;
    const maxResults = (args.maxResults as number) ?? 100;

    const entries = await readdir(path, { withFileTypes: true, recursive });
    const results: Array<{ path: string; matches: string[] }> = [];

    for (const entry of entries) {
      if (results.length >= maxResults) break;
      if (entry.name.toLowerCase().includes(query)) {
        const fullPath = resolve(path, entry.name);
        const relativePath = relative(process.cwd(), fullPath);
        results.push({ path: relativePath, matches: [entry.name] });
      }
    }

    return { type: "search", query, results };
  }
);

/** Register all filesystem tools. */
export function registerFilesystemTools(
  registry: any,
  options: { allowedRoots: string[]; maxFileSize?: number } = { allowedRoots: ["/tmp"] }
): void {
  const tools = [
    readTool,
    writeTool,
    appendTool,
    deleteTool,
    mkdirTool,
    listTool,
    copyTool,
    moveTool,
    statTool,
    searchTool,
  ];

  for (const tool of tools) {
    registry.register(tool);
  }
}

export { resolvePath, validateFileSize };