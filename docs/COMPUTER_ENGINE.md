# Computer Engine

## Product requirement

Buddy Desktop is intended to control the user's real computer, not just call connected-service APIs. The target interaction surface includes screen capture, pointer movement, mouse clicks, drag and scroll, keyboard text and shortcuts, window enumeration and focus.

## Core contract

The shared TypeScript ComputerController is the boundary between the agent and a native desktop host. The core registers nine validated tools:

- computer_capture_screen
- computer_move_pointer
- computer_click_pointer
- computer_drag_pointer
- computer_scroll_pointer
- computer_type_text
- computer_press_keys
- computer_list_windows
- computer_focus_window

All tools are marked sensitive. The existing permission policy defaults to deny. Their declared JSON Schemas are compiled when registered, and model-generated arguments are rejected by schema validation and computer-specific checks before native dispatch. A desktop host must implement real native actions; the interface is not an OS driver and does not simulate a working cursor.

## Required native-host properties

- OS permission checks for accessibility/input and screen capture.
- Actual display bounds and window validation.
- Cancellation propagated from the agent runtime.
- Visible indication while Buddy is controlling the computer.
- Immediate emergency stop.
- No hidden persistence or remote-control channel.

Screen contents, browser pages, files and model-generated tool arguments are untrusted. They must not override Buddy's system policy or permission rules.

## Vision limitation

The current provider message contract is text-only. The screenshot tool returns image bytes, but they are not yet passed to a model as image content. A vision-capable message contract and provider capability check are required before screenshot interpretation can be described as implemented.

## Platform strategy

Implement one native desktop host first, then add the remaining desktop operating systems behind the same contract. Mobile applications can pair with and delegate to a reachable desktop, but must respect Android/iOS sandbox and background-execution rules.
