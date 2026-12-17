/**
 * Verification before reporting (autonomy tier 2).
 *
 * Buddy must never report "done" without proof. Every tool outcome is
 * classified from explicit evidence in the tool result itself:
 *
 * - "verified": the result carries an explicit success signal
 *   (for example a shell exit code of 0).
 * - "failed": the result carries an explicit failure signal
 *   (non-zero exit code, timeout, abort, error field), or the tool threw.
 * - "unknown": the tool ran, but its result proves neither success nor
 *   failure. Unknown is never presented as success.
 *
 * A run with no tool evidence is "unverified": model text alone is not proof.
 */

export type ToolOutcomeStatus = "verified" | "failed" | "unknown";

export interface ToolOutcomeEvidence {
  tool: string;
  step: number;
  status: ToolOutcomeStatus;
  /** Short, secret-free description of the evidence behind the status. */
  detail: string;
}

export type VerificationStatus = "verified" | "failed" | "unverified";

export interface VerificationReport {
  status: VerificationStatus;
  evidence: ToolOutcomeEvidence[];
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** Classify one executed tool result from its explicit signals only. */
export function classifyToolOutcome(
  tool: string,
  step: number,
  result: unknown,
): ToolOutcomeEvidence {
  if (isRecord(result)) {
    if (result.type === "shell" || "exitCode" in result) {
      if (result.timedOut === true) {
        return { tool, step, status: "failed", detail: "command timed out" };
      }
      if (result.aborted === true) {
        return { tool, step, status: "failed", detail: "command was aborted" };
      }
      if (typeof result.signal === "string" && result.signal.length > 0) {
        return { tool, step, status: "failed", detail: `command killed by signal ${result.signal}` };
      }
      if (result.exitCode === 0) {
        return { tool, step, status: "verified", detail: "exit code 0" };
      }
      if (typeof result.exitCode === "number") {
        return { tool, step, status: "failed", detail: `exit code ${result.exitCode}` };
      }
      return { tool, step, status: "unknown", detail: "no exit code reported" };
    }
    if (typeof result.error === "string" && result.error.length > 0) {
      return { tool, step, status: "failed", detail: result.error.slice(0, 200) };
    }
    if (result.ok === false || result.success === false) {
      return { tool, step, status: "failed", detail: "tool reported failure" };
    }
    if (result.ok === true || result.success === true || result.captured === true) {
      return { tool, step, status: "verified", detail: "tool reported success" };
    }
  }
  return { tool, step, status: "unknown", detail: "result carries no success or failure signal" };
}

/** Evidence for a tool that threw instead of returning a result. */
export function failedToolOutcome(tool: string, step: number, error: unknown): ToolOutcomeEvidence {
  const message = error instanceof Error ? error.message : String(error);
  return { tool, step, status: "failed", detail: message.slice(0, 200) };
}

/**
 * Aggregate tool evidence into one run-level verdict.
 * Any failure makes the run failed; verified requires at least one verified
 * outcome and no unknown ones; anything else is unverified.
 */
export function buildVerificationReport(evidence: ToolOutcomeEvidence[]): VerificationReport {
  const copied = evidence.map((entry) => ({ ...entry }));
  if (copied.some((entry) => entry.status === "failed")) {
    return { status: "failed", evidence: copied };
  }
  if (copied.length > 0 && copied.every((entry) => entry.status === "verified")) {
    return { status: "verified", evidence: copied };
  }
  return { status: "unverified", evidence: copied };
}

/** Deterministic, human-readable report citing the evidence behind the verdict. */
export function formatVerificationReport(report: VerificationReport): string {
  const lines: string[] = [];
  if (report.status === "failed") {
    lines.push("Verification: FAILED. The task is not done; the failure below is the result.");
  } else if (report.status === "verified") {
    lines.push("Verification: verified by tool evidence.");
  } else {
    lines.push("Verification: not verified. No tool evidence proves this result.");
  }
  for (const entry of report.evidence) {
    lines.push(`- step ${entry.step} ${entry.tool}: ${entry.status} (${entry.detail})`);
  }
  return lines.join("\n");
}

export class UnverifiedPublishError extends Error {
  constructor(status: VerificationStatus) {
    super(
      `Refusing to merge or publish: verification status is "${status}", not "verified". ` +
      "Fix the failure or run the missing verification first.",
    );
    this.name = "UnverifiedPublishError";
  }
}

/**
 * Hard gate for any future merge/publish path: only a verified report may
 * proceed. Failed and unverified reports both refuse.
 */
export function assertVerificationAllowsPublish(report: VerificationReport): void {
  if (report.status !== "verified") {
    throw new UnverifiedPublishError(report.status);
  }
}
