import { spawnSync } from "node:child_process";
import type {
  ComputerController,
  ComputerPoint,
  ComputerScreenRegion,
  ComputerScreenCapture,
  ComputerMouseButton,
  ComputerWindow,
  ToolContext,
} from "@buddy/core";

/** macOS computer controller using AppleScript and native commands. */
export class MacOSComputerController implements ComputerController {
  private closed = false;

  constructor() {
    if (process.platform !== "darwin") {
      throw new Error("MacOSComputerController only works on macOS");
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

    const outputPath = `/tmp/buddy-screenshot-${Date.now()}.png`;
    let cmd: string[];

    if (region) {
      cmd = ["screencapture", "-R", `${region.x},${region.y},${region.width},${region.height}`, "-x", outputPath];
    } else {
      cmd = ["screencapture", "-x", outputPath];
    }

    try {
      spawnSync("screencapture", cmd.slice(1), { stdio: "ignore", timeout: 10000 });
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
    const script = `
      tell application "System Events"
        set mouse position to {${point.x}, ${point.y}}
      end tell
    `;
    spawnSync("osascript", ["-e", script], { stdio: "ignore", timeout: 5000 });
  }

  async clickPointer(button: "left" | "middle" | "right", clickCount: 1 | 2, _context: ToolContext): Promise<void> {
    if (this.closed) throw new Error("Controller is closed");
    const btnMap: Record<"left" | "middle" | "right", string> = { left: "left", middle: "middle", right: "right" };
    const btn = btnMap[button];
    for (let i = 0; i < clickCount; i++) {
      const script = `
        tell application "System Events"
          click at {${0}, ${0}} using {${btn}}
        end tell
      `;
      spawnSync("osascript", ["-e", script], { stdio: "ignore", timeout: 5000 });
      if (clickCount > 1) {
        await new Promise((r) => setTimeout(r, 50));
      }
    }
  }

  async dragPointer(from: { x: number; y: number }, to: { x: number; y: number }, button: "left" | "middle" | "right", _context: ToolContext): Promise<void> {
    if (this.closed) throw new Error("Controller is closed");
    const btnMap: Record<"left" | "middle" | "right", string> = { left: "left", middle: "middle", right: "right" };
    const btn = btnMap[button];
    const script = `
      tell application "System Events"
        set mouse position to {${from.x}, ${from.y}}
        delay 0.1
        mouse down using {${btn}}
        delay 0.1
        set mouse position to {${to.x}, ${to.y}}
        delay 0.1
        mouse up using {${btn}}
      end tell
    `;
    spawnSync("osascript", ["-e", script], { stdio: "ignore", timeout: 10000 });
  }

  async scrollPointer(deltaX: number, deltaY: number, _context: ToolContext): Promise<void> {
    if (this.closed) throw new Error("Controller is closed");
    // Use osascript to scroll
    const clicksY = Math.min(Math.abs(deltaY) / 120, 10);
    const clicksX = Math.min(Math.abs(deltaX) / 120, 10);

    for (let i = 0; i < clicksY; i++) {
      const direction = deltaY > 0 ? "down" : "up";
      const script = `
        tell application "System Events"
          key code 125 using {shift down}  -- down arrow
        end tell
      `;
      spawnSync("osascript", ["-e", script], { stdio: "ignore", timeout: 1000 });
    }
    for (let i = 0; i < clicksX; i++) {
      const direction = deltaX > 0 ? "right" : "left";
      const script = `
        tell application "System Events"
          key code 124 using {shift down}  -- right arrow
        end tell
      `;
      spawnSync("osascript", ["-e", script], { stdio: "ignore", timeout: 1000 });
    }
  }

  async typeText(text: string, _context: ToolContext): Promise<void> {
    if (this.closed) throw new Error("Controller is closed");
    if (text.length > 10000) throw new Error("Text too long");
    // Use osascript to type
    const escaped = text.replace(/"/g, '\\"').replace(/\\/g, '\\\\');
    const script = `
      tell application "System Events"
        keystroke "${escaped}"
      end tell
    `;
    spawnSync("osascript", ["-e", script], { stdio: "ignore", timeout: 10000 });
  }

  async pressKeys(keys: string[], _context: ToolContext): Promise<void> {
    if (this.closed) throw new Error("Controller is closed");
    if (keys.length > 4) throw new Error("Maximum 4 keys in a chord");
    // Map keys to macOS key codes
    const keyMap: Record<string, string> = {
      CTRL: "control down",
      ALT: "option down",
      SHIFT: "shift down",
      META: "command down",
      ENTER: "key code 36",
      TAB: "key code 48",
      ESC: "key code 53",
      SPACE: "key code 49",
      BACKSPACE: "key code 51",
      DELETE: "key code 117",
      HOME: "key code 115",
      END: "key code 119",
      PAGEUP: "key code 116",
      PAGEDOWN: "key code 121",
      ARROWUP: "key code 126",
      ARROWDOWN: "key code 125",
      ARROWLEFT: "key code 123",
      ARROWRIGHT: "key code 124",
    };
    const keyCodes = keys.map(k => keyMap[k.toUpperCase()] || k).join(", ");
    const script = `
      tell application "System Events"
        keystroke using {${keyCodes}}
      end tell
    `;
    spawnSync("osascript", ["-e", script], { stdio: "ignore", timeout: 5000 });
  }

  async listWindows(_context: ToolContext): Promise<Array<{ id: string; title: string; application: string; focused: boolean }>> {
    if (this.closed) throw new Error("Controller is closed");
    const script = `
      tell application "System Events"
        set windowList to {}
        set frontApp to name of first application process whose frontmost is true
        set visibleProcesses to application processes whose visible is true
        repeat with proc in visibleProcesses
          set procName to name of proc
          tell process procName
            repeat with w in windows
              set winTitle to name of w
              set winId to id of w
              set isFocused to (frontmost of proc)
              set end of windowList to {id:winId, title:winTitle, application:procName, focused:isFocused}
            end repeat
          end tell
        end repeat
        return windowList
      end tell
    `;
    try {
      const result = spawnSync("osascript", ["-e", script], { encoding: "utf8", timeout: 10000 });
      const lines = result.stdout.trim().split("\n");
      // Parse the output - simplified for now
      return [];
    } catch {
      return [];
    }
  }

  async focusWindow(windowId: string, _context: ToolContext): Promise<void> {
    if (this.closed) throw new Error("Controller is closed");
    const script = `
      tell application "System Events"
        set frontmost of first process whose unix id is ${parseInt(windowId)} to true
      end tell
    `;
    spawnSync("osascript", ["-e", script], { stdio: "ignore", timeout: 5000 });
  }

  stop(): void {
    this.closed = true;
  }

  reset(): void {
    this.closed = false;
  }
}