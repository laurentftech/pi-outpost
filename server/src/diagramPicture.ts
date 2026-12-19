import path from "node:path";

/** The Markdown that draws a diagram file in a reply, whose paths start at the workspace root; nothing for a file outside it. */
export function diagramPicture(cwd: string, target: string): string | undefined {
  const relative = path.relative(cwd, path.resolve(cwd, target));
  if (relative === "" || relative.split(path.sep)[0] === ".." || path.isAbsolute(relative)) return undefined;
  const encoded = relative.split(path.sep).map((part) => encodeURIComponent(part).replace(/[()]/g, (c) => (c === "(" ? "%28" : "%29")));
  const name = path.basename(relative, path.extname(relative)).replace(/[[\]\\]/g, " ").trim() || "diagram";
  return `![${name}](./${encoded.join("/")})`;
}
