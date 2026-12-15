import { chromium, type Browser, type Page, type BrowserContext } from "playwright";
import type { BrowserToolContext, BrowserToolResult, BrowserPageInfo } from "./types.js";
import { createBrowserTool } from "./types.js";

/** Active page tracking. */
interface TrackedPage {
  page: Page;
  id: string;
  createdAt: Date;
}

/** Manages browser instance and pages. */
export class BrowserManager {
  private browser: Browser | null = null;
  private context: BrowserContext | null = null;
  private pages = new Map<string, TrackedPage>();
  private pageCounter = 0;
  private readonly maxPages: number;
  private readonly defaultViewport: { width: number; height: number };

  constructor(options: { maxPages?: number; defaultViewport?: { width: number; height: number } } = {}) {
    this.maxPages = options.maxPages ?? 10;
    this.defaultViewport = options.defaultViewport ?? { width: 1280, height: 720 };
  }

  /** Initialize browser and context. */
  async initialize(): Promise<void> {
    if (this.browser) return;

    this.browser = await chromium.launch({
      headless: true,
      args: ["--no-sandbox", "--disable-setuid-sandbox", "--disable-dev-shm-usage"],
    });
    this.context = await this.browser.newContext({
      viewport: this.defaultViewport,
      userAgent: "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36",
    });
  }

  /** Create a new page. */
  async newPage(url?: string): Promise<{ pageId: string; page: Page }> {
    if (!this.context) await this.initialize();
    if (this.pages.size >= this.maxPages) {
      throw new Error(`Maximum number of pages (${this.maxPages}) reached`);
    }

    const page = await this.context!.newPage();
    const pageId = `page_${++this.pageCounter}_${Date.now()}`;

    this.pages.set(pageId, {
      page,
      id: pageId,
      createdAt: new Date(),
    });

    if (url) {
      await page.goto(url, { waitUntil: "networkidle" });
    }

    return { pageId, page };
  }

  /** Get a page by ID. */
  getPage(pageId: string): Page | undefined {
    return this.pages.get(pageId)?.page;
  }

  /** Get page info. */
  async getPageInfo(pageId: string): Promise<BrowserPageInfo | undefined> {
    const tracked = this.pages.get(pageId);
    if (!tracked) return undefined;
    return {
      pageId: tracked.id,
      url: tracked.page.url(),
      title: await tracked.page.title(),
      isClosed: tracked.page.isClosed(),
    };
  }

  /** List all pages. */
  async listPages(): Promise<BrowserPageInfo[]> {
    const pages: BrowserPageInfo[] = [];
    for (const [pageId, tracked] of this.pages) {
      if (!tracked.page.isClosed()) {
        pages.push({
          pageId: tracked.id,
          url: tracked.page.url(),
          title: await tracked.page.title(),
          isClosed: false,
        });
      }
    }
    return pages;
  }

  /** Close a page. */
  async closePage(pageId: string): Promise<boolean> {
    const tracked = this.pages.get(pageId);
    if (!tracked) return false;

    await tracked.page.close();
    this.pages.delete(pageId);
    return true;
  }

  /** Close all pages and browser. */
  async close(): Promise<void> {
    for (const [pageId] of this.pages) {
      await this.closePage(pageId);
    }
    if (this.context) await this.context.close();
    if (this.browser) await this.browser.close();
    this.browser = null;
    this.context = null;
  }
}

/** Global browser manager instance. */
let globalBrowserManager: BrowserManager | null = null;

/** Get or create global browser manager. */
export async function getBrowserManager(): Promise<BrowserManager> {
  if (!globalBrowserManager) {
    globalBrowserManager = new BrowserManager({ maxPages: 10 });
    await globalBrowserManager.initialize();
  }
  return globalBrowserManager;
}

/** Close global browser manager. */
export async function closeBrowserManager(): Promise<void> {
  if (globalBrowserManager) {
    await globalBrowserManager.close();
    globalBrowserManager = null;
  }
}

/** Navigate to a URL. */
export const navigateTool = createBrowserTool(
  {
    name: "browser_navigate",
    description: "Navigate to a URL in a browser page. Creates a new page if no pageId provided.",
    parameters: {
      type: "object",
      properties: {
        url: { type: "string", format: "uri", description: "URL to navigate to" },
        pageId: { type: "string", description: "Optional existing page ID to reuse" },
        waitUntil: { type: "string", enum: ["load", "domcontentloaded", "networkidle"], default: "networkidle" },
        timeout: { type: "integer", minimum: 1000, maximum: 120000, default: 30000 },
      },
      required: ["url"],
      additionalProperties: false,
    },
  },
  async (args, context) => {
    const manager = await getBrowserManager();

    let pageId = args.pageId as string | undefined;
    let page = pageId ? globalBrowserManager!.getPage(pageId) : undefined;

    if (!page) {
      const result = await manager.newPage(args.url as string);
      pageId = result.pageId;
      page = result.page;
    } else {
      await page.goto(args.url as string, { waitUntil: args.waitUntil as "load" | "domcontentloaded" | "networkidle", timeout: args.timeout as number });
    }

    const title = await page.title();
    return { type: "navigate", pageId: pageId!, url: page.url(), title };
  }
);

