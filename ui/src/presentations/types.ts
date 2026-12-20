import type { ComponentType } from "react";
import type { ChatItem } from "@pi-outpost/shared";

export type ToolItem = Extract<ChatItem, { kind: "tool" }>;

/**
 * What a path is counted from. Absent, it is the workspace root. `"repository"` is a path
 * read in git's own output, which names files from the repository's toplevel: the
 * application, which knows where the workspace sits in that repository, translates it.
 */
export type PathOrigin = "repository";

/**
 * The closed set of things a presentation may ask the application to do.
 * A presentation names an action; it never constructs a wire message, never
 * invokes a tool, and never submits a prompt — that escalation path is closed
 * by construction rather than by an approval prompt (see design.md, decision 4).
 */
export type ToolAction =
  /**
   * `sha256` is present when the path came from an artifact link. It turns the open
   * into a verification: the bytes are hashed where they are read and refused if
   * they are not the ones the document was approved against. `element` is the id of the
   * part to show in it, for a file that has such parts.
   */
  | { kind: "openFile"; path: string; sha256?: string; element?: string; from?: PathOrigin }
  | { kind: "openFileHistory"; path: string; from?: PathOrigin }
  | { kind: "openWorktreeDiff"; path: string }
  | { kind: "searchWorkspace"; query: string };

export type ToolActionKind = ToolAction["kind"];

/** Runs a named action. Unknown names are dropped, not sent. */
export type ActionDispatch = (action: ToolAction) => void;

export interface PresentationProps {
  item: ToolItem;
  dispatch: ActionDispatch;
}

/**
 * One entry of the ordered registry. `Collapsed` is the preview shown while the
 * card is folded; `Expanded` is the body shown when it is open. A presentation
 * that reshapes its result sets `showsRawReveal` so the original output stays
 * reachable from the expanded body.
 */
export interface Presentation {
  id: string;
  match: (item: ToolItem) => boolean;
  /**
   * True when `match` reads only `toolName`/`args` — both known at tool_start,
   * so the choice cannot change when output arrives.
   */
  stable: boolean;
  /**
   * True when an installed extension supplied this rendering. Such an entry may
   * replace an already-chosen presentation once output lands: the extension owns
   * the tool's presentation more authoritatively than our built-in guess.
   */
  extensionOwned?: boolean;
  /** Card opens expanded (the body is the point of the card, as for a diff). */
  startsExpanded?: boolean;
  /** Folding hides the body instead of removing it: it holds what the reader is doing. */
  keptWhenFolded?: boolean;
  /** Keep the call's potentially multiline input inside the expanded body. */
  compactHeader?: boolean;
  /**
   * Drawn from what the call asked for, not from its result. Of a call that failed, the card gives
   * the reason first, and this after it, as what was asked.
   */
  drawsTheRequest?: boolean;
  /** The expanded body reshapes the output, so offer the original alongside it. */
  showsRawReveal?: boolean;
  /**
   * Whether `Collapsed` has anything to show for this call. Defaults to "yes,
   * whenever `Collapsed` exists"; an entry whose preview depends on a field that
   * may be absent answers per item so the card does not grow an empty panel.
   */
  hasCollapsed?: (item: ToolItem) => boolean;
  Collapsed?: ComponentType<PresentationProps>;
  Expanded: ComponentType<PresentationProps>;
}
