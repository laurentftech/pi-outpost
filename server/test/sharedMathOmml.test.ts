/**
 * LaTeX as Word equations, as the server's Word writer makes them (`@pi-outpost/shared/docx`):
 * the shapes KaTeX gives an operator's limits, a bracketed group, space, and what is refused.
 */
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { latexToOmml, UnsupportedMathError } from "../../shared/src/docx/mathmlToOmml.ts";

/** The components' class names, as a shape to compare. */
const shape = (latex: string, display = false) => latexToOmml(latex, display).map((component) => component.constructor.name);

describe("an operator and its limits", () => {
  test("a sum or an integral takes what follows, whichever scripts KaTeX writes its limits as", () => {
    for (const [latex, display] of [
      ["\\sum_{i=1}^{n} i", false],
      ["\\sum_{i=1}^{n} i", true],
      ["\\sum\\limits_{i} i", false],
      ["\\sum^{n} i", false],
      ["\\int_0 x", false],
      ["\\int^1 x", false],
    ] as const) {
      const components = shape(latex, display);
      assert.equal(components.length, 1, `${latex}: one operator owning the rest`);
      assert.match(components[0], /^Math(Sum|Integral)$/, latex);
    }
  });

  test("a scripted symbol that is no operator is an ordinary script", () => {
    assert.deepEqual(shape("x_i^2"), ["MathSubSuperScript"]);
    assert.deepEqual(shape("\\overset{a}{b}"), shape("\\overset{a}{b}"));
  });
});

describe("brackets, space, and what is refused", () => {
  test("a \\left( … \\right) group is one bracketed component", () => {
    // KaTeX's annotation beside the row once hid the group: the brackets came out as two plain runs.
    assert.deepEqual(shape("\\left( \\frac{a}{b} \\right)"), ["MathRoundBrackets"]);
    assert.deepEqual(shape("\\left( \\frac{a}{b} \\right)", true), ["MathRoundBrackets"]);
    assert.deepEqual(shape("(a) + b"), ["MathRun", "MathRun", "MathRun", "MathRun", "MathRun"], "brackets that do not enclose the whole are runs");
  });

  test("space and a phantom are spacing and nothing", () => {
    assert.ok(shape("a \\quad b").length >= 3);
    assert.deepEqual(shape("a\\phantom{b}"), shape("a"));
  });

  test("a formula KaTeX cannot read, or one that draws nothing, is refused for the caller to fall back", () => {
    // KaTeX renders a formula it cannot parse as an error span, with no <math> to read.
    assert.throws(() => latexToOmml("\\frac{a}", false), (error: unknown) => error instanceof UnsupportedMathError && /element <math>/.test(error.message));
    for (const nothing of ["", " ", "\\phantom{x}"]) {
      assert.throws(() => latexToOmml(nothing, false), (error: unknown) => error instanceof UnsupportedMathError && /element <empty>/.test(error.message), JSON.stringify(nothing));
    }
  });
});