/** Click an element. */
export const clickTool = createBrowserTool(
  {
    name: "browser_click",
    description: "Click an element on a page using a CSS selector.",
    parameters: {
      type: "object",
      properties: {
        pageId: { type: "string", description: "Page ID to click on" },
        selector: { type: "string", description: "CSS selector of element to click" },
        button: { type: "string", enum: ["left", "right", "middle"], default: "left" },
        clickCount: { type: "integer", enum: [1, 2], default: 1 },
      },
      required: ["pageId", "selector"],
      additionalProperties: false,
    },
  },
  async (args, context) => {
    const manager = await getBrowserManager();
    const page = manager.getPage(args.pageId as string);
    if (!page) throw new Error(`Page not found: ${args.pageId}`);

    await page.click(args.selector as string, {
      button: args.button as "left" | "right" | "middle",
      clickCount: args.clickCount as 1 | 2,
    });

    return { type: "click", success: true };
  }
);

/** Type text into an input. */
export const typeTool = createBrowserTool(
  {
    name: "browser_type",
    description: "Type text into an input element.",
    parameters: {
      type: "object",
      properties: {
        pageId: { type: "string", description: "Page ID to type on" },
        selector: { type: "string", description: "CSS selector of input element" },
        text: { type: "string", description: "Text to type" },
        delay: { type: "integer", minimum: 0, maximum: 1000, default: 0 },
      },
      required: ["pageId", "selector", "text"],
      additionalProperties: false,
    },
  },
  async (args, context) => {
    const manager = await getBrowserManager();
    const page = manager.getPage(args.pageId as string);
    if (!page) throw new Error(`Page not found: ${args.pageId}`);

    await page.fill(args.selector as string, args.text as string);
    if (args.delay) await page.waitForTimeout(args.delay as number);

    return { type: "type", success: true };
  }
);

/** Take a screenshot. */
export const screenshotTool = createBrowserTool(
  {
    name: "browser_screenshot",
    description: "Take a screenshot of a page.",
    parameters: {
      type: "object",
      properties: {
        pageId: { type: "string", description: "Page ID to screenshot" },
        fullPage: { type: "boolean", default: false },
        format: { type: "string", enum: ["png", "jpeg"], default: "png" },
        quality: { type: "integer", minimum: 1, maximum: 100, default: 80 },
      },
      required: ["pageId"],
      additionalProperties: false,
    },
  },
  async (args, context) => {
    const manager = await getBrowserManager();
    const page = manager.getPage(args.pageId as string);
    if (!page) throw new Error(`Page not found: ${args.pageId}`);

    const screenshot = await page.screenshot({
      fullPage: args.fullPage as boolean,
      type: args.format as "png" | "jpeg",
      quality: args.quality as number,
    });

    return {
      type: "screenshot",
      pageId: args.pageId as string,
      base64: screenshot.toString("base64"),
      mimeType: `image/${args.format}`,
    };
  }
);

/** Extract page content. */
export const contentTool = createBrowserTool(
  {
    name: "browser_content",
    description: "Extract HTML or text content from a page.",
    parameters: {
      type: "object",
      properties: {
        pageId: { type: "string", description: "Page ID to extract content from" },
        format: { type: "string", enum: ["html", "text"], default: "text" },
      },
      required: ["pageId"],
      additionalProperties: false,
    },
  },
  async (args, context) => {
    const manager = await getBrowserManager();
    const page = manager.getPage(args.pageId as string);
    if (!page) throw new Error(`Page not found: ${args.pageId}`);

    if (args.format === "html") {
      const html = await page.content();
      return { type: "content", pageId: args.pageId as string, html, text: "" };
    } else {
      const text = await page.textContent("body");
      return { type: "content", pageId: args.pageId as string, html: "", text: text ?? "" };
    }
  }
);

/** Execute JavaScript in page context. */
export const executeTool = createBrowserTool(
  {
    name: "browser_execute",
    description: "Execute JavaScript code in the page context.",
    parameters: {
      type: "object",
      properties: {
        pageId: { type: "string", description: "Page ID to execute script in" },
        script: { type: "string", description: "JavaScript code to execute" },
        args: { type: "array", items: { type: "unknown" }, default: [] },
      },
      required: ["pageId", "script"],
      additionalProperties: false,
    },
  },
  async (args, context) => {
    const manager = await getBrowserManager();
    const page = manager.getPage(args.pageId as string);
    if (!page) throw new Error(`Page not found: ${args.pageId}`);

    const result = await page.evaluate(args.script as string, ...(args.args as unknown[]));
    return { type: "execute", result };
  }
);

/** List all open pages. */
export const listPagesTool = createBrowserTool(
  {
    name: "browser_list_pages",
    description: "List all open browser pages.",
    parameters: { type: "object", properties: {}, additionalProperties: false },
  },
  async (args, context) => {
    const manager = await getBrowserManager();
    const pages = await manager.listPages();
    return { type: "pages", pages };
  }
);

/** Close a page. */
export const closePageTool = createBrowserTool(
  {
    name: "browser_close",
    description: "Close a browser page.",
    parameters: {
      type: "object",
      properties: { pageId: { type: "string", description: "Page ID to close" } },
      required: ["pageId"],
      additionalProperties: false,
    },
  },
  async (args, context) => {
    const manager = await getBrowserManager();
    const success = await manager.closePage(args.pageId as string);
    return { type: "close", success };
  }
);

/** Register all browser tools. */
export function registerBrowserTools(registry: any, options: { maxPages?: number; defaultViewport?: { width: number; height: number } } = {}): void {
  const tools = [
    navigateTool,
    clickTool,
    typeTool,
    screenshotTool,
    contentTool,
    executeTool,
    listPagesTool,
    closePageTool,
  ];

  for (const tool of tools) {
    registry.register(tool);
  }
}