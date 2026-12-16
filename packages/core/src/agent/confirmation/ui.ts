import type {
  ConfirmationContext,
  ConfirmationResult,
  ConfirmationPolicy,
  ConfirmationUI,
  ConfirmationActionType,
  ConfirmationRiskLevel,
} from "./types.js";

/** Default timeout for confirmation requests. */
const DEFAULT_CONFIRMATION_TIMEOUT_MS = 30000;

/** Default confirmation policy. */
const DEFAULT_CONFIRMATION_POLICY: ConfirmationPolicy = {
  requireConfirmationFor: ["medium", "high", "critical"],
  autoApproveActions: [],
  autoDenyActions: [],
  maxConfirmationsPerSession: 50,
  confirmationTimeoutMs: 30000,
};

/** Terminal-based confirmation UI for CLI/terminal environments. */
export class TerminalConfirmationUI implements ConfirmationUI {
  private policy: ConfirmationPolicy;
  private confirmationCount = 0;
  private lastResetTime = Date.now();

  constructor(policy: ConfirmationPolicy = DEFAULT_CONFIRMATION_POLICY) {
    this.policy = { ...DEFAULT_CONFIRMATION_POLICY, ...policy };
  }

  /** Check if confirmation is required for an action. */
  private requiresConfirmation(context: ConfirmationContext): boolean {
    const riskLevels: ConfirmationRiskLevel[] = ["low", "medium", "high", "critical"];
    const contextRiskIndex = riskLevels.indexOf(context.riskLevel);
    // Unknown risk values fail closed.
    if (contextRiskIndex < 0) return true;
    const requiredLevels = this.policy.requireConfirmationFor
      .map((level) => riskLevels.indexOf(level))
      .filter((level) => level >= 0);
    return requiredLevels.some((level) => contextRiskIndex >= level);
  }

  /** Check if we've exceeded the confirmation limit for this session. */
  private checkSessionLimit(): boolean {
    const now = Date.now();
    if (now - this.lastResetTime > 3600000) {
      // Reset after 1 hour
      this.confirmationCount = 0;
      this.lastResetTime = now;
    }
    return this.confirmationCount >= this.policy.maxConfirmationsPerSession;
  }

  async requestConfirmation(context: ConfirmationContext): Promise<ConfirmationResult> {
    const timestamp = new Date().toISOString();
    if (this.policy.autoDenyActions.includes(context.actionType)) {
      return { confirmed: false, reason: "Action denied by confirmation policy.", timestamp, userId: "system" };
    }
    if (this.policy.autoApproveActions.includes(context.actionType)
      || (context.confirmationRequired !== true && !this.requiresConfirmation(context))) {
      return { confirmed: true, timestamp, userId: "system" };
    }

    // Check session limit
    if (this.checkSessionLimit()) {
      throw new Error("Confirmation limit exceeded for this session. Please restart to continue.");
    }

    // For CLI, we'll use a simple prompt
    // In a real implementation, this would use a proper prompt library
    const { stdin, stdout } = process;
    const readline = await import("readline");
    const rl = readline.createInterface({ input: stdin, output: stdout });

    const resourceList = context.resources.length > 0
      ? `\n  Affected resources:\n  - ${context.resources.join("\n  - ")}`
      : "";

    const riskColors: Record<string, string> = {
      low: "\x1b[32m",      // green
      medium: "\x1b[33m",   // yellow
      high: "\x1b[31m",     // red
      critical: "\x1b[35m", // magenta
    };
    const riskColor = riskColors[context.riskLevel] || "\x1b[0m";
    const resetColor = "\x1b[0m";

    const prompt = `
${riskColor}⚠ ${context.riskLevel.toUpperCase()} RISK ACTION REQUIRES CONFIRMATION${resetColor}

Action: ${context.description}
${resourceList}

Risk Level: ${riskColor}${context.riskLevel}${resetColor}
Reversible: ${context.reversible ? "Yes" : "No"}

Are you sure you want to proceed? (y/N): `;

    return new Promise((resolve) => {
      const timeout = setTimeout(() => {
        rl.close();
        resolve({
          confirmed: false,
          reason: "Confirmation timed out",
          timestamp: new Date().toISOString(),
          userId: "user",
        });
      }, this.policy.confirmationTimeoutMs || 30000);

      rl.question(prompt, (answer) => {
        clearTimeout(timeout);
        rl.close();
        const confirmed = answer.trim().toLowerCase() === "y" || answer.trim().toLowerCase() === "yes";
        if (confirmed) {
          this.confirmationCount++;
        }
        resolve({
          confirmed,
          reason: confirmed ? undefined : "User declined",
          timestamp: new Date().toISOString(),
          userId: "user",
        });
      });
    });
  }

