import type { ToolDefinition } from "../providers/types.js";
import type { ToolRisk } from "../security/policy.js";
import type { BuddyTool, ToolContext } from "../tools/types.js";
import { ToolRegistry } from "../tools/types.js";

export interface ComputerPoint { x: number; y: number }
export interface ComputerScreenRegion { x: number; y: number; width: number; height: number }
export interface ComputerScreenCapture {
  id: string;
  width: number;
  height: number;
  mimeType: "image/png" | "image/jpeg" | "image/webp";
  base64: string;
  capturedAt: string;
}
export type ComputerMouseButton = "left" | "middle" | "right";
export interface ComputerWindow { id: string; title: string; application: string; focused: boolean }

/** Native desktop host boundary. The core does not itself synthesize OS input. */
export interface ComputerController {
  captureScreen(region: ComputerScreenRegion | undefined, context: ToolContext): Promise<ComputerScreenCapture>;
  movePointer(point: ComputerPoint, context: ToolContext): Promise<void>;
  clickPointer(button: ComputerMouseButton, clickCount: 1 | 2, context: ToolContext): Promise<void>;
  dragPointer(from: ComputerPoint, to: ComputerPoint, button: ComputerMouseButton, context: ToolContext): Promise<void>;
  scrollPointer(deltaX: number, deltaY: number, context: ToolContext): Promise<void>;
  typeText(text: string, context: ToolContext): Promise<void>;
  pressKeys(keys: string[], context: ToolContext): Promise<void>;
  listWindows(context: ToolContext): Promise<ComputerWindow[]>;
  focusWindow(windowId: string, context: ToolContext): Promise<void>;
  /** Immediately halt in-flight native actions and latch the host until reset. */
  stop(): void;
  /** Re-enable native control after an emergency stop. */
  reset(): void;
}

export const COMPUTER_MAX_COORDINATE = 32_767;
export const COMPUTER_MAX_REGION_SIZE = 16_384;
export const COMPUTER_MAX_TEXT_LENGTH = 10_000;
export const COMPUTER_MAX_SCROLL_DELTA = 10_000;
export const COMPUTER_MAX_CHORD_LENGTH = 4;
export const COMPUTER_KEY_NAMES: readonly string[] = Object.freeze([
  "CTRL", "ALT", "SHIFT", "META", "ENTER", "TAB", "ESC", "SPACE", "BACKSPACE", "DELETE",
  "HOME", "END", "PAGEUP", "PAGEDOWN", "ARROWUP", "ARROWDOWN", "ARROWLEFT", "ARROWRIGHT",
  ..."ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789".split(""),
  ...Array.from({ length: 24 }, (_, index) => "F" + (index + 1)),
]);
const maxCoordinate = COMPUTER_MAX_COORDINATE;
const maxTextLength = COMPUTER_MAX_TEXT_LENGTH;
const maxScrollDelta = COMPUTER_MAX_SCROLL_DELTA;
const maxRegionSize = COMPUTER_MAX_REGION_SIZE;
const maxChordLength = COMPUTER_MAX_CHORD_LENGTH;
const allowedKeys = new Set(COMPUTER_KEY_NAMES);

function asObject(value: unknown, label: string): Record<string, unknown> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) throw new TypeError(label + " must be an object.");
  return value as Record<string, unknown>;
}
function onlyKeys(value: Record<string, unknown>, allowed: string[], label: string): void {
  const extra = Object.keys(value).filter((key) => !allowed.includes(key));
  if (extra.length) throw new TypeError(label + " contains unsupported field(s): " + extra.join(", ") + ".");
}
function coordinate(value: unknown, label: string): number {
  if (typeof value !== "number" || !Number.isInteger(value) || value < 0 || value > maxCoordinate) {
    throw new TypeError(label + " must be an integer between 0 and " + maxCoordinate + ".");
  }
  return value;
}
function parsePoint(value: unknown, label: string): ComputerPoint {
  const input = asObject(value, label);
  onlyKeys(input, ["x", "y"], label);
  return { x: coordinate(input.x, label + ".x"), y: coordinate(input.y, label + ".y") };
}
function parseButton(value: unknown): ComputerMouseButton {
  if (value !== "left" && value !== "middle" && value !== "right") throw new TypeError("button must be left, middle or right.");
  return value;
}
function emptyArguments(value: unknown, label: string): void {
  onlyKeys(asObject(value, label), [], label);
}
function schema(properties: Record<string, unknown>, required: string[] = []): Record<string, unknown> {
  return { type: "object", properties, required, additionalProperties: false };
}
function tool(definition: ToolDefinition, execute: BuddyTool["execute"], risk: ToolRisk): BuddyTool {
  return { definition, risk, execute };
}

