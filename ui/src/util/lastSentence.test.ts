import { describe, expect, it } from "vitest";
import { lastSentence } from "./lastSentence";

describe("lastSentence", () => {
  it.each([
    ["one sentence unfinished", "one sentence unfinished"],
    ["First, the grid. Then the wi", "First, the grid."],
    ["First, the grid. Then the width.", "Then the width."],
    ["Look at v1.2 of game.js", "Look at v1.2 of game.js"],
    ["**Checking the board**\n\n", "Checking the board"],
    ["Plan:\n- read `a.md`\n2. edit it\n", "edit it"],
    ["The board wraps.\n```js\nconst a = 1. ;\n```\n", "The board wraps."],
    ["The board wraps.\n```js\nconst unfinished = 1;\nmore. ", "The board wraps."],
    ["", ""],
    ["```\nonly code\n```", ""],
    ["Je vérifie. Ça marche ?\nOui…", "Oui…"],
  ])("%j says %j", (text, expected) => {
    expect(lastSentence(text, true)).toBe(expected);
  });

  it("ends on the last words once the writing is over, full stop or not", () => {
    expect(lastSentence("First, the grid. Then the width", false)).toBe("Then the width");
    expect(lastSentence("First, the grid.\n```js\nconst a = 1;\n```", false)).toBe("First, the grid.");
  });

  it("cuts a sentence nobody could read in passing", () => {
    expect(lastSentence(`${"long ".repeat(200)}.`, true).length).toBeLessThanOrEqual(201);
  });

  it("stays quick on a long reasoning", () => {
    const from = performance.now();
    for (let i = 0; i < 20; i++) lastSentence("A sentence about the grid. And `code`.\n".repeat(3_000), true);
    expect(performance.now() - from).toBeLessThan(5_000);
  });
});
