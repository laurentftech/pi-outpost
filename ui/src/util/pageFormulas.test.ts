import { describe, expect, it } from "vitest";
import { withFormulas } from "./pageFormulas";

const read = (html: string): HTMLElement => {
  const page = document.createElement("div");
  page.innerHTML = withFormulas(html);
  return page;
};
const formulas = (html: string) => [...read(html).querySelectorAll("math annotation")].map((latex) => latex.textContent);

describe("the formulas of an interactive page", () => {
  // openlore: scenario=AFormulaInTheTextIsDrawn spec=interactive-pages
  it("draws the formulas of the text, and leaves scripts and code as written", () => {
    const script = "const a = 1; out.textContent = `$${a}$ and $x$`; if (a < 2 && a > 0) draw();";
    const html = `<style>p::after { content: "$x$"; }</style><p>Law: $m \\ddot{x} + k x = 0$, if $a &lt; b$.</p><div>$$\\zeta = \\frac{c}{2\\sqrt{mk}}$$</div><code>$y$</code><svg><text>$z$</text></svg><script>${script}</script>`;
    expect(formulas(html)).toEqual(["m \\ddot{x} + k x = 0", "a < b", "\\zeta = \\frac{c}{2\\sqrt{mk}}"]);
    const page = read(html);
    expect(page.querySelector("div > page-text > math")!.getAttribute("display")).toBe("block");
    expect(page.querySelector("script")!.textContent).toBe(script);
    expect(page.querySelector("style")!.textContent).toBe('p::after { content: "$x$"; }');
    expect(page.querySelector("code")!.textContent).toBe("$y$");
    expect(page.querySelector("svg text")!.textContent).toBe("$z$");
  });

  // openlore: scenario=AnAmountIsNotAFormula spec=interactive-pages
  it("leaves amounts of money alone", () => {
    for (const text of ["from $5 to $10", "entre 5$ et 10$", "5 $ ou 10 $", "US$5 or CA$7", "$5-$10", "5$/kg et 10$/kg", "only $5", "\\$5 and \\$7", "$$", "$ $"]) {
      const html = `<p>${text}</p>`;
      expect(withFormulas(html), text).toBe(html);
    }
    expect(formulas("<p>It costs $5, or $x$ each</p>")).toEqual(["x"]);
  });

  it("leaves what KaTeX cannot read as the agent wrote it", () => {
    expect(withFormulas("<p>$\\frac{1$ and $\\nosuch{x}$</p>")).toBe("<p>$\\frac{1$ and $\\nosuch{x}$</p>");
  });

  it("keeps the text around a formula as text", () => {
    const page = read("<p>&lt;b&gt;not bold&lt;/b&gt; &amp; $x$ &lt;i&gt;</p>");
    expect(page.querySelector("b, i")).toBeNull();
    expect(page.querySelector("page-text")!.firstChild!.textContent).toBe("<b>not bold</b> & ");
  });

  it("gives back a page without formula untouched, whatever its markup", () => {
    const html = "<P CLASS=x>unclosed <b>bold<script>f(`${a}`)</script>";
    expect(withFormulas(html)).toBe(html);
  });

  it("reads a hostile page in a moment", () => {
    const started = performance.now();
    for (const piece of ["$", "$a", "$a ", "\\$", "$$a"]) withFormulas(`<p>${piece.repeat(20_000)}</p>`);
    expect(formulas(`<p>${"$a$ ".repeat(20_000)}</p>`)).toHaveLength(500);
    expect(performance.now() - started).toBeLessThan(10_000);
  });
});
