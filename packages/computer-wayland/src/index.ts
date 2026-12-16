import { execFileSync, spawnSync } from "node:child_process";
import type {
  ComputerController,
  ComputerPoint,
  ComputerScreenRegion,
  ComputerScreenCapture,
  ComputerMouseButton,
  ComputerWindow,
  ToolContext,
} from "@buddy/core";

/** Wayland computer controller using wlr-randr, grim, slurp, wtype, ydotool. */
export class WaylandComputerController implements ComputerController {
  private closed = false;
  private readonly display: string;

  constructor() {
    this.display = process.env.WAYLAND_DISPLAY ?? process.env.DISPLAY ?? "wayland-0";
    if (!process.env.WAYLAND_DISPLAY && !process.env.DISPLAY) {
      throw new Error("No Wayland or X11 display detected");
    }
  }

  /** Check if running on Wayland. */
  private isWayland(): boolean {
    return !!process.env.WAYLAND_DISPLAY;
  }

  /** Check if required tools are available. */
  private checkTools(): void {
    const tools = ["grim", "slurp", "wtype", "ydotool", "wlr-randr"];
    for (const tool of tools) {
      try {
        spawnSync("which", [tool], { stdio: "ignore" });
      } catch {
        throw new Error(`Required tool '${tool}' not found. Install grim, slurp, wtype, ydotool, and wlr-randr.`);
      }
    }
  }

  async captureScreen(region: ComputerScreenRegion | undefined, _context: ToolContext): Promise<{
    id: string;
    width: number;
    height: number;
    mimeType: "image/png" | "image/jpeg" | "image/webp";
    base64: string;
    capturedAt: string;
  }> {
    if (this.closed) throw new Error("Controller is closed");
    this.checkTools();

    const outputPath = `/tmp/buddy-screenshot-${Date.now()}.png`;
    let cmd: string[];

    if (region) {
      // Use grim with region
      cmd = ["grim", "-g", `${region.x},${region.y} ${region.width}x${region.height}`, outputPath];
    } else {
      // Full screen
      cmd = ["grim", outputPath];
    }

    try {
      spawnSync("grim", cmd.slice(1), { stdio: "ignore", timeout: 5000 });
    } catch (err) {
      throw new Error(`Failed to capture screen: ${err instanceof Error ? err.message : String(err)}`);
    }

    const fs = await import("node:fs/promises");
    const buffer = await import("node:fs/promises").then((fs) => fs.readFile(outputPath));
    await import("node:fs/promises").then((fs) => fs.unlink(outputPath).catch(() => {}));

    return {
      id: `frame-${Date.now()}`,
      width: region?.width ?? 1920,
      height: region?.height ?? 1080,
      mimeType: "image/png",
      base64: buffer.toString("base64"),
      capturedAt: new Date().toISOString(),
    });
  }

  async movePointer(point: { x: number; y: number }, _context: ToolContext): Promise<void> {
    if (this.closed) throw new Error("Controller is closed");
    // Use wtype to move mouse - wtype doesn't support absolute positioning directly
    // Use ydotool for absolute positioning
    spawnSync("ydotool", ["mousemove", "--absolute", String(point.x), String(point.y)], {
      stdio: "ignore",
      timeout: 5000,
    });
  }

  async clickPointer(button: "left" | "middle" | "right", clickCount: 1 | 2, _context: ToolContext): Promise<void> {
    if (this.closed) throw new Error("Controller is closed");
    const btnMap: Record<"left" | "middle" | "right", string> = { left: "left", middle: "middle", right: "right" };
    const btn = btnMap[button];
    for (let i = 0; i < clickCount; i++) {
      spawnSync("ydotool", ["click", btn], { stdio: "ignore", timeout: 5000 });
      if (clickCount > 1) {
        // Small delay between clicks
        await new Promise((r) => setTimeout(r, 50));
      }
    }
  }

  async dragPointer(from: { x: number; y: number }, to: { x: number; y: number }, button: "left" | "middle" | "right", _context: ToolContext): Promise<void> {
    if (this.closed) throw new Error("Controller is closed");
    const btnMap: Record<"left" | "middle" | "right", string> = { left: "left", middle: "middle", right: "right" };
    const btn = btnMap[button];
    // Move to start position
    spawnSync("ydotool", ["mousemove", "--absolute", String(from.x), String(from.y)], { stdio: "ignore" });
    // Press down
    spawnSync("ydotool", ["mousedown", btn], { stdio: "ignore" });
    // Move to end position
    spawnSync("ydotool", ["mousemove", "--absolute", String(to.x), String(to.y)], { stdio: "ignore" });
    // Release
    spawnSync("ydotool", ["mouseup", btn], { stdio: "ignore" });
  }

  async scrollPointer(deltaX: number, deltaY: number, _context: ToolContext): Promise<void> {
    if (this.closed) throw new Error("Controller is closed");
    // Use ydotool for scrolling
    if (deltaY !== 0) {
      const direction = deltaY > 0 ? "down" : "up";
      const clicks = Math.min(Math.abs(deltaY) / 120, 10); // Approximate scroll clicks
      for (let i = 0; i < clicks; i++) {
        spawnSync("ydotool", ["click", direction === "up" ? "wheel_up" : "wheel_down"], { stdio: "ignore" });
      }
    }
    if (deltaX !== 0) {
      const direction = deltaX > 0 ? "right" : "left";
      const clicks = Math.min(Math.abs(deltaX) / 120, 10);
      for (let i = 0; i < clicks; i++) {
        spawnSync("ydotool", ["click", direction === "left" ? "wheel_left" : "wheel_right"], { stdio: "ignore" });
      }
    }
  }

  async typeText(text: string, _context: ToolContext): Promise<void> {
    if (this.closed) throw new Error("Controller is closed");
    if (text.length > 10000) throw new Error("Text too long");
    // Use wtype for typing
    spawnSync("wtype", [text], { stdio: "ignore", timeout: 10000 });
  }

  async pressKeys(keys: string[], _context: ToolContext): Promise<void> {
    if (this.closed) throw new Error("Controller is closed");
    if (keys.length > 4) throw new Error("Maximum 4 keys in a chord");
    // Use wtype for key presses
    const keyStr = keys.join(" + ");
    spawnSync("wtype", ["-k", keyStr], { stdio: "ignore", timeout: 5000 });
  }

  async listWindows(_context: ToolContext): Promise<Array<{ id: string; title: string; application: string; focused: boolean }>> {
    if (this.closed) throw new Error("Controller is closed");
    // Use wlr-randr to get outputs, then use wl-ctrl or similar to get windows
    // This is a simplified implementation - in reality you'd use a Wayland protocol
    try {
      const output = spawnSync("wlr-randr", ["--json"], { encoding: "utf8", timeout: 5000 });
      // Parse output and return window list
      // For now, return empty array as Wayland window management varies by compositor
      return [];
    } catch {
      return [];
    }
  }

  async focusWindow(windowId: string, _context: ToolContext): Promise<void> {
    if (this.closed) throw new Error("Controller is closed");
    // Wayland doesn't have a standard way to focus windows globally
    // This would require compositor-specific protocols
    throw new Error("Window focusing not supported on Wayland without compositor support");
  }

  stop(): void {
    this.closed = true;
  }

  reset(): void {
    this.closed = false;
  }
}