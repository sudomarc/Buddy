import type { Key } from "./keys.js";

/** State of the single-line input editor. */
export interface EditorState {
  /** Text currently being edited. */
  buffer: string;
  /** Cursor position inside `buffer`, measured in UTF-16 code units. */
  cursor: number;
  /** Submitted lines, oldest first. */
  history: string[];
  /** Index into `history`; `history.length` means "editing a fresh line". */
  historyIndex: number;
  /** Buffer content that was present when history browsing started. */
  draft: string;
}

export type EditorAction =
  | "none"
  | "insert"
  | "submit"
  | "exit"
  | "cancel"
  | "clear-screen"
  | "delete-left"
  | "delete-right"
  | "delete-word-left"
  | "delete-to-start"
  | "move-left"
  | "move-right"
  | "move-start"
  | "move-end"
  | "history-prev"
  | "history-next";

export interface EditorResult {
  state: EditorState;
  action: EditorAction;
}

export function createEditorState(history: string[] = []): EditorState {
  return { buffer: "", cursor: 0, history: [...history], historyIndex: history.length, draft: "" };
}

/**
 * Applies one key press to the editor state.
 *
 * The function is pure so the key map can be tested without a terminal.
 */
export function applyEditorKey(state: EditorState, key: Key): EditorResult {
  switch (key.name) {
    case "char": {
      if (!key.char) return { state, action: "none" };
      const buffer = state.buffer.slice(0, state.cursor) + key.char + state.buffer.slice(state.cursor);
      return { state: { ...state, buffer, cursor: state.cursor + key.char.length }, action: "insert" };
    }
    case "enter":
      return { state, action: "submit" };
    case "backspace": {
      if (state.cursor === 0) return { state, action: "none" };
      const buffer = state.buffer.slice(0, state.cursor - 1) + state.buffer.slice(state.cursor);
      return { state: { ...state, buffer, cursor: state.cursor - 1 }, action: "delete-left" };
    }
    case "delete": {
      if (state.cursor >= state.buffer.length) return { state, action: "none" };
      const buffer = state.buffer.slice(0, state.cursor) + state.buffer.slice(state.cursor + 1);
      return { state: { ...state, buffer }, action: "delete-right" };
    }
    case "ctrl+u": {
      if (state.cursor === 0) return { state, action: "none" };
      return {
        state: { ...state, buffer: state.buffer.slice(state.cursor), cursor: 0 },
        action: "delete-to-start",
      };
    }
    case "ctrl+w": {
      if (state.cursor === 0) return { state, action: "none" };
      const before = state.buffer.slice(0, state.cursor);
      const trimmed = before.replace(/\s*\S+$/, "");
      return {
        state: { ...state, buffer: trimmed + state.buffer.slice(state.cursor), cursor: trimmed.length },
        action: "delete-word-left",
      };
    }
    case "left":
      if (state.cursor === 0) return { state, action: "none" };
      return { state: { ...state, cursor: state.cursor - 1 }, action: "move-left" };
    case "right":
      if (state.cursor >= state.buffer.length) return { state, action: "none" };
      return { state: { ...state, cursor: state.cursor + 1 }, action: "move-right" };
    case "home":
    case "ctrl+a":
      if (state.cursor === 0) return { state, action: "none" };
      return { state: { ...state, cursor: 0 }, action: "move-start" };
    case "end":
    case "ctrl+e":
      if (state.cursor === state.buffer.length) return { state, action: "none" };
      return { state: { ...state, cursor: state.buffer.length }, action: "move-end" };
    case "up": {
      if (state.history.length === 0) return { state, action: "none" };
      const draft = state.historyIndex === state.history.length ? state.buffer : state.draft;
      const historyIndex = Math.max(0, state.historyIndex - 1);
      const entry = state.history[historyIndex];
      if (entry === undefined) return { state, action: "none" };
      return {
        state: { ...state, buffer: entry, cursor: entry.length, historyIndex, draft },
        action: "history-prev",
      };
    }
    case "down": {
      if (state.historyIndex >= state.history.length) return { state, action: "none" };
      const historyIndex = state.historyIndex + 1;
      if (historyIndex === state.history.length) {
        return {
          state: { ...state, buffer: state.draft, cursor: state.draft.length, historyIndex },
          action: "history-next",
        };
      }
      const entry = state.history[historyIndex];
      if (entry === undefined) return { state, action: "none" };
      return {
        state: { ...state, buffer: entry, cursor: entry.length, historyIndex },
        action: "history-next",
      };
    }
    case "ctrl+l":
      return { state, action: "clear-screen" };
    case "ctrl+c": {
      if (state.buffer.length === 0) return { state, action: "exit" };
      return { state: { ...state, buffer: "", cursor: 0 }, action: "cancel" };
    }
    case "ctrl+d": {
      if (state.buffer.length === 0) return { state, action: "exit" };
      if (state.cursor >= state.buffer.length) return { state, action: "none" };
      const buffer = state.buffer.slice(0, state.cursor) + state.buffer.slice(state.cursor + 1);
      return { state: { ...state, buffer }, action: "delete-right" };
    }
    default:
      return { state, action: "none" };
  }
}

/** Records a submitted line in the history. */
export function commitHistory(state: EditorState, line: string): EditorState {
  const trimmed = line.trim();
  if (trimmed.length === 0) return state;
  const history = [...state.history.filter((entry) => entry !== trimmed), trimmed];
  return { ...state, history, historyIndex: history.length, draft: "" };
}
