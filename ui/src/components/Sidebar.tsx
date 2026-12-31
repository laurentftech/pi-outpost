import { useEffect, useState } from "react";
import type { ContentSearchHit, GitFileState } from "@pi-outpost/shared";
import type { ContentSearch, DirState, FileOperationState, OpenFile } from "../useAgent";
import { ContentSearchPanel } from "./ContentSearchPanel";
import { FILES_SIDEBAR_WIDTH } from "../util/panelWidth";
import { FileTree } from "./FileTree";
import { PanelResizeHandle, useResizablePanelWidth } from "./PanelResizeHandle";

interface SidebarProps {
  /** The phone layout: the whole page between the header and the bottom bar. */
  phone?: boolean;
  hidden?: boolean;
  tree: Record<string, DirState>;
  openFile: OpenFile | null;
  /** Writable zone in the tree; see SessionSnapshot.writableRoot. */
  writableRoot?: string | null;
  /** The tree's absolute root on the server; see SessionSnapshot.browserRoot. */
  browserRoot?: string;
  /** Git status per path, for tree badges. */
  gitFiles?: Record<string, GitFileState>;
  /** Directories reported as holding at least this many untracked files. */
  gitAtLeast?: Record<string, number>;
  /** Paths already referenced by the composer, so the tree can show the toggle as active. */
  attachedPaths?: string[];
  onExpand: (path: string) => void;
  onSelectDirectory?: (path: string) => void;
  /** Re-list every directory the tree is holding. */
  onRefresh?: () => void;
  onSelectFile: (path: string) => void;
  onSelectDiff?: (path: string) => void;
  onToggleAttachPath?: (path: string) => void;
  /** Create an empty file at this path (and open it). */
  onCreateFile?: (path: string) => void;
  onCreateDirectory?: (path: string) => void;
  onOpenNative?: (path: string) => void;
  onShowVersions?: (path: string) => void;
  onRevealNative?: (path: string) => void;
  onRenameFile?: (path: string, name: string) => void;
  onDeleteFile?: (path: string) => void;
  onMoveFile?: (path: string, destinationDirectory: string) => void;
  onCopyFile?: (path: string, destinationDirectory: string) => void;
  /** Delete, or move into one directory, several entries in one request. */
  onDeleteFiles?: (paths: string[]) => void;
  onMoveFiles?: (paths: string[], destinationDirectory: string) => void;
  /** Put deleted entries back, by the tokens their deletion answered. */
  onRestoreDeleted?: (tokens: string[]) => void;
  /** Save entries on this machine: a file as itself, anything else as one archive. */
  onDownload?: (paths: string[], singleFile: boolean) => Promise<{ skipped: number }>;
  onUploadFile?: (name: string, file: Blob, destinationDirectory: string) => Promise<string>;
  onExternalDragEnter?: () => void;
  fileOperation?: FileOperationState | null;
  /** The server's refusal of the last creation request. */
  createError?: { path: string; message: string } | null;
  /** Path the last creation produced. */
  created?: string | null;
  /** The last content search and its answer; see useAgent's ContentSearch. */
  contentSearch?: ContentSearch | null;
  /** Search file contents; offered only when given. */
  onSearchContent?: (query: string) => void;
  /** Open a content-search hit's file at its line or page. */
  onOpenSearchHit?: (hit: ContentSearchHit, query: string) => void;
}

