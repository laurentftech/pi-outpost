/**
 * pi's terminal prefixes: `!command` runs `command` in the shell and records it where the model
 * reads it on its next turn; `!!command` runs it and keeps its output out of the model's context.
 */

/** The text, leading whitespace aside, begins with `!`: the composer shows shell mode, as pi's editor does. */
export function isShellMode(text: string): boolean {
  return text.trimStart().startsWith("!");
}

/** The text with `!!`: what it runs is never sent to the model. */
export function isExcludedShellMode(text: string): boolean {
  return text.trimStart().startsWith("!!");
}

/**
 * The command the text asks to run, or undefined when it is a message: no `!`, or a `!` with
 * nothing after it — which pi sends as an ordinary message too.
 */
export function parseShellCommand(text: string): { command: string; excludeFromContext: boolean } | undefined {
  const trimmed = text.trim();
  if (!trimmed.startsWith("!")) return undefined;
  const excludeFromContext = trimmed.startsWith("!!");
  const command = trimmed.slice(excludeFromContext ? 2 : 1).trim();
  return command ? { command, excludeFromContext } : undefined;
}
