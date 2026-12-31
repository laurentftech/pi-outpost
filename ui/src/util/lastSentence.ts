/** Long enough to say something, short enough to be read as it passes. */
const LONGEST = 200;

/**
 * The last finished sentence of a text being written, without its Markdown marks: what a reasoning
 * is about right now, in the model's own words. The sentence still being written is left out — it
 * would change with every token — unless it is the only one, or `writing` is over. Code is passed over.
 */
export function lastSentence(markdown: string, writing: boolean): string {
  const prose = markdown.replace(/(^|\n)[ \t]*(```|~~~)[\s\S]*?(\n[ \t]*\2[^\n]*|$)/g, "\n");
  const said = (text: string) =>
    text
      .split(/\n+|(?<=[.!?…])\s+/)
      .map((piece) => piece.replace(/^[\s>#*+-]+|^\s*\d+[.)]\s+/g, "").replace(/\*\*|__|`/g, "").trim())
      .filter((piece) => /[\p{L}\p{N}]/u.test(piece));
  const ended = !writing ? prose : /^[\s\S]*(?:\n|[.!?…](?=\s|$))/.exec(prose)?.[0] ?? "";
  const sentence = said(ended).at(-1) ?? said(prose).at(-1) ?? "";
  return sentence.length > LONGEST ? `${sentence.slice(0, LONGEST).trimEnd()}…` : sentence;
}
