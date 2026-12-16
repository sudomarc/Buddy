import type { ToolDefinition } from "../../providers/types.js";
import type { ToolRisk } from "../../security/policy.js";
import type { ToolContext, BuddyTool } from "../types.js";
import { ToolRegistry } from "../types.js";
import { ToolSchemaValidator } from "../schema.js";

/** Browser-specific tool context with additional permissions. */
export interface BrowserToolContext extends ToolContext {
  /** Allowed domains for navigation (empty = all allowed). */
  allowedDomains?: string[];
  /** Maximum pages that can be opened simultaneously. */
  maxPages?: number;
  /** Default viewport size. */
  defaultViewport?: { width: number; height: number };
}

/** Browser page information. */
export interface BrowserPageInfo {
  pageId: string;
  url: string;
  title: string;
  isClosed: boolean;
}

/** Browser tool result types. */
export type BrowserToolResult =
  | { type: "navigate"; pageId: string; url: string; title: string }
  | { type: "click"; success: boolean }
  | { type: "type"; success: boolean }
  | { type: "screenshot"; pageId: string; base64: string; mimeType: string }
  | { type: "content"; pageId: string; html: string; text: string }
  | { type: "execute"; result: unknown }
  | { type: "pages"; pages: BrowserPageInfo[] }
  | { type: "close"; success: boolean };

/** Create a browser tool with standard schema validation. */
export function createBrowserTool(
  definition: ToolDefinition,
  execute: (args: Record<string, unknown>, context: BrowserToolContext) => Promise<BrowserToolResult>,
  risk: ToolRisk = "sensitive"
): BuddyTool {
  return {
    definition,
    risk,
    execute: async (arguments_: Record<string, unknown>, context: ToolContext) => {
      const browserContext = context as BrowserToolContext;
      return execute(arguments_, browserContext);
    },
  };
}

/** Schema for navigation arguments. */
export const navigateSchema = {
  type: "object",
  properties: {
    url: { type: "string", format: "uri", description: "URL to navigate to" },
    pageId: { type: "string", description: "Optional existing page ID to reuse" },
    waitUntil: { type: "string", enum: ["load", "domcontentloaded", "networkidle"], default: "networkidle" },
    timeout: { type: "integer", minimum: 1000, maximum: 120000, default: 30000 },
  },
  required: ["url"],
  additionalProperties: false,
} as const;

/** Schema for click arguments. */
export const clickSchema = {
  type: "object",
  properties: {
    pageId: { type: "string", description: "Page ID to click on" },
    selector: { type: "string", description: "CSS selector of element to click" },
    button: { type: "string", enum: ["left", "right", "middle"], default: "left" },
    clickCount: { type: "integer", enum: [1, 2], default: 1 },
  },
  required: ["pageId", "selector"],
  additionalProperties: false,
} as const;

/** Schema for type arguments. */
export const typeSchema = {
  type: "object",
  properties: {
    pageId: { type: "string", description: "Page ID to type on" },
    selector: { type: "string", description: "CSS selector of input element" },
    text: { type: "string", description: "Text to type" },
    delay: { type: "integer", minimum: 0, maximum: 1000, default: 0 },
  },
  required: ["pageId", "selector", "text"],
  additionalProperties: false,
} as const;

/** Schema for screenshot arguments. */
export const screenshotSchema = {
  type: "object",
  properties: {
    pageId: { type: "string", description: "Page ID to screenshot" },
    fullPage: { type: "boolean", default: false },
    format: { type: "string", enum: ["png", "jpeg"], default: "png" },
    quality: { type: "integer", minimum: 1, maximum: 100, default: 80 },
  },
  required: ["pageId"],
  additionalProperties: false,
} as const;

/** Schema for content extraction arguments. */
export const contentSchema = {
  type: "object",
  properties: {
    pageId: { type: "string", description: "Page ID to extract content from" },
    format: { type: "string", enum: ["html", "text"], default: "text" },
  },
  required: ["pageId"],
  additionalProperties: false,
} as const;

/** Schema for script execution arguments. */
export const executeSchema = {
  type: "object",
  properties: {
    pageId: { type: "string", description: "Page ID to execute script in" },
    script: { type: "string", description: "JavaScript code to execute" },
    args: { type: "array", items: { type: "unknown" }, default: [] },
  },
  required: ["pageId", "script"],
  additionalProperties: false,
} as const;

/** Schema for listing pages. */
export const listPagesSchema = {
  type: "object",
  properties: {},
  additionalProperties: false,
} as const;

/** Schema for closing a page. */
export const closePageSchema = {
  type: "object",
  properties: {
    pageId: { type: "string", description: "Page ID to close" },
  },
  required: ["pageId"],
  additionalProperties: false,
} as const;