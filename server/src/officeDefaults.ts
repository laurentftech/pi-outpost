/**
 * The Office tools' defaults, standalone: the size ceilings and render choices the Word and
 * PowerPoint tools are built with.
 *
 * Kept apart from config.ts (which reads them into the server's configuration) so the standalone
 * MCP servers get them without config.ts's whole configuration loader. config.ts re-exports
 * everything defined here, so pi-outpost's own imports do not change.
 */

/**
 * Default Word ceiling — 512 MiB. Pictures make a document large without making its text so:
 * `docx_extract` reads the parts it needs in place, so a document's size costs it little. The
 * tools that rewrite or render a document still load all of it.
 */
export const DEFAULT_DOCX_MAX_BYTES = 536_870_912;

/** Default presentation ceiling — 512 MiB, for the same reason as Word's (`DEFAULT_DOCX_MAX_BYTES`). */
export const DEFAULT_PPTX_MAX_BYTES = 536_870_912;

/** The office applications the render tools can draw with, and `auto`. */
export const OFFICE_RENDERERS = ["auto", "word", "powerpoint", "libreoffice", "onlyoffice"] as const;
export type RendererChoice = (typeof OFFICE_RENDERERS)[number];

/** How long one rendering may take before it is abandoned, in ms. Default: 120 000. */
export const DEFAULT_RENDER_TIMEOUT_MS = 120_000;