  async requestCustomConfirmation(
    title: string,
    message: string,
    options: { confirmLabel: string; cancelLabel: string; destructive?: boolean }
  ): Promise<boolean> {
    const { stdin, stdout } = process;
    const readline = await import("readline");
    const rl = readline.createInterface({ input: process.stdin, output: process.stdout });

    const destructive = options.destructive ? "\x1b[31m" : "";
    const reset = "\x1b[0m";

    const prompt = `
${destructive}⚠ ${title}${reset}

${message}

${options.confirmLabel} / ${options.cancelLabel}: `;

    return new Promise((resolve) => {
      rl.question(prompt, (answer) => {
        rl.close();
        const confirmed = answer.trim().toLowerCase() === options.confirmLabel.toLowerCase().charAt(0);
        resolve(confirmed);
      });
    });
  }

  /** Reset the confirmation counter. */
  resetCounter(): void {
    this.confirmationCount = 0;
    this.lastResetTime = Date.now();
  }

  /** Get current confirmation count. */
  getConfirmationCount(): number {
    return this.confirmationCount;
  }

  /** Update the confirmation policy. */
  setPolicy(policy: Partial<ConfirmationPolicy>): void {
    this.policy = { ...this.policy, ...policy };
  }

  /** Get current policy. */
  getPolicy(): ConfirmationPolicy {
    return { ...this.policy };
  }
}

/** GUI-based confirmation UI (for desktop app). */
export class GUIConfirmationUI implements ConfirmationUI {
  private pendingConfirmations = new Map<string, {
    resolve: (result: ConfirmationResult) => void;
    reject: (error: Error) => void;
    timeout: NodeJS.Timeout;
  }>();

  constructor(private getMainWindow?: () => import("electron").BrowserWindow | null) {}

  async requestConfirmation(context: ConfirmationContext): Promise<ConfirmationResult> {
    // The runtime calls this only when its permission policy requires approval.
    // Never auto-approve sensitive/medium-risk actions at the UI boundary.
    // For high/critical risk, send IPC request to renderer
    const mainWindow = this.getMainWindow?.();
    if (!mainWindow || mainWindow.isDestroyed()) {
      return {
        confirmed: false,
        reason: "No active window for confirmation dialog",
        timestamp: new Date().toISOString(),
        userId: "user",
      };
    }

    // Generate a unique ID for this confirmation request
    const requestId = `confirm_${Date.now()}_${Math.random().toString(36).slice(2, 9)}`;

    // Send confirmation request to renderer
    mainWindow.webContents.send("confirmation:request", { requestId, context });

    // Wait for response from renderer
    return new Promise((resolve, reject) => {
      const timeout = setTimeout(() => {
        const pending = this.pendingConfirmations.get(requestId);
        if (!pending) return;
        this.pendingConfirmations.delete(requestId);
        reject(new Error("Confirmation request timed out"));
      }, 60000);
      this.pendingConfirmations.set(requestId, { resolve, reject, timeout });
    });
  }

  /** Handle confirmation response from renderer. */
  handleResponse(requestId: string, confirmed: boolean, reason?: string): void {
    const pending = this.pendingConfirmations.get(requestId);
    if (pending) {
      this.pendingConfirmations.delete(requestId);
      clearTimeout(pending.timeout);
      pending.resolve({ confirmed, reason, timestamp: new Date().toISOString(), userId: "user" });
    }
  }

  async requestCustomConfirmation(
    title: string,
    message: string,
    options: { confirmLabel: string; cancelLabel: string; destructive?: boolean }
  ): Promise<boolean> {
    // In a real implementation, this would show a modal dialog
    console.log(`[CONFIRMATION] ${title}: ${message}`);
    return false; // Default to safe (deny)
  }
}

/** Factory for creating confirmation UIs. */
export function createConfirmationUI(type: "terminal" | "gui" = "terminal", policy?: any): any {
  switch (type) {
    case "terminal":
      return new TerminalConfirmationUI(policy);
    case "gui":
      return new GUIConfirmationUI();
    default:
      return new TerminalConfirmationUI(policy);
  }
}

export { DEFAULT_CONFIRMATION_POLICY } from "./types.js";