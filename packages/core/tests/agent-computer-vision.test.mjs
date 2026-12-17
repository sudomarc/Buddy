import test from "node:test";
import assert from "node:assert/strict";
import {
  AgentRuntime,
  PermissionPolicy,
  ToolRegistry,
} from "../dist/index.js";

const ONE_PIXEL_PNG = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+j8s8AAAAASUVORK5CYII=";

function capture(overrides = {}) {
  return {
    id: "x11-test-capture",
    width: 1,
    height: 1,
    mimeType: "image/png",
    base64: ONE_PIXEL_PNG,
    capturedAt: new Date().toISOString(),
    ...overrides,
  };
}

function registry(calls) {
  const tools = new ToolRegistry();
  tools.register({
    definition: { name: "computer_capture_screen", description: "Capture screen", parameters: { type: "object", properties: {}, additionalProperties: false } },
    risk: "sensitive",
    execute: async () => { calls.captures += 1; return calls.captureResult ?? capture(); },
  });
  tools.register({
    definition: { name: "computer_click_pointer", description: "Click", parameters: { type: "object", properties: {}, additionalProperties: false } },
    risk: "sensitive",
    execute: async () => { calls.actions += 1; return { clicked: true }; },
  });
  return tools;
}

function provider(responses, inspectRequest) {
  let index = 0;
  return {
    id: "vision-test",
    listModels: async () => [],
    complete: async (request) => {
      inspectRequest?.(request, index);
      const response = responses[index];
      index += 1;
      if (!response) throw new Error("Unexpected provider call.");
      return response;
    },
  };
}

function toolCall(name, id) {
  return { id, name, arguments: {} };
}

function assistant(...toolCalls) {
  return { message: { role: "assistant", content: "", toolCalls }, finishReason: "tool_calls" };
}

function finalAnswer() {
  return { message: { role: "assistant", content: "Done." }, finishReason: "stop" };
}

const policy = () => new PermissionPolicy([
  { toolName: "computer_capture_screen", mode: "ask" },
  { toolName: "computer_click_pointer", mode: "ask" },
]);

test("runtime sends a validated screenshot as image content to the next model step", async () => {
  const calls = { captures: 0, actions: 0 };
  const requests = [];
  const runtime = new AgentRuntime(
    provider([
      assistant(toolCall("computer_capture_screen", "capture-1")),
      assistant(toolCall("computer_click_pointer", "click-1")),
      finalAnswer(),
    ], (request) => requests.push(request)),
    registry(calls),
    policy(),
  );
  const approvals = [];
  const result = await runtime.run({
    userId: "test",
    model: "vision-test",
    modelCapabilities: ["chat", "tool-calling", "vision"],
    messages: [{ role: "user", content: "Click the button shown on screen." }],
    onToolApproval: async (request) => { approvals.push(request.toolName); return true; },
  });

  assert.equal(result.message.content, "Done.");
  assert.deepEqual(approvals, ["computer_capture_screen", "computer_click_pointer"]);
  assert.equal(calls.captures, 1);
  assert.equal(calls.actions, 1);
  const imageMessage = requests[1].messages.find((message) => Array.isArray(message.content));
  assert.ok(imageMessage, "second provider call contains a multipart user message");
  assert.equal(imageMessage.role, "user");
  assert.equal(imageMessage.content.find((part) => part.type === "image").source.data, ONE_PIXEL_PNG);
  assert.doesNotMatch(requests[1].messages.find((message) => message.role === "tool").content, /iVBOR/);
  assert.equal(result.messages.some((message) => Array.isArray(message.content) && message.content.some((part) => part.type === "image")), false);
  assert.ok(result.messages.some((message) => typeof message.content === "string" && message.content.includes("Desktop screenshot omitted from retained conversation history")));
});

test("runtime blocks a computer action in the same model step as a screen capture instead of executing it", async () => {
  const calls = { captures: 0, actions: 0 };
  const runtime = new AgentRuntime(
    provider([
      assistant(
        toolCall("computer_capture_screen", "capture-1"),
        toolCall("computer_click_pointer", "click-1"),
      ),
      finalAnswer(),
    ]),
    registry(calls),
    policy(),
  );
  const result = await runtime.run({
    userId: "test",
    model: "vision-test",
    modelCapabilities: ["tool-calling", "vision"],
    messages: [{ role: "user", content: "Click." }],
    onToolApproval: async () => true,
  });

  assert.equal(result.message.content, "Done.");
  assert.equal(calls.captures, 1);
  assert.equal(calls.actions, 0);
  const blocked = result.messages.find(
    (message) => message.role === "tool" && message.content.includes("previous model step first"),
  );
  assert.ok(blocked, "the blocked click returned a recoverable tool error instead of executing");
});

