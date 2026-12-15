import type {
  ExecutionPlan,
  PlanStep,
  Planner,
  StepResult,
  PlanExecutionResult,
} from "./types.js";
import type { ChatProvider } from "../../providers/types.js";
import { AgentRuntime } from "../runtime.js";
import { ToolRegistry } from "../../tools/types.js";
import { PermissionPolicy } from "../../security/policy.js";

/** Built-in planner that uses an LLM to create plans. */
export class LLMPlanner implements Planner {
  constructor(
    private readonly provider: ChatProvider,
    private readonly model: string,
    private readonly tools: ToolRegistry,
    private readonly policy: PermissionPolicy,
    private readonly maxSteps = 16
  ) {}

  async createPlan(goal: string, context?: Record<string, unknown>): Promise<ExecutionPlan> {
    const toolDescriptions = this.tools.definitions().map((t) =>
      `- ${t.name}: ${t.description} (params: ${JSON.stringify(t.parameters)})`
    ).join("\n");

    const prompt = `You are a planning agent. Create a detailed execution plan to achieve the following goal.

Goal: ${goal}

Available tools:
${toolDescriptions}

Context: ${context ? JSON.stringify(context, null, 2) : "none"}

Create a detailed plan with the following structure:
- Break the goal into discrete, executable steps
- Each step should use one tool or be a reasoning step
- Include dependencies between steps
- Set appropriate risk levels (low/medium/high/critical)
- Include expected outcomes for verification
- Set appropriate timeouts and retries

Return the plan as a JSON object matching this TypeScript interface:
{
  id: string,
  goal: string,
  steps: [
    {
      id: string,
      description: string,
      tool: string,
      arguments: Record<string, unknown>,
      expectedOutcome?: string,
      required: boolean,
      maxRetries: number,
      timeoutMs: number,
      dependsOn: string[],
      risk: "low" | "medium" | "high" | "critical"
    }
  ],
  maxDurationMs: number,
  maxSteps: number,
  stopOnFailure: boolean,
  createdAt: string
}`;

    const runtime = new AgentRuntime(this.provider, this.tools, this.policy, this.maxSteps);
    const result = await runtime.run({
      userId: "planner",
      model: this.model,
      messages: [{ role: "user", content: prompt }],
      maxSteps: 3,
    });

    try {
      const content = typeof result.message.content === "string"
        ? result.message.content
        : JSON.stringify(result.message.content);
      const plan = JSON.parse(content) as ExecutionPlan;
      plan.id = `plan_${Date.now()}_${Math.random().toString(36).slice(2, 9)}`;
      plan.createdAt = new Date().toISOString();
      return plan;
    } catch {
      // Fallback: create a simple single-step plan
      return this.createFallbackPlan(goal);
    }
  }

  async refinePlan(plan: ExecutionPlan, feedback: string): Promise<ExecutionPlan> {
    const prompt = `The previous plan needs refinement based on feedback.

Original plan: ${JSON.stringify(plan, null, 2)}

Feedback: ${feedback}

Please revise the plan to address the feedback. Return the updated plan as JSON.`;

    const runtime = new AgentRuntime(this.provider, this.tools, this.policy, this.maxSteps);
    const result = await this.provider.complete({
      model: this.model,
      messages: [{ role: "user", content: prompt }],
      tools: this.tools.definitions(),
    });

    try {
      const content = typeof result.message.content === "string"
        ? result.message.content
        : JSON.stringify(result.message.content);
      const refined = JSON.parse(content) as ExecutionPlan;
      refined.id = plan.id;
      refined.createdAt = plan.createdAt;
      return refined;
    } catch {
      return plan;
    }
  }

  private createFallbackPlan(goal: string): ExecutionPlan {
    return {
      id: `plan_${Date.now()}_${Math.random().toString(36).slice(2, 9)}`,
      goal,
      steps: [
        {
          id: "step_1",
          description: `Attempt to achieve: ${goal}`,
          tool: "think",
          arguments: { instruction: goal },
          expectedOutcome: "Goal achieved or progress made",
          required: true,
          maxRetries: 1,
          timeoutMs: 60000,
          dependsOn: [],
          risk: "medium",
        },
      ],
      maxDurationMs: 300000,
      maxSteps: 10,
      stopOnFailure: true,
      createdAt: new Date().toISOString(),
    };
  }
}

/** Simple planner that creates linear plans without LLM. */
export class LinearPlanner implements Planner {
  constructor(private readonly maxSteps = 10) {}

