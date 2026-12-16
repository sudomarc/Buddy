import test from "node:test";
import assert from "node:assert/strict";
import {
  AgentRuntime,
  PermissionPolicy,
  ToolApprovalDeniedError,
  ToolApprovalRequiredError,
  ToolRegistry,
} from "../dist/index.js";

function createProvider() {
  return {
    id: "approval-test",
    listModels: async () => [],
    complete: async ({ messages }) => {
      if (messages.at(-1)?.role === "tool") {
        return { message: { role: "assistant", content: "Read completed." }, finishReason: "stop" };
      }
      return {
        message: {
          role: "assistant",
          content: "",
          toolCalls: [{ id: "approval-call", name: "fs_read", arguments: { path: "README.md" } }],
        },
        finishReason: "tool_calls",
      };
    },
  };
}

function createRegistry(executions) {
  const tools = new ToolRegistry();
  tools.register({
    definition: {
      name: "fs_read",
      description: "Read one file",
      parameters: {
        type: "object",
        properties: { path: { type: "string" } },
        required: ["path"],
        additionalProperties: false,
      },
    },
    risk: "sensitive",
    execute: async () => {
      executions.count += 1;
      return { content: "ok" };
    },
  });
  return tools;
}

test("agent executes a sensitive tool only after approving that exact call", async () => {
  const executions = { count: 0 };
  const runtime = new AgentRuntime(
    createProvider(),
    createRegistry(executions),
    new PermissionPolicy([{ toolName: "fs_read", mode: "ask" }]),
  );
  const approvals = [];
  const result = await runtime.run({
    userId: "local",
    model: "test",
    messages: [{ role: "user", content: "Read README.md" }],
    onToolApproval: async (request) => {
      approvals.push(request);
      return true;
    },
  });

  assert.equal(result.message.content, "Read completed.");
  assert.equal(executions.count, 1);
  assert.equal(approvals.length, 1);
  assert.deepEqual(approvals[0].arguments, { path: "README.md" });
  assert.equal(approvals[0].toolName, "fs_read");
});

test("agent denies a tool when the user rejects its approval", async () => {
  const executions = { count: 0 };
  const runtime = new AgentRuntime(
    createProvider(),
    createRegistry(executions),
    new PermissionPolicy([{ toolName: "fs_read", mode: "ask" }]),
  );

  await assert.rejects(
    runtime.run({
      userId: "local",
      model: "test",
      messages: [{ role: "user", content: "Read README.md" }],
      onToolApproval: async () => false,
    }),
    (error) => error instanceof ToolApprovalDeniedError,
  );
  assert.equal(executions.count, 0);
});

test("agent fails closed when confirmation is required but no approval handler exists", async () => {
  const executions = { count: 0 };
  const runtime = new AgentRuntime(
    createProvider(),
    createRegistry(executions),
    new PermissionPolicy([{ toolName: "fs_read", mode: "ask" }]),
  );

  await assert.rejects(
    runtime.run({
      userId: "local",
      model: "test",
      messages: [{ role: "user", content: "Read README.md" }],
    }),
    (error) => error instanceof ToolApprovalRequiredError,
  );
  assert.equal(executions.count, 0);
});