/** Collapsible file-browser sidebar: lazy tree; selecting a file opens the FileViewer overlay. */
export function Sidebar({
  phone = false,
  hidden,
  tree,
  openFile,
  writableRoot,
  browserRoot,
  gitFiles,
  gitAtLeast,
  attachedPaths,
  onExpand,
  onSelectDirectory,
  onRefresh,
  onSelectFile,
  onSelectDiff,
  onToggleAttachPath,
  onCreateFile,
  onCreateDirectory,
  onOpenNative,
  onShowVersions,
  onRevealNative,
  onRenameFile,
  onDeleteFile,
  onMoveFile,
  onCopyFile,
  onDeleteFiles,
  onMoveFiles,
  onRestoreDeleted,
  onDownload,
  onUploadFile,
  onExternalDragEnter,
  fileOperation,
  createError,
  created,
  contentSearch = null,
  onSearchContent,
  onOpenSearchHit,
}: SidebarProps) {
  const resize = useResizablePanelWidth(FILES_SIDEBAR_WIDTH);
  const [searching, setSearching] = useState(false);
  const [searchQuery, setSearchQuery] = useState(contentSearch?.query ?? "");
  const handlesExternalFiles = (transfer: DataTransfer) => onUploadFile !== undefined && Array.from(transfer.types).includes("Files");

  // First open arms the browser root. Keeping it listed afterwards — across
  // reconnects and session snapshots, which clear the tree — is useAgent's job
  // (see its "keep the file-browser root listed" effect); this only has to fire
  // the initial request.
  useEffect(() => {
    if (tree[""] === undefined) onExpand("");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <aside
      aria-label="Files"
      onDragEnterCapture={(event) => {
        if (handlesExternalFiles(event.dataTransfer)) onExternalDragEnter?.();
      }}
      onDragEnter={(event) => {
        if (handlesExternalFiles(event.dataTransfer)) event.stopPropagation();
      }}
      onDragLeave={(event) => {
        if (handlesExternalFiles(event.dataTransfer)) event.stopPropagation();
      }}
      onDragOver={(event) => {
        if (!handlesExternalFiles(event.dataTransfer)) return;
        event.preventDefault();
        event.stopPropagation();
        event.dataTransfer.dropEffect = "none";
      }}
      onDropCapture={(event) => {
        if (handlesExternalFiles(event.dataTransfer)) onExternalDragEnter?.();
      }}
      onDrop={(event) => {
        if (!handlesExternalFiles(event.dataTransfer)) return;
        event.preventDefault();
        event.stopPropagation();
      }}
      style={{ ...(phone ? {} : { width: resize.width, maxWidth: "85vw" }), display: hidden ? "none" : undefined }}
      // A widget narrower than md has it as a drawer over the content: in the flow it would
      // squeeze the file and the conversation into the width that is left.
      className={`flex flex-col bg-white dark:bg-zinc-950 ${
        phone ? "absolute inset-0 z-[5]" : "relative shrink-0 border-r border-zinc-200 max-md:absolute max-md:inset-y-0 max-md:left-0 max-md:z-30 max-md:shadow-xl dark:border-zinc-800"
      }`}
    >
      <div className={`flex items-center border-b border-zinc-200 dark:border-zinc-800 ${phone ? "min-h-[52px] pl-4 pr-1 text-base font-semibold" : "px-3 py-2 text-xs font-semibold uppercase text-zinc-500 dark:text-zinc-400"}`}>
        {phone ? <h2>Files</h2> : "Files"}
        {onSearchContent && (
          <button
            type="button"
            onClick={() => setSearching((open) => !open)}
            aria-pressed={searching}
            title="Search in files"
            aria-label="Search in files"
            className={`${phone ? "flex items-center justify-center [&_svg]:h-5 [&_svg]:w-5 " : ""}ml-auto rounded p-0.5 normal-case hover:bg-zinc-100 hover:text-zinc-600 dark:hover:bg-zinc-800 dark:hover:text-zinc-400 ${
              searching ? "text-zinc-700 dark:text-zinc-300" : ""
            }`}
          >
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" aria-hidden className="h-3.5 w-3.5">
              <circle cx="11" cy="11" r="7" />
              <path d="m20 20-3.5-3.5" />
            </svg>
          </button>
        )}
      </div>
      {searching && onSearchContent && (
        <div className="flex-1 overflow-auto p-2">
          <ContentSearchPanel
            query={searchQuery}
            onQueryChange={setSearchQuery}
            search={contentSearch}
            onSearch={onSearchContent}
            onOpenHit={(hit, query) => onOpenSearchHit?.(hit, query)}
            onClose={() => setSearching(false)}
          />
        </div>
      )}
      <div className="flex-1 overflow-auto p-2" style={searching && onSearchContent ? { display: "none" } : undefined}>
        <FileTree
          tree={tree}
          openFilePath={openFile?.path}
          writableRoot={writableRoot}
          browserRoot={browserRoot}
          gitFiles={gitFiles}
          gitAtLeast={gitAtLeast}
          attachedPaths={attachedPaths}
          onExpand={onExpand}
          onSelectDirectory={onSelectDirectory}
          onRefresh={onRefresh}
          onSelectFile={onSelectFile}
          onSelectDiff={onSelectDiff}
          onToggleAttachPath={onToggleAttachPath}
          onCreateFile={onCreateFile}
          onCreateDirectory={onCreateDirectory}
          onOpenNative={onOpenNative}
          onShowVersions={onShowVersions}
          onRevealNative={onRevealNative}
          onRenameFile={onRenameFile}
          onDeleteFile={onDeleteFile}
          onMoveFile={onMoveFile}
          onCopyFile={onCopyFile}
          onDeleteFiles={onDeleteFiles}
          onMoveFiles={onMoveFiles}
          onRestoreDeleted={onRestoreDeleted}
          onDownload={onDownload}
          onUploadFile={onUploadFile}
          fileOperation={fileOperation}
          createError={createError}
          created={created}
        />
      </div>
      {!phone && (
        <PanelResizeHandle
          label="Resize Files sidebar"
          width={resize.width}
          config={FILES_SIDEBAR_WIDTH}
          separatorProps={resize.separatorProps}
        />
      )}
    </aside>
  );
}
