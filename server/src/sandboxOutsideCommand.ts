/**
 * Which commands a rule on a prefix may cover, for `run_outside_sandbox` (`run-outside-the-sandbox`).
 *
 * A rule allowing `git push` lets a command run outside the sandbox, with the user's own rights,
 * without asking. So it must cover only what it says: one command, its words in order. A shell's
 * operators would let anything follow the prefix (`git push; rm -rf ~`, `git push $(curl …)`), and
 * bash and PowerShell read them differently, so any character either gives meaning to is refused
 * outright, rather than parsed: the command is then asked about every time, which is the safe side.
 * As Codex does ("Commands that use more advanced shell features … will not be evaluated against
 * rules"), and more strictly, since PowerShell's `$` and `@(` are not bash's.
 */

/** Anything either shell reads as more than a word: operators, substitution, redirection, grouping, escapes. */
const SHELL_SYNTAX = /[;|&<>$`(){}\r\n\\^%!*?[\]~#'"@]/;

/** Interpreters: a rule on `python x` would let any script named x run, `node -e` any code. */
const INTERPRETERS = new Set([
  "bash", "sh", "zsh", "fish", "dash", "ksh", "cmd", "cmd.exe", "powershell", "powershell.exe", "pwsh", "pwsh.exe",
  "python", "python3", "py", "node", "deno", "bun", "npx", "perl", "ruby", "php", "lua", "env", "sudo", "doas",
  "wsl", "wsl.exe", "start", "invoke-expression", "iex", "start-process",
]);

/** The words of a command a rule may cover, or undefined when it holds any shell syntax. */
export function simpleCommandWords(command: string): string[] | undefined {
  const trimmed = command.trim();
  if (trimmed === "" || SHELL_SYNTAX.test(trimmed)) return undefined;
  return trimmed.split(/[ \t]+/);
}

/**
 * The prefix as a rule would keep it — its words joined by one space — when it may take one: at least
 * two words, no interpreter first, no shell syntax, and the leading words of `command` (itself simple).
 * Undefined otherwise, and no "always" is offered.
 */
export function rulePrefix(command: string, prefix: string | undefined): string | undefined {
  if (prefix === undefined) return undefined;
  const words = simpleCommandWords(command);
  const asked = simpleCommandWords(prefix);
  if (!words || !asked || asked.length < 2) return undefined;
  if (INTERPRETERS.has(asked[0].toLowerCase())) return undefined;
  if (!startsWith(words, asked)) return undefined;
  return asked.join(" ");
}

/** Whether a rule's prefix covers a command: the command is simple, and its first words are the prefix's. */
export function prefixCovers(prefix: string, command: string): boolean {
  const words = simpleCommandWords(command);
  const rule = simpleCommandWords(prefix);
  return words !== undefined && rule !== undefined && startsWith(words, rule);
}

/** Words compared exactly, but the program's name without case: `Git` is `git` on Windows and macOS. */
function startsWith(words: readonly string[], prefix: readonly string[]): boolean {
  if (prefix.length > words.length) return false;
  return prefix.every((word, index) => (index === 0 ? word.toLowerCase() === words[0].toLowerCase() : word === words[index]));
}
