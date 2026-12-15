import type { ToolDefinition } from "../../providers/types.js";

/** A single step in a plan. */
export interface PlanStep {
  /** Unique identifier for this step. */
  id: string;
  /** Human-readable description of what this step does. */
  description: string;
  /** The tool to invoke, or "think" for reasoning-only steps. */
  tool: string;
  /** Arguments to pass to the tool. */
  arguments: Record<string, unknown>;
  /** Expected outcome or success criteria for verification. */
  expectedOutcome?: string;
  /** Whether this step is required for plan success. */
  required: boolean;
  /** Maximum retries for this step. */
  maxRetries: number;
  /** Timeout in milliseconds. */
  timeoutMs: number;
  /** Dependencies on other step IDs (must complete first). */
  dependsOn: string[];
  /** Risk level of this step. */
  risk: "low" | "medium" | "high" | "critical";
}

/** A complete execution plan. */
export interface ExecutionPlan {
  /** Unique plan identifier. */
  id: string;
  /** High-level goal of this plan. */
  goal: string;
  /** Ordered steps to execute. */
  steps: PlanStep[];
  /** Maximum total execution time in milliseconds. */
  maxDurationMs: number;
  /** Maximum number of steps allowed. */
  maxSteps: number;
  /** Whether to stop on first failure. */
  stopOnFailure: boolean;
  /** Created timestamp. */
  createdAt: string;
  /** Optional metadata. */
  metadata?: Record<string, unknown>;
}

/** Result of executing a single step. */
export interface StepResult {
  stepId: string;
  success: boolean;
  output?: unknown;
  error?: string;
  startedAt: string;
  completedAt: string;
  durationMs: number;
  retryCount: number;
  verificationPassed?: boolean;
  verificationDetails?: string;
}

/** Result of executing a complete plan. */
export interface PlanExecutionResult {
  planId: string;
  success: boolean;
  stepResults: StepResult[];
  startedAt: string;
  completedAt: string;
  totalDurationMs: number;
  error?: string;
}

/** Interface for a planner that can create execution plans. */
export interface Planner {
  /** Create a plan to achieve a goal. */
  createPlan(goal: string, context?: Record<string, unknown>): Promise<ExecutionPlan>;

  /** Refine an existing plan based on new information. */
  refinePlan(plan: ExecutionPlan, feedback: string): Promise<ExecutionPlan>;
}

/** Result of verifying a step outcome. */
export interface VerificationResult {
  passed: boolean;
  confidence: number; // 0-1
  details: string;
  evidence?: unknown;
}

/** Interface for a verifier that can check step outcomes. */
export interface Verifier {
  /** Verify that a step's outcome matches expectations. */
  verify(step: import("../planning/types.js").PlanStep, result: unknown): Promise<VerificationResult>;
}