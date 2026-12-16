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

/** Windows computer controller using Win32 API via PowerShell and Windows APIs. */
export class WindowsComputerController implements ComputerController {
  private closed = false;

  constructor() {
    if (process.platform !== "win32") {
      throw new Error("WindowsComputerController only works on Windows");
    }
  }

  /** Check if required tools are available. */
  private checkTools(): void {
    try {
      spawnSync("powershell", ["-Command", "Get-Command"], { stdio: "ignore" });
    } catch {
      throw new Error("PowerShell not available");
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

    const outputPath = `C:\\temp\\buddy-screenshot-${Date.now()}.png`;
    let psScript: string;

    if (region) {
      // Use PowerShell to capture specific region
      psScript = `
        Add-Type -AssemblyName System.Windows.Forms
        Add-Type -AssemblyName System.Drawing
        $bounds = New-Object System.Drawing.Rectangle ${region.x}, ${region.y}, ${region.width}, ${region.height}
        $bmp = New-Object System.Drawing.Bitmap $bounds.Width, $bounds.Height
        $graphics = [System.Drawing.Graphics]::FromImage($bmp)
        $graphics.CopyFromScreen($bounds.Location, [System.Drawing.Point]::Empty, $bounds.Size)
        $bmp.Save("${outputPath.replace(/\\/g, "\\\\")}", [System.Drawing.Imaging.ImageFormat]::Png)
        $graphics.Dispose()
        $bmp.Dispose()
      `;
    } else {
      // Full screen
      psScript = `
        Add-Type -AssemblyName System.Windows.Forms
        Add-Type -AssemblyName System.Drawing
        $bounds = [System.Windows.Forms.Screen]::PrimaryScreen.Bounds
        $bmp = New-Object System.Drawing.Bitmap $bounds.Width, $bounds.Height
        $graphics = [System.Drawing.Graphics]::FromImage($bmp)
        $graphics.CopyFromScreen([System.Drawing.Point]::Empty, [System.Drawing.Point]::Empty, $bounds.Size)
        $bmp.Save("${outputPath.replace(/\\/g, "\\\\")}", [System.Drawing.Imaging.ImageFormat]::Png)
        $graphics.Dispose()
        $bmp.Dispose()
      `;
    }

    try {
      spawnSync("powershell", ["-NoProfile", "-Command", psScript], { stdio: "ignore", timeout: 10000 });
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
    const psScript = `
      Add-Type -AssemblyName System.Windows.Forms
      [System.Windows.Forms.Cursor]::Position = New-Object System.Drawing.Point(${point.x}, ${point.y})
    `;
    spawnSync("powershell", ["-NoProfile", "-Command", psScript], { stdio: "ignore", timeout: 5000 });
  }

  async clickPointer(button: "left" | "middle" | "right", clickCount: 1 | 2, _context: ToolContext): Promise<void> {
    if (this.closed) throw new Error("Controller is closed");
    const btnMap: Record<"left" | "middle" | "right", string> = { left: "Left", middle: "Middle", right: "Right" };
    const btn = btnMap[button];
    for (let i = 0; i < clickCount; i++) {
      const psScript = `
        Add-Type -AssemblyName System.Windows.Forms
        [System.Windows.Forms.MouseButtons]::${btn}
        [System.Windows.Forms.Control]::MouseButtons = "${btn}"
        $signature = @'
          [DllImport("user32.dll")] public static extern void mouse_event(uint dwFlags, uint dx, uint dy, uint cButtons, uint dwExtraInfo);
        '@
        $mouseEvent = Add-Type -MemberDefinition $signature -Name "Mouse" -Namespace Win32 -PassThru
        $mouseEvent::mouse_event(0x0002, 0, 0, 0, 0)  // MOUSEEVENTF_LEFTDOWN
        $mouseEvent::mouse_event(0x0004, 0, 0, 0, 0)  // MOUSEEVENTF_LEFTUP
      `;
      spawnSync("powershell", ["-NoProfile", "-Command", psScript], { stdio: "ignore", timeout: 5000 });
      if (clickCount > 1) {
        await new Promise((r) => setTimeout(r, 50));
      }
    }
  }

  async dragPointer(from: { x: number; y: number }, to: { x: number; y: number }, button: "left" | "middle" | "right", _context: ToolContext): Promise<void> {
    if (this.closed) throw new Error("Controller is closed");
    const btnMap: Record<"left" | "middle" | "right", string> = { left: "Left", middle: "Middle", right: "Right" };
    const btn = btnMap[button];
    // Simplified drag - move to start, mouse down, move to end, mouse up
    const psScript = `
      Add-Type -AssemblyName System.Windows.Forms
      $signature = @'
        [DllImport("user32.dll")] public static extern void mouse_event(uint dwFlags, uint dx, uint dy, uint cButtons, uint dwExtraInfo);
      '@
      $mouseEvent = Add-Type -MemberDefinition $signature -Name "Mouse" -Namespace Win32 -PassThru
      [System.Windows.Forms.Cursor]::Position = New-Object System.Drawing.Point(${from.x}, ${from.y})
      $mouseEvent::mouse_event(0x0002, 0, 0, 0, 0)  // LEFTDOWN
      [System.Windows.Forms.Cursor]::Position = New-Object System.Drawing.Point(${to.x}, ${to.y})
      $mouseEvent::mouse_event(0x0004, 0, 0, 0, 0)  // LEFTUP
    `;
    spawnSync("powershell", ["-NoProfile", "-Command", psScript], { stdio: "ignore", timeout: 10000 });
  }

  async scrollPointer(deltaX: number, deltaY: number, _context: ToolContext): Promise<void> {
    if (this.closed) throw new Error("Controller is closed");
    const psScript = `
      Add-Type -AssemblyName System.Windows.Forms
      $signature = @'
        [DllImport("user32.dll")] public static extern void mouse_event(uint dwFlags, uint dx, uint dy, uint cButtons, uint dwExtraInfo);
      '@
      $mouseEvent = Add-Type -MemberDefinition $signature -Name "Mouse" -Namespace Win32 -PassThru
      if (${deltaY} -ne 0) {
        $clicks = [math]::Min([math]::Abs(${deltaY}) / 120, 10)
        for ($i = 0; $i -lt $clicks; $i++) {
          if (${deltaY} -gt 0) { $mouseEvent::mouse_event(0x0800, 0, 0, 0, 0) } else { $mouseEvent::mouse_event(0x1000, 0, 0, 0, 0) }
        }
      }
      if (${deltaX} -ne 0) {
        $clicks = [math]::Min([math]::Abs(${deltaX}) / 120, 10)
        for ($i = 0; $i -lt $clicks; $i++) {
          if (${deltaX} -gt 0) { $mouseEvent::mouse_event(0x0001, 0, 0, 0, 0) } else { $mouseEvent::mouse_event(0x0002, 0, 0, 0, 0) }
        }
      }
    `;
    spawnSync("powershell", ["-NoProfile", "-Command", psScript], { stdio: "ignore", timeout: 10000 });
  }

  async typeText(text: string, _context: ToolContext): Promise<void> {
    if (this.closed) throw new Error("Controller is closed");
    if (text.length > 10000) throw new Error("Text too long");
    // Use SendKeys via PowerShell
    const escaped = text.replace(/'/g, "''").replace(/"/g, '""');
    const psScript = `
      Add-Type -AssemblyName System.Windows.Forms
      [System.Windows.Forms.SendKeys]::SendWait('${escaped}')
    `;
    spawnSync("powershell", ["-NoProfile", "-Command", psScript], { stdio: "ignore", timeout: 10000 });
  }

  async pressKeys(keys: string[], _context: ToolContext): Promise<void> {
    if (this.closed) throw new Error("Controller is closed");
    if (keys.length > 4) throw new Error("Maximum 4 keys in a chord");
    // Use PowerShell SendKeys
    const keyMap: Record<string, string> = {
      CTRL: "^",
      ALT: "%",
      SHIFT: "+",
      META: "^",
      ENTER: "{ENTER}",
      TAB: "{TAB}",
      ESC: "{ESC}",
      SPACE: " ",
      BACKSPACE: "{BACKSPACE}",
      DELETE: "{DELETE}",
      HOME: "{HOME}",
      END: "{END}",
      PAGEUP: "{PGUP}",
      PAGEDOWN: "{PGDN}",
      ARROWUP: "{UP}",
      ARROWDOWN: "{DOWN}",
      ARROWLEFT: "{LEFT}",
      ARROWRIGHT: "{RIGHT}",
    };
    const mapped = keys.map(k => keyMap[k.toUpperCase()] || k).join("");
    const psScript = `
      Add-Type -AssemblyName System.Windows.Forms
      [System.Windows.Forms.SendKeys]::SendWait('${mapped}')
    `;
    spawnSync("powershell", ["-NoProfile", "-Command", psScript], { stdio: "ignore", timeout: 5000 });
  }

  async listWindows(_context: ToolContext): Promise<Array<{ id: string; title: string; application: string; focused: boolean }>> {
    if (this.closed) throw new Error("Controller is closed");
    const psScript = `
      Add-Type -AssemblyName System.Windows.Forms
      $windows = @()
      $signature = @'
        [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
        [DllImport("user32.dll")] public static extern int GetWindowText(IntPtr hWnd, System.Text.StringBuilder lpString, int nMaxCount);
        [DllImport("user32.dll")] public static extern int GetWindowTextLength(IntPtr hWnd);
        [DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr hWnd);
        [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr hWnd, out uint lpdwProcessId);
      '@
      $winApi = Add-Type -MemberDefinition $signature -Name "WinApi" -Namespace Win32 -PassThru
      $windows = @()
      $hwnd = [IntPtr]::Zero
      do {
        $hwnd = $winApi::FindWindowEx([IntPtr]::Zero, $hwnd, $null, $null)
        if ($hwnd -eq [IntPtr]::Zero) { break }
        if ($winApi::IsWindowVisible($hwnd)) {
          $length = $winApi::GetWindowTextLength($hwnd)
          if ($length -gt 0) {
            $sb = New-Object System.Text.StringBuilder($length + 1)
            $winApi::GetWindowText($hwnd, $sb, $length + 1) | Out-Null
            $title = $sb.ToString()
            $pid = 0
            $winApi::GetWindowThreadProcessId($hwnd, [ref]$pid)
            $process = Get-Process -Id $pid -ErrorAction SilentlyContinue
            $app = if ($process) { $process.ProcessName } else { "Unknown" }
            $focused = ($winApi::GetForegroundWindow() -eq $hwnd)
            $windows += @{ Id = "0x" + $hwnd.ToString("X"); Title = $title; Application = $app; Focused = $focused }
          }
        } while ($hwnd -ne [IntPtr]::Zero)
        $windows | ConvertTo-Json
    `;
    try {
      const result = spawnSync("powershell", ["-NoProfile", "-Command", psScript], { encoding: "utf8", timeout: 10000 });
      return JSON.parse(result.stdout.toString()) || [];
    } catch {
      return [];
    }
  }

  async focusWindow(windowId: string, _context: ToolContext): Promise<void> {
    if (this.closed) throw new Error("Controller is closed");
    const psScript = `
      $signature = @'
        [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr hWnd);
        [DllImport("user32.dll")] public static extern bool ShowWindow(IntPtr hWnd, int nCmdShow);
      '@
      $winApi = Add-Type -MemberDefinition $signature -Name "WinApi" -Namespace Win32 -PassThru
      $hwnd = [IntPtr]::Parse("${windowId}")
      $winApi::ShowWindow($hwnd, 9)  // SW_RESTORE
      $winApi::SetForegroundWindow($hwnd)
    `;
    spawnSync("powershell", ["-NoProfile", "-Command", psScript], { stdio: "ignore", timeout: 5000 });
  }

  stop(): void {
    this.closed = true;
  }

  reset(): void {
    this.closed = false;
  }
}