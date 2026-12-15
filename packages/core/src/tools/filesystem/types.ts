import type { ToolDefinition } from "../../providers/types.js";
import type { ToolRisk } from "../../security/policy.js";
import type { ToolContext, BuddyTool } from "../types.js";
import { ToolRegistry } from "../types.js";

/** Filesystem tool context with path restrictions. */
export interface FilesystemToolContext extends ToolContext {
  /** Allowed root directories for file operations. */
  allowedRoots: string[];
  /** Maximum file size for read/write operations (bytes). */
  maxFileSize?: number;
}

/** File information. */
export interface FileInfo {
  path: string;
  name: string;
  isDirectory: boolean;
  size: number;
  modifiedAt: string;
  permissions: string;
}

/** Filesystem tool result types. */
export type FilesystemToolResult =
  | { type: "read"; path: string; content: string; encoding: string }
  | { type: "write"; path: string; bytesWritten: number }
  | { type: "append"; path: string; bytesAppended: number }
  | { type: "delete"; path: string; success: boolean }
  | { type: "mkdir"; path: string; success: boolean }
  | { type: "list"; path: string; entries: Array<FileInfo> }
  | { type: "copy"; source: string; destination: string; success: boolean }
  | { type: "move"; source: string; destination: string; success: boolean }
  | { type: "stat"; path: string; info: FileInfo }
  | { type: "search"; query: string; results: Array<{ path: string; matches: string[] }> }
  | { type: "watch"; path: string; events: Array<{ type: string; path: string }> };

/** Create a filesystem tool with standard schema validation. */
export function createFilesystemTool(
  definition: ToolDefinition,
  execute: (args: Record<string, unknown>, context: FilesystemToolContext) => Promise<FilesystemToolResult>,
  risk: ToolRisk = "sensitive"
): BuddyTool {
  return {
    definition,
    risk,
    execute: async (arguments_: Record<string, unknown>, context: ToolContext) => {
      const fsContext = context as FilesystemToolContext;
      return execute(arguments_, fsContext);
    },
  };
}

/** Resolve and validate a path against allowed roots. */
export function resolvePath(path: string, allowedRoots: string[]): string {
  const resolved = path.startsWith("/") ? path : `/${path}`;
  const normalized = resolved.replace(/\/+/g, "/");

  // Check if path is within allowed roots
  const isAllowed = allowedRoots.some((root) => {
    const normalizedRoot = root.endsWith("/") ? root : `${root}/`;
    return normalized === root || normalized.startsWith(normalizedRoot);
  });

  if (!isAllowed) {
    throw new Error(`Path '${path}' is not within allowed roots: ${allowedRoots.join(", ")}`);
  }

  return normalized;
}

/** Validate file size. */
export function validateFileSize(size: number, maxSize: number = 10 * 1024 * 1024): void {
  if (size > maxSize) {
    throw new Error(`File size ${size} exceeds maximum allowed size ${maxSize}`);
  }
}

/** Schema for read arguments. */
export const readSchema = {
  type: "object",
  properties: {
    path: { type: "string", description: "Path to file to read" },
    encoding: { type: "string", enum: ["utf8", "base64"], default: "utf8" },
    offset: { type: "integer", minimum: 0, default: 0 },
    length: { type: "integer", minimum: 1, maximum: 10 * 1024 * 1024 },
  },
  required: ["path"],
  additionalProperties: false,
} as const;

/** Schema for write arguments. */
export const writeSchema = {
  type: "object",
  properties: {
    path: { type: "string", description: "Path to file to write" },
    content: { type: "string", description: "Content to write" },
    encoding: { type: "string", enum: ["utf8", "base64"], default: "utf8" },
    createDirs: { type: "boolean", default: true },
  },
  required: ["path", "content"],
  additionalProperties: false,
} as const;

/** Schema for append arguments. */
export const appendSchema = {
  type: "object",
  properties: {
    path: { type: "string", description: "Path to file to append to" },
    content: { type: "string", description: "Content to append" },
    encoding: { type: "string", enum: ["utf8", "base64"], default: "utf8" },
  },
  required: ["path", "content"],
  additionalProperties: false,
} as const;

/** Schema for delete arguments. */
export const deleteSchema = {
  type: "object",
  properties: {
    path: { type: "string", description: "Path to file or directory to delete" },
    recursive: { type: "boolean", default: false },
  },
  required: ["path"],
  additionalProperties: false,
} as const;

/** Schema for mkdir arguments. */
export const mkdirSchema = {
  type: "object",
  properties: {
    path: { type: "string", description: "Path to directory to create" },
    recursive: { type: "boolean", default: true },
    mode: { type: "integer", minimum: 0o600, maximum: 0o777, default: 0o755 },
  },
  required: ["path"],
  additionalProperties: false,
} as const;

/** Schema for list arguments. */
export const listSchema = {
  type: "object",
  properties: {
    path: { type: "string", description: "Path to directory to list" },
    recursive: { type: "boolean", default: false },
    includeHidden: { type: "boolean", default: false },
  },
  additionalProperties: false,
} as const;

/** Schema for copy arguments. */
export const copySchema = {
  type: "object",
  properties: {
    source: { type: "string", description: "Source path" },
    destination: { type: "string", description: "Destination path" },
    overwrite: { type: "boolean", default: false },
  },
  required: ["source", "destination"],
  additionalProperties: false,
} as const;

/** Schema for move arguments. */
export const moveSchema = {
  type: "object",
  properties: {
    source: { type: "string", description: "Source path" },
    destination: { type: "string", description: "Destination path" },
    overwrite: { type: "boolean", default: false },
  },
  required: ["source", "destination"],
  additionalProperties: false,
} as const;

/** Schema for stat arguments. */
export const statSchema = {
  type: "object",
  properties: {
    path: { type: "string", description: "Path to get info for" },
  },
  required: ["path"],
  additionalProperties: false,
} as const;

/** Schema for search arguments. */
export const searchSchema = {
  type: "object",
  properties: {
    path: { type: "string", description: "Directory to search in" },
    query: { type: "string", description: "Search query (substring match on filename)" },
    recursive: { type: "boolean", default: true },
    maxResults: { type: "integer", minimum: 1, maximum: 1000, default: 100 },
  },
  required: ["path", "query"],
  additionalProperties: false,
} as const;