test("one screenshot authorizes at most one computer action", async () => {
  const calls = { captures: 0, actions: 0 };
  const runtime = new AgentRuntime(
    provider([
      assistant(toolCall("computer_capture_screen", "capture-1")),
      assistant(
        toolCall("computer_click_pointer", "click-1"),
        toolCall("computer_click_pointer", "click-2"),
      ),
      finalAnswer(),
    ]),
    registry(calls),
    policy(),
  );
  const result = await runtime.run({
    userId: "test",
    model: "vision-test",
    modelCapabilities: ["tool-calling", "vision"],
    messages: [{ role: "user", content: "Click twice." }],
    onToolApproval: async () => true,
  });

  assert.equal(result.message.content, "Done.");
  assert.equal(calls.captures, 1);
  assert.equal(calls.actions, 1);
  const blocked = result.messages.find(
    (message) => message.role === "tool" && message.content.includes("previous model step first"),
  );
  assert.ok(blocked, "the second click was blocked and reported as a recoverable tool error");
});

test("runtime rejects computer use without explicit vision and tool-calling capabilities", async () => {
  const calls = { captures: 0, actions: 0 };
  const runtime = new AgentRuntime(
    provider([assistant(toolCall("computer_capture_screen", "capture-1"))]),
    registry(calls),
    policy(),
  );
  await assert.rejects(runtime.run({
    userId: "test",
    model: "vision-test",
    modelCapabilities: ["chat", "tool-calling"],
    messages: [{ role: "user", content: "Look at my screen." }],
    onToolApproval: async () => true,
  }), /explicitly configured vision/i);
  assert.equal(calls.captures, 0);
});

test("runtime rejects malformed PNG, wrong MIME type, and mismatched dimensions", async (t) => {
  for (const [name, value] of [
    ["non-canonical base64", capture({ base64: "not-base64!" })],
    ["wrong MIME type", capture({ mimeType: "image/jpeg" })],
    ["wrong width", capture({ width: 2 })],
    ["invalid PNG signature", capture({ base64: Buffer.from("not a png").toString("base64") })],
  ]) {
    await t.test(name, async () => {
      const calls = { captures: 0, actions: 0, captureResult: value };
      const runtime = new AgentRuntime(
        provider([assistant(toolCall("computer_capture_screen", "capture-1"))]),
        registry(calls),
        policy(),
      );
      await assert.rejects(runtime.run({
        userId: "test",
        model: "vision-test",
        modelCapabilities: ["tool-calling", "vision"],
        messages: [{ role: "user", content: "Look at my screen." }],
        onToolApproval: async () => true,
      }));
    });
  }
});

test("runtime blocks a computer action on a screenshot older than 30 seconds instead of executing it", async () => {
  const calls = { captures: 0, actions: 0, captureResult: capture({ capturedAt: new Date(Date.now() - 31_000).toISOString() }) };
  const runtime = new AgentRuntime(
    provider([
      assistant(toolCall("computer_capture_screen", "capture-1")),
      assistant(toolCall("computer_click_pointer", "click-1")),
      finalAnswer(),
    ]),
    registry(calls),
    policy(),
  );
  const result = await runtime.run({
    userId: "test",
    model: "vision-test",
    modelCapabilities: ["tool-calling", "vision"],
    messages: [{ role: "user", content: "Click." }],
    onToolApproval: async () => true,
  });

  assert.equal(result.message.content, "Done.");
  assert.equal(calls.captures, 1);
  assert.equal(calls.actions, 0);
  const blocked = result.messages.find(
    (message) => message.role === "tool" && message.content.includes("previous model step first"),
  );
  assert.ok(blocked, "the stale capture did not authorize an action; recoverable error returned instead");
});

test("runtime recovers: same-step capture+click blocks the click, then fresh capture lets action succeed", async () => {
  const calls = { captures: 0, actions: 0 };
  const requests = [];
  const runtime = new AgentRuntime(
    {
      id: "vision-test",
      listModels: async () => [],
      complete: async (request) => {
        requests.push({ messages: [...(request.messages ?? [])] });
        if (requests.length === 1) {
          return {
            message: {
              role: "assistant",
              content: "",
              toolCalls: [toolCall("computer_capture_screen", "capture-1"), toolCall("computer_click_pointer", "click-1")],
            },
            finishReason: "tool_calls",
          };
        }
        if (requests.length === 2) {
          return { message: { role: "assistant", content: "", toolCalls: [toolCall("computer_capture_screen", "capture-2")] }, finishReason: "tool_calls" };
        }
        if (requests.length === 3) {
          return { message: { role: "assistant", content: "", toolCalls: [toolCall("computer_click_pointer", "click-2")] }, finishReason: "tool_calls" };
        }
        return { message: { role: "assistant", content: "Done." }, finishReason: "stop" };
      },
    },
    registry(calls),
    policy(),
  );
  const result = await runtime.run({
    userId: "test",
    model: "vision-test",
    modelCapabilities: ["tool-calling", "vision"],
    messages: [{ role: "user", content: "Click." }],
    onToolApproval: async () => true,
  });

  assert.equal(result.message.content, "Done.");
  assert.equal(calls.captures, 2);
  assert.equal(calls.actions, 1);
  const blocked = result.messages.find((message) => message.role === "tool" && typeof message.content === "string" && message.content.includes("previous model step first"));
  assert.ok(blocked, "same-step click was blocked with a recoverable error instead of executing");
  const freshImage = requests[2]?.messages.find((message) => Array.isArray(message.content) && message.content.some((part) => part.type === "image"));
  assert.ok(freshImage, "after blocking, a fresh capture was sent to the model before the action succeeded");
});