/** Register computer-use tools with caller-supplied risk classifications. */
export function registerComputerTools(
  registry: ToolRegistry,
  controller: ComputerController,
  riskOverrides: Readonly<Record<string, ToolRisk>> = {},
): void {
  const makeTool = (definition: ToolDefinition, execute: BuddyTool["execute"]): BuddyTool =>
    tool(definition, execute, riskOverrides[definition.name] ?? "sensitive");
  const pointSchema = {
    type: "object",
    properties: { x: { type: "integer", minimum: 0, maximum: maxCoordinate }, y: { type: "integer", minimum: 0, maximum: maxCoordinate } },
    required: ["x", "y"], additionalProperties: false,
  };
  const tools: BuddyTool[] = [
    makeTool({
      name: "computer_capture_screen",
      description: "Capture the visible desktop or a screen region. A vision-capable provider is required to interpret the image.",
      parameters: schema({ region: {
        type: "object",
        properties: {
          x: { type: "integer", minimum: 0, maximum: maxCoordinate },
          y: { type: "integer", minimum: 0, maximum: maxCoordinate },
          width: { type: "integer", minimum: 1, maximum: maxRegionSize },
          height: { type: "integer", minimum: 1, maximum: maxRegionSize },
        },
        required: ["x", "y", "width", "height"], additionalProperties: false,
      } }),
    }, async (args, context) => {
      const input = asObject(args, "capture_screen arguments");
      onlyKeys(input, ["region"], "capture_screen arguments");
      if (input.region === undefined || input.region === null) return controller.captureScreen(undefined, context);
      const region = asObject(input.region, "region");
      onlyKeys(region, ["x", "y", "width", "height"], "region");
      const x = coordinate(region.x, "region.x");
      const y = coordinate(region.y, "region.y");
      const width = coordinate(region.width, "region.width");
      const height = coordinate(region.height, "region.height");
      if (width < 1 || height < 1 || width > maxRegionSize || height > maxRegionSize) throw new TypeError("region width and height must be between 1 and " + maxRegionSize + " pixels.");
      if (x + width - 1 > maxCoordinate || y + height - 1 > maxCoordinate) throw new TypeError("region extends beyond the supported screen coordinate range.");
      return controller.captureScreen({ x, y, width, height }, context);
    }),
    makeTool({
      name: "computer_move_pointer", description: "Move the mouse pointer to physical screen coordinates in pixels.",
      parameters: schema({ x: pointSchema.properties.x, y: pointSchema.properties.y }, ["x", "y"]),
    }, async (args, context) => controller.movePointer(parsePoint(args, "point"), context)),
    makeTool({
      name: "computer_click_pointer", description: "Click at the current pointer location; clickCount can be 1 or 2.",
      parameters: schema({ button: { type: "string", enum: ["left", "middle", "right"] }, clickCount: { type: "integer", enum: [1, 2], default: 1 } }),
    }, async (args, context) => {
      const input = asObject(args, "click_pointer arguments");
      onlyKeys(input, ["button", "clickCount"], "click_pointer arguments");
      const button = parseButton(input.button ?? "left");
      const clickCount = input.clickCount ?? 1;
      if (clickCount !== 1 && clickCount !== 2) throw new TypeError("clickCount must be 1 or 2.");
      return controller.clickPointer(button, clickCount, context);
    }),
    makeTool({
      name: "computer_drag_pointer", description: "Drag the pointer from one screen coordinate to another.",
      parameters: schema({ from: pointSchema, to: pointSchema, button: { type: "string", enum: ["left", "middle", "right"], default: "left" } }, ["from", "to"]),
    }, async (args, context) => {
      const input = asObject(args, "drag_pointer arguments");
      onlyKeys(input, ["from", "to", "button"], "drag_pointer arguments");
      return controller.dragPointer(parsePoint(input.from, "from"), parsePoint(input.to, "to"), parseButton(input.button ?? "left"), context);
    }),
    makeTool({
      name: "computer_scroll_pointer", description: "Scroll the window under the pointer using horizontal and/or vertical deltas.",
      parameters: schema({ deltaX: { type: "number", minimum: -maxScrollDelta, maximum: maxScrollDelta, default: 0 }, deltaY: { type: "number", minimum: -maxScrollDelta, maximum: maxScrollDelta } }, ["deltaY"]),
    }, async (args, context) => {
      const input = asObject(args, "scroll_pointer arguments");
      onlyKeys(input, ["deltaX", "deltaY"], "scroll_pointer arguments");
      const deltaX = input.deltaX ?? 0;
      const deltaY = input.deltaY;
      if (typeof deltaX !== "number" || !Number.isFinite(deltaX) || Math.abs(deltaX) > maxScrollDelta) throw new TypeError("deltaX is outside the supported range.");
      if (typeof deltaY !== "number" || !Number.isFinite(deltaY) || Math.abs(deltaY) > maxScrollDelta) throw new TypeError("deltaY is outside the supported range.");
      if (deltaX === 0 && deltaY === 0) throw new TypeError("At least one scroll delta must be non-zero.");
      return controller.scrollPointer(deltaX, deltaY, context);
    }),
    makeTool({
      name: "computer_type_text", description: "Type literal text into the focused application (maximum 10000 characters).",
      parameters: schema({ text: { type: "string", minLength: 1, maxLength: maxTextLength } }, ["text"]),
    }, async (args, context) => {
      const input = asObject(args, "type_text arguments");
      onlyKeys(input, ["text"], "type_text arguments");
      if (typeof input.text !== "string" || input.text.length < 1 || input.text.length > maxTextLength || input.text.includes("\u0000")) throw new TypeError("text must be a non-empty string of at most 10000 characters without NUL bytes.");
      return controller.typeText(input.text, context);
    }),
    makeTool({
      name: "computer_press_keys", description: "Press a key or chord, e.g. [CTRL, L] or [ENTER]. Supports modifiers, letters, digits, navigation keys and F1-F24.",
      parameters: schema({ keys: { type: "array", minItems: 1, maxItems: maxChordLength, items: { type: "string" } } }, ["keys"]),
    }, async (args, context) => {
      const input = asObject(args, "press_keys arguments");
      onlyKeys(input, ["keys"], "press_keys arguments");
      if (!Array.isArray(input.keys) || input.keys.length < 1 || input.keys.length > maxChordLength) throw new TypeError("keys must contain between 1 and " + maxChordLength + " key names.");
      const keys = input.keys.map((item) => {
        if (typeof item !== "string" || !allowedKeys.has(item.toUpperCase())) throw new TypeError("Unsupported key name.");
        return item.toUpperCase();
      });
      if (new Set(keys).size !== keys.length) throw new TypeError("A key chord cannot contain duplicate keys.");
      return controller.pressKeys(keys, context);
    }),
    makeTool({
      name: "computer_list_windows", description: "List windows visible to the current desktop session, including application, title and focus state.",
      parameters: schema({}),
    }, async (args, context) => { emptyArguments(args, "list_windows arguments"); return controller.listWindows(context); }),
    makeTool({
      name: "computer_focus_window", description: "Bring a window identified by computer_list_windows to the foreground.",
      parameters: schema({ windowId: { type: "string", minLength: 1, maxLength: 128 } }, ["windowId"]),
    }, async (args, context) => {
      const input = asObject(args, "focus_window arguments");
      onlyKeys(input, ["windowId"], "focus_window arguments");
      if (typeof input.windowId !== "string" || !input.windowId.trim() || input.windowId.length > 128) throw new TypeError("windowId must be a non-empty string of at most 128 characters.");
      return controller.focusWindow(input.windowId, context);
    }),
  ];
  for (const item of tools) registry.register(item);
}