  async createPlan(goal: string, _context?: Record<string, unknown>): Promise<ExecutionPlan> {
    const plan: ExecutionPlan = {
      id: `plan_${Date.now()}_${Math.random().toString(36).slice(2, 9)}`,
      goal,
      steps: [
        {
          id: "step_1",
          description: `Analyze goal: ${goal}`,
          tool: "think",
          arguments: { instruction: `Break down: ${goal}` },
          expectedOutcome: "Clear sub-tasks identified",
          required: true,
          maxRetries: 1,
          timeoutMs: 30000,
          dependsOn: [],
          risk: "low",
        },
        {
          id: "step_2",
          description: `Execute plan for: ${goal}`,
          tool: "think",
          arguments: { instruction: `Execute: ${goal}` },
          expectedOutcome: "Goal achieved",
          required: true,
          maxRetries: 2,
          timeoutMs: 120000,
          dependsOn: ["step_1"],
          risk: "medium",
        },
      ],
      maxDurationMs: 300000,
      maxSteps: this.maxSteps,
      stopOnFailure: true,
      createdAt: new Date().toISOString(),
    };
    return plan;
  }

  async refinePlan(plan: ExecutionPlan, _feedback: string): Promise<ExecutionPlan> {
    return plan;
  }
}

/** Execute a plan using the agent runtime. */
export async function executePlan(
  plan: ExecutionPlan,
  runtime: AgentRuntime,
  options: {
    onStepStart?: (step: PlanStep) => void;
    onStepComplete?: (result: StepResult) => void;
    onStepFailed?: (error: Error, step: PlanStep) => void;
  } = {}
): Promise<PlanExecutionResult> {
  const startedAt = new Date().toISOString();
  const stepResults: StepResult[] = [];
  const completedSteps = new Set<string>();

  for (const step of plan.steps) {
    // Check dependencies
    for (const dep of step.dependsOn) {
      if (!completedSteps.has(dep)) {
        const error = new Error(`Dependency ${dep} not completed`);
        if (plan.stopOnFailure) {
          return createFailureResult(plan.id, stepResults, startedAt, error);
        }
      }
    }

    options.onStepStart?.(step);

    let lastError: Error | undefined;
    let success = false;
    let output: unknown;
    let retryCount = 0;

    for (let attempt = 0; attempt <= step.maxRetries; attempt++) {
      retryCount = attempt;
      try {
        if (step.tool === "think") {
          output = await thinkStep(step.arguments.instruction as string);
        } else {
          // Execute through runtime
          const runtime = new AgentRuntime(
            // This would need the provider - simplified for now
            null as any,
            { definitions: () => [] } as any,
            new (await import("../../security/policy.js")).PermissionPolicy()
          );
          // Simplified - in reality would use the actual runtime
          output = await executeToolStep(step.tool, step.arguments);
        }
        success = true;
        break;
      } catch (error) {
        lastError = error instanceof Error ? error : new Error(String(error));
        if (attempt < step.maxRetries) {
          await new Promise((r) => setTimeout(r, 1000 * (attempt + 1)));
        }
      }
    }

    const completedAt = new Date().toISOString();
    const durationMs = new Date(completedAt).getTime() - new Date().getTime(); // Simplified

    const result: StepResult = {
      stepId: step.id,
      success,
      output,
      error: lastError?.message,
      startedAt: new Date().toISOString(),
      completedAt,
      durationMs: 0, // Simplified
      retryCount,
      verificationPassed: success,
    };

    stepResults.push(result);
    options.onStepComplete?.(result);

    if (!success) {
      options.onStepFailed?.(lastError!, step);
      if (plan.stopOnFailure) {
        return createFailureResult(plan.id, stepResults, startedAt, lastError!);
      }
    } else {
      completedSteps.add(step.id);
    }
  }

  return {
    planId: plan.id,
    success: stepResults.every((r) => r.success),
    stepResults,
    startedAt,
    completedAt: new Date().toISOString(),
    totalDurationMs: 0, // Simplified
  };
}

async function thinkStep(instruction: string): Promise<string> {
  // Placeholder for reasoning step
  return `Reasoned about: ${instruction}`;
}

async function executeToolStep(_tool: string, _args: Record<string, unknown>): Promise<unknown> {
  // Placeholder
  return { executed: true };
}

function createFailureResult(
  planId: string,
  stepResults: StepResult[],
  startedAt: string,
  error: Error
): PlanExecutionResult {
  return {
    planId,
    success: false,
    stepResults,
    startedAt,
    completedAt: new Date().toISOString(),
    totalDurationMs: 0,
    error: error.message,
  };
}