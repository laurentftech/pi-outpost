import { describe, expect, it } from "vitest";
import { controlCharacter, keySequence } from "./terminalKeys";

describe("the keys a phone keyboard lacks", () => {
  it("sends what a keyboard would, arrows following the program's cursor mode", () => {
    expect([keySequence("escape"), keySequence("tab"), keySequence("up"), keySequence("left")]).toEqual(["\x1b", "\t", "\x1b[A", "\x1b[D"]);
    expect(keySequence("up", { applicationCursor: true })).toBe("\x1bOA");
    expect(keySequence("right", { control: true, applicationCursor: true })).toBe("\x1b[1;5C");
  });

  it("turns a character into its control form, whatever its case", () => {
    expect([..."cC[ ?"].map(controlCharacter)).toEqual(["\x03", "\x03", "\x1b", "\0", "\x7f"]);
  });

  it("leaves alone what has none", () => {
    expect([..."1é"].map(controlCharacter)).toEqual(["1", "é"]);
  });
});
