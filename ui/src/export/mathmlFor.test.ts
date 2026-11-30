import { describe, expect, it, vi } from "vitest";

// KaTeX with throwOnError off always writes a <math>: only a KaTeX that writes none reaches the refusal.
vi.mock("katex", () => ({ default: { renderToString: () => "<span>no math here</span>" } }));

import { mathmlFor, UnsupportedMathError } from "./mathmlToOmml";

describe("mathmlFor", () => {
  it("refuses KaTeX output that holds no <math> element", () => {
    expect(() => mathmlFor("x", false)).toThrow(UnsupportedMathError);
  });
});
