/** Raised when the native X11 environment is missing or unsupported. */
export class X11UnavailableError extends Error {
  override readonly name = "X11UnavailableError";
}

/** Raised when a requested point or region is outside the real display bounds. */
export class X11BoundsError extends RangeError {
  override readonly name = "X11BoundsError";
}

/** Raised when the requested window no longer exists in the current session. */
export class X11WindowNotFoundError extends Error {
  override readonly name = "X11WindowNotFoundError";
}

/** Raised when the window manager did not focus a requested window. */
export class X11FocusError extends Error {
  override readonly name = "X11FocusError";
}

/** Raised when a capture is malformed or exceeds the supported size. */
export class X11CaptureError extends Error {
  override readonly name = "X11CaptureError";
}

/** Raised when an action is attempted while the emergency-stop latch is active. */
export class X11EmergencyStopError extends Error {
  override readonly name = "X11EmergencyStopError";
}
