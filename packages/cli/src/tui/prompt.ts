import type { Styler } from "./ansi.js";
import { describeToolAction, describeToolArguments } from "./activity.js";
import { type KeyReader, type RawInput } from "./keys.js";

export interface PromptOptions {
  input: RawInput;
  output: NodeJS.WriteStream;
  styler: Styler;
  /** True when the input is a terminal that can echo a hidden value. */
  interactive: boolean;
  /** Shared key reader used when the input is a terminal. */
  keys?: KeyReader;
  signal?: AbortSignal;
}

/** Reads a visible single-line answer. */
export async function promptText(label: string, options: PromptOptions): Promise<string | undefined> {
  const reader = options.interactive ? options.keys : undefined;
  if (!reader) return undefined;

  let value = "";
  options.output.write(`${label} `);

  for (;;) {
    const key = await reader.next(options.signal);
    if (key.name === "char" && key.char !== undefined) {
      value += key.char;
      options.output.write(key.char);
      continue;
    }
    if (key.name === "backspace") {
      if (value.length === 0) continue;
      value = value.slice(0, -1);
      options.output.write("\b \b");
      continue;
    }
    if (key.name === "enter") {
      options.output.write("\n");
      return value.trim();
    }
    if (key.name === "ctrl+c" || key.name === "escape") {
      options.output.write(`\n${options.styler.muted("Cancelled.")}\n`);
      return undefined;
    }
  }
}

/**
 * Reads a secret without echoing it.
 *
 * The terminal never receives the value, only one asterisk per character, so
 * the key cannot be recovered from a screen recording or a scrollback buffer.
 * Without a terminal there is no safe way to read a secret, so the caller is
 * expected to use an explicit file or standard-input flow instead.
 */
export async function readSecret(label: string, options: PromptOptions): Promise<string | undefined> {
  const reader = options.interactive ? options.keys : undefined;
  if (!reader) return undefined;

  let value = "";
  options.output.write(`${label} `);

  for (;;) {
    const key = await reader.next(options.signal);
    if (key.name === "char" && key.char !== undefined) {
      value += key.char;
      options.output.write("*");
      continue;
    }
    if (key.name === "backspace") {
      if (value.length === 0) continue;
      value = value.slice(0, -1);
      options.output.write("\b \b");
      continue;
    }
    if (key.name === "enter") {
      options.output.write("\n");
      return value.trim();
    }
    if (key.name === "ctrl+c" || key.name === "escape") {
      options.output.write(`\n${options.styler.muted("Cancelled.")}\n`);
      return undefined;
    }
  }
}

/** Ask the user to approve one exact tool call. No approval is remembered. */
export const COMPUTER_CONSENT_PROMPT = [
  "BUDDY peut contrôler cet ordinateur (session X11 locale) pour vous aider.",
  "",
  "Si vous acceptez : BUDDY pourra voir l’écran (captures), déplacer la souris, cliquer, faire défiler, saisir du texte et utiliser le clavier dans la fenêtre active. Les captures d’écran peuvent être envoyées au modèle IA configuré pour analyse. Le mode par défaut est libre : il exécute les actions de l’ordinateur sans confirmation action par action ; le mode demande sollicite une validation avant les actions sensibles ou destructrices. Les actions sont journalisées localement (sans stocker le texte saisi ni les touches en clair).",
  "",
  "Vous pourrez arrêter immédiatement avec /stop ou Ctrl+K (et le bouton Stop), et révoquer ce consentement à tout moment avec /computer revoke. Refus = aucun contrôle de l’ordinateur.",
  "",
  "Autoriser le contrôle de l’ordinateur maintenant ? [y/N] (réponse enregistrée, ne sera pas redemandée)",
].join("\n");

export async function promptComputerConsent(options: PromptOptions): Promise<boolean> {
  if (!options.interactive || !options.keys) return false;
  options.output.write("\n" + options.styler.forest("Contrôle ordinateur (X11)") + "\n");
  options.output.write(options.styler.muted(COMPUTER_CONSENT_PROMPT) + "\n");
  const answer = await promptText("Votre choix [y/N]:", options);
  return answer?.toLowerCase() === "y";
}

export async function promptToolApproval(
  toolName: string,
  arguments_: Record<string, unknown>,
  options: PromptOptions,
): Promise<boolean> {
  if (!options.interactive || !options.keys) {
    options.output.write(options.styler.muted("Tool denied: interactive approval is required.\n"));
    return false;
  }

  const rawText = arguments_.text;
  const redactedLength = typeof rawText === "string"
    ? /^\[redacted (\d+) characters\]$/.exec(rawText)?.[1] ?? String(rawText.length)
    : "unknown";
  const rawContent = arguments_.content;
  const hiddenContent = toolName === "fs_write" && typeof rawContent === "string";
  const approvalArguments = toolName === "computer_type_text"
    ? { ...arguments_, text: "[hidden: " + redactedLength + " characters]" }
    : hiddenContent
      ? { ...arguments_, content: "[hidden: " + rawContent.length + " characters]" }
      : arguments_;
  const hiddenComputerText = toolName === "computer_type_text";
  const details = describeToolArguments(approvalArguments);
  const preview = details.length > 0 ? details : ["(no additional arguments)"];
  const rendered = preview.join("\n");
  if (rendered.length > 4096) {
    options.output.write(options.styler.danger("Tool denied: arguments are too large to review safely.\n"));
    return false;
  }

  const disclosure = toolName === "computer_capture_screen"
    ? "This captures your desktop and sends the image to the configured model provider.\n"
    : toolName.startsWith("computer_")
      ? "This performs a real action on your desktop. Approve only if the target and effect are correct.\n"
      : toolName === "shell_run"
        ? "This executes an arbitrary shell command on this machine and may modify files, run code or reach the network.\n"
        : toolName === "web_fetch"
          ? "This fetches an external URL and sends its content to the configured model provider as untrusted data.\n"
          : toolName === "fs_delete"
            ? "This permanently deletes the path inside the allowed project directory.\n"
            : toolName === "fs_write"
              ? "This creates or overwrites a file inside the allowed project directory.\n"
              : "";
  const hiddenValues = details.some((line) => line.endsWith(": [hidden]"));
  options.output.write(
    options.styler.danger("Permission required") + " · " + describeToolAction(toolName, approvalArguments) + "\n"
    + options.styler.muted(disclosure + (hiddenComputerText ? "Typed text is hidden; only its length is shown.\n" : "") + (hiddenContent ? "File content is hidden; only its length is shown.\n" : "") + "This approval applies to this exact call only. Review the arguments below.\n")
    + preview.map((line) => "  " + line).join("\n") + "\n"
    + (hiddenValues ? options.styler.muted("Credential-like values are hidden from this preview.\n") : ""),
  );
  const answer = await promptText("Allow this once? [y/N]", options);
  return answer?.toLowerCase() === "y";
}
