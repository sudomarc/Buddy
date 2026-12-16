import {
  PermissionPolicy,
  ToolRegistry,
  registerComputerTools,
  registerFilesystemTools,
  type ComputerController,
} from "@buddy/core";
import { constants as fsConstants } from "node:fs";
import { open, lstat, readdir, realpath, stat } from "node:fs/promises";
import { isAbsolute, join, relative, resolve, sep } from "node:path";
import { COMPUTER_TOOL_RISK, DEFAULT_COMPUTER_MODE, applyComputerMode, type ComputerMode } from "./computer/mode.js";

const filesystemToolNames = ["fs_read", "fs_list", "fs_stat", "fs_search"] as const;

export interface CreateToolsOptions {
  /** Enable the approved read-only tools. Set only in an interactive TUI. */
  enableFilesystem?: boolean;
  /** Native computer controller. Exposed only after explicit model-capability opt-in. */
  computerController?: ComputerController;
  /** Permission mode for computer tools. Defaults to "demande". */
  computerMode?: ComputerMode;
  /** Directories BUDDY may inspect. Defaults to the current working directory only. */
  allowedRoots?: string[];
  /** Maximum size of a file that may be read by the model. */
  maxReadBytes?: number;
}

/**
 * Builds the CLI tool registry.
 *
 * Filesystem access is read-only, confined to canonical paths within the
 * configured roots, and requires one-time approval in the interactive TUI.
 */
export function createTools(options: CreateToolsOptions = {}): { tools: ToolRegistry; policy: PermissionPolicy } {
  const tools = new ToolRegistry();
  tools.register({
    definition: {
      name: "get_time",
      description: "Return the current UTC time from this machine.",
      parameters: { type: "object", properties: {}, additionalProperties: false },
    },
    risk: "routine",
    async execute() {
      return { time: new Date().toISOString() };
    },
  });

  if (!options.enableFilesystem) {
    const policy = new PermissionPolicy([
      { toolName: "get_time", mode: "allow", maxAutoApprovedRisk: "routine" },
    ]);
    if (options.computerController) {
      registerComputerTools(tools, options.computerController, COMPUTER_TOOL_RISK);
      applyComputerMode(policy, options.computerMode ?? DEFAULT_COMPUTER_MODE);
    }
    return { tools, policy };
  }

  const allowedRoots = options.allowedRoots ?? [process.cwd()];
  if (allowedRoots.length === 0) throw new Error("At least one allowed filesystem root is required.");
  const maxReadBytes = options.maxReadBytes ?? 128 * 1024;
  if (!Number.isSafeInteger(maxReadBytes) || maxReadBytes < 1) {
    throw new RangeError("maxReadBytes must be a positive safe integer.");
  }

  const sourceRegistry = new ToolRegistry();
  registerFilesystemTools(sourceRegistry);

  for (const name of filesystemToolNames) {
    const source = sourceRegistry.get(name);
    if (!source) throw new Error("Filesystem tool is missing: " + name);

    const definition = structuredClone(source.definition);
    definition.description += " Read-only CLI access is confined to the configured project directory.";
    const parameters = definition.parameters as Record<string, unknown>;
    const properties = parameters.properties as Record<string, Record<string, unknown>>;
    if (name === "fs_list" || name === "fs_search") {
      definition.description += " Only the immediate directory is inspected; recursive traversal is disabled.";
      properties.recursive = { ...properties.recursive, default: false };
    }
    if (name === "fs_read") {
      definition.description += " Credential files, private keys, and secret configuration files are blocked.";
      properties.length = { ...properties.length, maximum: maxReadBytes };
    }

    tools.register({
      definition,
      risk: "sensitive",
      execute: async (arguments_, context) => {
        if (context.signal?.aborted) {
          throw context.signal.reason ?? new Error("Filesystem operation aborted.");
        }
        const requestedPath = typeof arguments_.path === "string" ? arguments_.path : ".";
        const target = await resolveAllowedPath(requestedPath, allowedRoots);
        if (isSensitivePath(target.path)) {
          throw new Error("Access to credential, private-key, and secret configuration paths is blocked.");
        }

        if ((name === "fs_list" || name === "fs_search") && arguments_.recursive === true) {
          throw new Error("Recursive filesystem traversal is not enabled in the CLI tool set.");
        }

        if (name === "fs_read") {
          if (isSensitivePath(target.path)) {
            throw new Error("Reading credential, private-key, and secret configuration paths is blocked.");
          }
          const info = await stat(target.path);
          if (!info.isFile()) throw new Error("fs_read accepts regular files only.");
          if (info.size > maxReadBytes) {
            throw new Error("File exceeds the configured read limit of " + maxReadBytes + " bytes.");
          }
          return readFileSafely(target.path, arguments_, maxReadBytes);
        }

        if (name === "fs_list") {
          const entries = await readdir(target.path, { withFileTypes: true });
          const results = [];
          for (const entry of entries) {
            if (entry.name.startsWith(".") || entry.isSymbolicLink()) continue;
            const fullPath = join(target.path, entry.name);
            const info = await lstat(fullPath);
            if (info.isSymbolicLink() || isSensitivePath(fullPath)) continue;
            results.push({
              path: relative(process.cwd(), fullPath),
              name: entry.name,
              isDirectory: info.isDirectory(),
              size: info.size,
              modifiedAt: info.mtime.toISOString(),
              permissions: (info.mode & 0o777).toString(8).padStart(3, "0"),
            });
          }
          return { type: "list", path: target.path, entries: results };
        }

        if (name === "fs_stat") {
          const info = await stat(target.path);
          return {
            type: "stat",
            path: target.path,
            info: {
              path: target.path,
              name: entryName(target.path),
              isDirectory: info.isDirectory(),
              size: info.size,
              modifiedAt: info.mtime.toISOString(),
              permissions: (info.mode & 0o777).toString(8).padStart(3, "0"),
            },
          };
        }

        const query = arguments_.query;
        if (typeof query !== "string" || query.trim().length === 0 || query.length > 256) {
          throw new TypeError("Search query must contain between 1 and 256 characters.");
        }
        const entries = await readdir(target.path, { withFileTypes: true });
        const results = entries
          .filter((entry) => !entry.isSymbolicLink() && !isSensitivePath(join(target.path, entry.name)))
          .filter((entry) => entry.name.toLowerCase().includes(query.toLowerCase()))
          .slice(0, typeof arguments_.maxResults === "number" ? arguments_.maxResults : 100)
          .map((entry) => ({
            path: relative(process.cwd(), join(target.path, entry.name)),
            matches: [entry.name],
          }));
        return { type: "search", query, results };
      },
    });
  }

  if (options.computerController) {
    registerComputerTools(tools, options.computerController, COMPUTER_TOOL_RISK);
  }

  const policy = new PermissionPolicy([
    { toolName: "get_time", mode: "allow", maxAutoApprovedRisk: "routine" },
    ...filesystemToolNames.map((toolName) => ({ toolName, mode: "ask" as const })),
  ]);
  if (options.computerController) {
    applyComputerMode(policy, options.computerMode ?? DEFAULT_COMPUTER_MODE);
  }
  return { tools, policy };
}

