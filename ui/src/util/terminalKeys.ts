/** The keys an on-screen keyboard lacks, as the bytes a keyboard's would send. */
export type PhoneKey = "escape" | "tab" | "up" | "down" | "left" | "right";

const ARROWS: Partial<Record<PhoneKey, string>> = { up: "A", down: "B", right: "C", left: "D" };

export function keySequence(key: PhoneKey, { control = false, applicationCursor = false } = {}): string {
  const arrow = ARROWS[key];
  if (arrow) return control ? `\x1b[1;5${arrow}` : `\x1b${applicationCursor ? "O" : "["}${arrow}`;
  return key === "escape" ? "\x1b" : "\t";
}

/** Control held with a character: `c` gives Ctrl+C. What has no control form is sent as it is. */
export function controlCharacter(character: string): string {
  if (character === " ") return "\0";
  if (character === "?") return "\x7f";
  const code = character.toUpperCase().charCodeAt(0);
  return code >= 0x40 && code <= 0x5f ? String.fromCharCode(code & 0x1f) : character;
}