async function resolveAllowedPath(
  requestedPath: string,
  allowedRoots: string[],
): Promise<{ path: string; root: string }> {
  if (requestedPath.trim().length === 0) throw new TypeError("Filesystem path must not be empty.");
  let existingOutsideRoot = false;

  for (const rootInput of allowedRoots) {
    let root: string;
    try {
      root = await realpath(rootInput);
    } catch {
      continue;
    }
    const candidate = isAbsolute(requestedPath)
      ? resolve(requestedPath)
      : resolve(root, requestedPath);

    try {
      const canonicalPath = await realpath(candidate);
      const fromRoot = relative(root, canonicalPath);
      const inside = fromRoot === ""
        || (fromRoot !== ".." && !fromRoot.startsWith(".." + sep) && !isAbsolute(fromRoot));
      if (inside) return { path: canonicalPath, root };
      existingOutsideRoot = true;
    } catch (error) {
      const code = (error as NodeJS.ErrnoException).code;
      if (code !== "ENOENT" && code !== "ENOTDIR") throw error;
    }
  }

  if (existingOutsideRoot) {
    throw new Error("Filesystem path is outside BUDDY's allowed project directory.");
  }
  throw new Error("Filesystem path does not exist or cannot be accessed.");
}

async function readFileSafely(
  path: string,
  arguments_: Record<string, unknown>,
  maxReadBytes: number,
): Promise<{ type: "read"; path: string; content: string; encoding: string }> {
  const encoding = arguments_.encoding === "base64" ? "base64" : "utf8";
  const offset = typeof arguments_.offset === "number" ? arguments_.offset : 0;
  const flags = fsConstants.O_RDONLY | (fsConstants.O_NOFOLLOW ?? 0);
  const handle = await open(path, flags);
  try {
    const info = await handle.stat();
    if (!info.isFile()) throw new Error("fs_read accepts regular files only.");
    if (info.size > maxReadBytes) {
      throw new Error("File exceeds the configured read limit of " + maxReadBytes + " bytes.");
    }
    const requestedLength = typeof arguments_.length === "number"
      ? arguments_.length
      : maxReadBytes;
    const length = Math.max(0, Math.min(requestedLength, info.size - offset, maxReadBytes));
    const buffer = Buffer.alloc(length);
    if (length > 0) await handle.read(buffer, 0, length, offset);
    return {
      type: "read",
      path,
      content: buffer.toString(encoding),
      encoding,
    };
  } finally {
    await handle.close();
  }
}

function isSensitivePath(path: string): boolean {
  return resolve(path).split(sep).some((segment) => {
    const name = segment.toLowerCase();
    return name === ".git"
      || name === ".ssh"
      || name === ".gnupg"
      || name === ".aws"
      || name === ".config"
      || name === ".netrc"
      || name === ".npmrc"
      || name === ".pypirc"
      || name === ".docker"
      || name === ".git-credentials"
      || /^\.env(?:\..*)?$/i.test(segment)
      || /^(?:auth|credentials?|secrets?)(?:\..*)?$/i.test(segment)
      || /^id_(?:rsa|ed25519|ecdsa|dsa)(?:\.pub)?$/i.test(segment)
      || /\.(?:pem|key|p12|pfx)$/i.test(segment);
  });
}

function entryName(path: string): string {
  const normalized = path.endsWith(sep) ? path.slice(0, -1) : path;
  const parts = normalized.split(sep);
  return parts.at(-1) || normalized;
}
