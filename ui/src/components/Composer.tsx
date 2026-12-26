import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { ArgumentCompletion, CommandInfo, FileSearchEntry, VoiceStatus, WireImage } from "@pi-outpost/shared";
import { composePrompt, mentionedPaths, type Attachment } from "../attachments";
import { insertDictation } from "../dictation";
import { DictationButton, DictationNotice, type DictationProps, useDictation } from "./Dictation";
import { isExcludedShellMode, isShellMode, parseShellCommand } from "../shellCommand";
import type { ArgumentCompletions, FileSearch } from "../useAgent";
import { eventHitsNode } from "../util/clickOutside";

/** A guard on DOM size, not a limit on what a reader may find. The list scrolls. */
const MAX_COMMAND_SUGGESTIONS = 100;

/**
 * Locale-aware ordering for the command list. `sort()`'s default compares UTF-16
 * code units, which puts every capital before every lowercase and files accented
 * names after "z" — an installed `/Étape` would sit below the last skill.
 */
const collator = new Intl.Collator(undefined, { sensitivity: "base", numeric: true });

interface ComposerProps {
  /** The phone layout: a round field with its buttons inside, and 16 px text. */
  phone?: boolean;
  /** Enter sends; false where it starts a line, as an on-screen keyboard's does. */
  enterSends?: boolean;
  isStreaming: boolean;
  connected: boolean;
  commands: CommandInfo[];
  fileSearch: FileSearch | null;
  /** The last answer to `onCompleteArguments`, with what it answers. */
  argumentCompletions?: ArgumentCompletions | null;
  /** Ask a command that completes its arguments for the completions of the text typed after it. */
  onCompleteArguments?: (name: string, argumentPrefix: string) => void;
  onClearArgumentCompletions?: () => void;
  /** Extension set_editor_text() request (see extensions.md#custom-ui) — bump nonce to reapply the same text. */
  prefill: { text: string; nonce: number } | null;
  attachments: Attachment[];
  /**
   * Files still being copied into the workspace. Their references do not exist
   * yet, so submission waits: a prompt sent now would silently talk about a file
   * the agent cannot see.
   */
  pendingUploads?: { id: string; name: string }[];
  onAttach: (files: Iterable<File>) => void;
  /** Draft to restore for this project, when returning to it. */
  initialDraft?: string;
  /** Reports every draft change so the host can keep one per project. */
  onDraftChange?: (text: string) => void;
  /** Paths the draft names with `@`; the file tree marks them as referenced. */
  onMentionPaths: (paths: string[]) => void;
  onRemoveAttachment: (index: number) => void;
  onSend: (text: string, images?: WireImage[]) => void;
  /** Run a command typed as `!command` (`!!command`), as pi's terminal does. Attachments stay. */
  onRunShell?: (command: string, excludeFromContext: boolean) => void;
  /**
   * Whether the session can run such a command. `false`: no shell mode, and a command typed with `!`
   * is held with a word on why rather than run or sent. Absent: as `onRunShell` says.
   */
  shellAvailable?: boolean;
  onAbort: () => void;
  /** Dictation, as the server offers it; absent, no microphone is shown. */
  voice?: VoiceStatus;
  onTranscribe?: DictationProps["onTranscribe"];
  onSearchFiles: (query: string) => void;
  onClearFileSearch: () => void;
}

const SOURCE_BADGE: Record<CommandInfo["source"], string> = {
  extension: "ext",
  prompt: "prompt",
  skill: "skill",
};

function isDirType(type: FileSearchEntry["type"]): boolean {
  return type === "directory" || type === "symlink-directory";
}

/** A `@` mention being typed at the cursor: "@" preceded by start-of-text or whitespace, no space since. */
function findMention(text: string, cursor: number): { start: number; query: string } | null {
  const upToCursor = text.slice(0, cursor);
  const match = /(?:^|\s)@([^\s@]*)$/.exec(upToCursor);
  if (!match) return null;
  return { start: cursor - match[1].length - 1, query: match[1] };
}

const ROUND = "flex h-11 w-11 shrink-0 items-center justify-center rounded-full";

export function Composer({
  phone = false,
  enterSends = true,
  isStreaming,
  connected,
  commands,
  fileSearch,
  argumentCompletions,
  onCompleteArguments,
  onClearArgumentCompletions,
  prefill,
  attachments,
  pendingUploads = [],
  onAttach,
  onMentionPaths,
  onRemoveAttachment,
  onSend,
  onRunShell,
  shellAvailable,
  onAbort,
  voice,
  onTranscribe,
  onSearchFiles,
  onClearFileSearch,
  initialDraft,
  onDraftChange,
}: ComposerProps) {
  const [text, setText] = useState(initialDraft ?? "");
  /**
   * Hand the draft up on every keystroke so it survives a project switch.
   *
   * Kept where the view is dropped: an open file and a scroll position are worth
   * forgetting, typed text is not — losing it destroys work rather than resetting
   * a view. Reported rather than lifted so the composer keeps owning its own
   * editing state.
   */
  useEffect(() => {
    onDraftChange?.(text);
  }, [text, onDraftChange]);
  const [cursor, setCursor] = useState(0);
  const [selected, setSelected] = useState(0);
  const [dismissed, setDismissed] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const pendingCursorRef = useRef<number | null>(null);
  /** Whether the user has been in the field since it was shown: until then its cursor means nothing. */
  const cursorPlacedRef = useRef(false);

  useEffect(() => {
    if (prefill) setText(prefill.text);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [prefill?.nonce]);

  useEffect(() => {
    if (pendingCursorRef.current === null) return;
    // A mouse-picked suggestion unmounts (menu closes), taking focus with it — reclaim it
    // so the caret lands where we set it and typing/Escape keep reaching the textarea.
    textareaRef.current?.focus();
    textareaRef.current?.setSelectionRange(pendingCursorRef.current, pendingCursorRef.current);
    pendingCursorRef.current = null;
  }, [text]);

  // Grow with what is typed, soft-wrapped lines included: counting newlines left a long
  // paragraph on one line. The CSS max-height caps it, and past that it scrolls.
  //
  // The scrollbar is kept out of the measurement. Where it takes room (Windows), letting it
  // appear while the box is collapsed narrows the text, which rewraps, which changes the
  // height, which removes the scrollbar: at the end of a line the box flipped between one
  // and two lines on every frame. So it is measured without one, gets one only once capped,
  // and is refitted only when its outer width changes — not when its own scrollbar comes
  // or goes.
  useLayoutEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    let width = -1;
    const fit = () => {
      width = el.offsetWidth;
      el.style.overflowY = "hidden";
      el.style.height = "auto";
      el.style.height = `${el.scrollHeight}px`;
      if (el.scrollHeight > el.clientHeight) el.style.overflowY = "auto";
    };
    fit();
    // A narrower box wraps the same text onto more lines.
    const observer =
      typeof ResizeObserver === "undefined"
        ? undefined
        : new ResizeObserver(() => {
            if (el.offsetWidth !== width) fit();
          });
    observer?.observe(el, { box: "border-box" });
    return () => observer?.disconnect();
  }, [text]);

  const mentioned = useMemo(() => mentionedPaths(text), [text]);
  useEffect(() => {
    onMentionPaths(mentioned);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mentioned.join("\n")]);

  // Autocomplete only while typing the command name: "/" + no whitespace yet
  const commandPrefix = useMemo(() => {
    const match = /^\/(\S*)$/.exec(text);
    return match ? match[1].toLowerCase() : null;
  }, [text]);

  /**
   * Every command that matches, in alphabetical order.
   *
   * The list scrolls and the selection scrolls into view, so the cap only ever hid
   * things: with fifty commands installed, typing "/" showed the first dozen and a
   * command named later was simply absent — which reads as "that skill did not
   * load" rather than "there are more below". The remaining bound is a guard on how
   * much is put in the DOM at once, not an editorial choice about what is worth
   * seeing.
   *
   * The order used to be whatever order the agent loaded things in, which put the
   * bundled structured-exchange skill last of forty-one and read, again, as absent.
   * A reader looking for a name they already know needs somewhere to look for it.
   */
  const commandSuggestions = useMemo(() => {
    if (commandPrefix === null) return [];
    return commands
      .filter((c) => c.name.toLowerCase().includes(commandPrefix))
      .sort((a, b) => {
        const aPrefix = a.name.toLowerCase().startsWith(commandPrefix);
        const bPrefix = b.name.toLowerCase().startsWith(commandPrefix);
        if (aPrefix !== bPrefix) return aPrefix ? -1 : 1;
        return collator.compare(a.name, b.name);
      })
      .slice(0, MAX_COMMAND_SUGGESTIONS);
  }, [commandPrefix, commands]);

  /**
   * `/name <arguments>` for a command that completes its arguments, as pi's terminal offers them:
   * the arguments are everything after the first space, and a completion's value replaces them.
   */
  const argumentTyping = useMemo(() => {
    const match = /^\/(\S+) ([\s\S]*)$/.exec(text);
    if (!match) return null;
    const command = commands.find((c) => c.name === match[1]);
    return command?.completesArguments ? { name: command.name, argumentPrefix: match[2] } : null;
  }, [text, commands]);

  useEffect(() => {
    if (!argumentTyping) {
      onClearArgumentCompletions?.();
      return;
    }
    const handle = window.setTimeout(() => onCompleteArguments?.(argumentTyping.name, argumentTyping.argumentPrefix), 100);
    return () => clearTimeout(handle);
    // `commands` too: a new list means a new runtime (another project, a reload), whose
    // answer for the same text may differ.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [argumentTyping?.name, argumentTyping?.argumentPrefix, commands]);

  /**
   * The completions of exactly what is typed now; a late answer to earlier text is not shown. One
   * equal to the typed arguments is left out: it is already there, and offering it again would
   * make Enter fill the same text forever instead of sending it.
   */
  const argumentSuggestions = useMemo(() => {
    if (!argumentTyping || !argumentCompletions) return [];
    if (argumentCompletions.name !== argumentTyping.name || argumentCompletions.argumentPrefix !== argumentTyping.argumentPrefix) return [];
    const typed = argumentTyping.argumentPrefix.trimEnd();
    return argumentCompletions.items.filter((item) => item.value.trimEnd() !== typed);
  }, [argumentTyping, argumentCompletions]);

  const mention = commandPrefix === null && !argumentTyping ? findMention(text, cursor) : null;

  // Debounce the search request; drop it once the mention is gone or empty.
  useEffect(() => {
    if (!mention || mention.query.length === 0) {
      onClearFileSearch();
      return;
    }
    const handle = window.setTimeout(() => onSearchFiles(mention.query), 150);
    return () => clearTimeout(handle);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mention?.query]);

  const menu = useMemo(() => {
    if (commandSuggestions.length > 0) return { kind: "command" as const, items: commandSuggestions };
    if (argumentSuggestions.length > 0) return { kind: "argument" as const, items: argumentSuggestions };
    const fileItems = mention && fileSearch?.query === mention.query ? fileSearch.results : [];
    if (fileItems.length > 0) return { kind: "file" as const, items: fileItems };
    return null;
  }, [commandSuggestions, argumentSuggestions, mention, fileSearch]);

  const open = menu !== null && !dismissed;

  // Reset the selection whenever the trigger text changes
  const menuKey =
    commandPrefix !== null
      ? `cmd:${commandPrefix}`
      : argumentTyping
        ? `arg:${argumentTyping.name}:${argumentTyping.argumentPrefix}`
        : mention
          ? `file:${mention.query}`
          : null;
  useEffect(() => {
    setSelected(0);
  }, [menuKey]);

  /**
   * Escape holds until the trigger itself is gone, not until the next keystroke.
   *
   * Re-opening on every keystroke made Escape useless: dismiss the list, type one
   * more character, and it is back — so the only way to write a message beginning
   * with "/" was to delete everything and start over. Dismissal belongs to the run
   * of text that opened the menu, so it survives typing and lifts when the "/" or
   * the "@" is no longer there.
   */
  // Arguments: dismissed for this command until the text leaves it.
  const menuKind = commandPrefix !== null ? "command" : argumentTyping ? `argument:${argumentTyping.name}` : mention ? "file" : null;
  useEffect(() => {
    setDismissed(false);
  }, [menuKind]);

  // Clicking away is the other way to mean "not now", and it must not steal the
  // click that lands on a suggestion — which is inside this wrapper.
  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: MouseEvent | TouchEvent) => {
      if (eventHitsNode(event, rootRef.current)) return;
      setDismissed(true);
    };
    document.addEventListener("mousedown", onPointerDown);
    document.addEventListener("touchstart", onPointerDown);
    return () => {
      document.removeEventListener("mousedown", onPointerDown);
      document.removeEventListener("touchstart", onPointerDown);
    };
  }, [open]);
  useEffect(() => {
    listRef.current
      ?.querySelector('[data-selected="true"]')
      ?.scrollIntoView({ block: "nearest" });
  }, [selected]);

  const uploading = pendingUploads.length > 0;
  // pi's editor turns its border to the shell colour as soon as the text begins with `!`.
  const shellOffered = onRunShell !== undefined && shellAvailable !== false;
  const shellMode = shellOffered && isShellMode(text);
  // A command where the session has no shell: neither run nor sent to the model, which is not
  // what `!rm …` was typed for. A lone `!` is still a message.
  const noShellCommand = onRunShell !== undefined && shellAvailable === false && parseShellCommand(text) !== undefined;
  const excludedShell = shellMode && isExcludedShellMode(text);
  // Enter is the one way in that has no disabled state to explain itself. Without
  // this the key press is simply swallowed and the composer looks broken.
  const [heldBack, setHeldBack] = useState(false);
  useEffect(() => {
    if (!uploading) setHeldBack(false);
  }, [uploading]);

  function submit() {
    // `!command`: a shell command, not a message. The attachments are for a message, so they wait
    // in the composer for the next one rather than being sent with nothing to read them — and the
    // command need not wait for one still uploading.
    if (noShellCommand) return;
    const shell = shellOffered ? parseShellCommand(text) : undefined;
    if (shell && onRunShell) {
      onRunShell(shell.command, shell.excludeFromContext);
      setText("");
      onClearFileSearch();
      return;
    }
    // Not a race to lose quietly: the attachment for an in-flight upload simply
    // is not in `attachments` yet, so sending now would drop the reference and
    // say nothing about it.
    if (uploading) {
      setHeldBack(true);
      return;
    }
    const full = composePrompt(text, attachments);
    const images = attachments
      .filter((a) => a.kind === "image")
      .map((a) => ({ data: a.data, mimeType: a.mimeType }));
    // A path reference is context, not a question: opening a preview must not turn a
    // stray Enter into a prompt. Content the user supplied (a dropped file, an image)
    // still stands on its own.
    const onlyReferences = attachments.every((a) => a.kind === "path");
    if (!text.trim() && (onlyReferences || !full) && images.length === 0) return;
    onSend(full, images.length > 0 ? images : undefined);
    setText("");
    onClearFileSearch();
  }

  const dictation = useDictation(voice, onTranscribe, (said) => {
    // Where the cursor is now, not where it was when the recording began: typing goes on meanwhile.
    // In a draft nobody has clicked in, the browser's own cursor may be at the start: the text goes last.
    const at = cursorPlacedRef.current ? (textareaRef.current?.selectionEnd ?? text.length) : text.length;
    const next = insertDictation(text, Math.min(at, text.length), said);
    setText(next.text);
    pendingCursorRef.current = next.cursor;
    setCursor(next.cursor);
  });
  const dictationButton = voice && <DictationButton dictation={dictation} connected={connected} className={phone ? ROUND : "rounded-lg p-2"} />;

  function pick(command: CommandInfo) {
    const next = `/${command.name} `;
    setText(next);
    pendingCursorRef.current = next.length;
    setCursor(next.length);
  }

  function pickArgument(item: ArgumentCompletion) {
    if (!argumentTyping) return;
    const next = `/${argumentTyping.name} ${item.value}`;
    setText(next);
    pendingCursorRef.current = next.length;
    setCursor(next.length);
  }

  function pickFile(entry: FileSearchEntry) {
    if (!mention) return;
    const before = text.slice(0, mention.start);
    const after = text.slice(cursor);
    const inserted = `@${entry.path}${isDirType(entry.type) ? "/" : " "}`;
    const next = `${before}${inserted}${after}`;
    setText(next);
    onClearFileSearch();
    const newCursor = before.length + inserted.length;
    pendingCursorRef.current = newCursor;
    setCursor(newCursor);
  }

  function pickSelected() {
    if (!menu) return;
    if (menu.kind === "command") {
      const command = menu.items[selected];
      if (command) pick(command);
    } else if (menu.kind === "argument") {
      const item = menu.items[selected];
      if (item) pickArgument(item);
    } else {
      const entry = menu.items[selected];
      if (entry) pickFile(entry);
    }
  }

  function handleKeyDown(e: React.KeyboardEvent<HTMLTextAreaElement>) {
    if (open && menu) {
      if (e.key === "ArrowDown") {
        e.preventDefault();
        setSelected((s) => (s + 1) % menu.items.length);
        return;
      }
      if (e.key === "ArrowUp") {
        e.preventDefault();
        setSelected((s) => (s - 1 + menu.items.length) % menu.items.length);
        return;
      }
      if (e.key === "Tab" || e.key === "Enter") {
        e.preventDefault();
        pickSelected();
        return;
      }
      if (e.key === "Escape") {
        e.preventDefault();
        setDismissed(true);
        return;
      }
    }
    if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing && (enterSends || e.ctrlKey || e.metaKey)) {
      e.preventDefault();
      submit();
    }
  }

  function syncCursor(e: React.SyntheticEvent<HTMLTextAreaElement>) {
    setCursor(e.currentTarget.selectionStart ?? 0);
  }

  function handlePaste(e: React.ClipboardEvent<HTMLTextAreaElement>) {
    const files = Array.from(e.clipboardData.files);
    if (files.length > 0) {
      e.preventDefault();
      onAttach(files);
    }
  }

  // Says only what holds here: Enter sends with a keyboard, and starts a line on a touch screen.
  const opening = isStreaming ? "steer the agent…" : "message pi…";
  const sends = isStreaming ? "Enter to send" : "Enter to send, Shift+Enter for newline";
  const prefixes = `/ for commands, @ for files${shellOffered ? ", ! for shell" : ""}`;
  const hints = [...(isStreaming ? [] : [prefixes]), ...(enterSends ? [sends] : [])].join(", ");
  const placeholder = !connected ? "connecting…" : phone || !hints ? opening : `${opening} (${hints})`;

  const attachButton = (
    <button
      type="button"
      onClick={() => fileInputRef.current?.click()}
      disabled={!connected}
      title="attach files"
      aria-label="Attach files"
      className={`${phone ? ROUND : "rounded-lg p-2"} text-zinc-500 hover:bg-zinc-200 hover:text-zinc-700 disabled:opacity-30 dark:text-zinc-400 dark:hover:bg-zinc-800 dark:hover:text-zinc-200`}
    >
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} aria-hidden className="h-4 w-4">
        <path
          strokeLinecap="round"
          strokeLinejoin="round"
          d="m21.44 11.05-9.19 9.19a6 6 0 0 1-8.49-8.49l8.57-8.57A4 4 0 1 1 18 8.84l-8.59 8.57a2 2 0 0 1-2.83-2.83l8.49-8.48"
        />
      </svg>
    </button>
  );

  return (
    <div ref={rootRef} className="relative">
      {(attachments.length > 0 || uploading) && (
        <div className="mb-2 flex flex-wrap gap-2">
          {pendingUploads.map((pending) => (
            <span
              key={pending.id}
              data-pending-upload={pending.name}
              title={`${pending.name} — copying into the workspace`}
              className="flex items-center gap-1.5 rounded-md border border-dashed border-zinc-300 bg-zinc-50 py-1 pl-1.5 pr-2 text-xs text-zinc-500 dark:border-zinc-600 dark:bg-zinc-800/40 dark:text-zinc-400"
            >
              <span aria-hidden className="animate-pulse">
                ⏳
              </span>
              <span className="max-w-40 truncate">{pending.name}</span>
              <span className="sr-only">uploading</span>
            </span>
          ))}
          {heldBack && (
            <span role="status" className="flex items-center py-1 text-xs text-amber-700 dark:text-amber-400">
              waiting for the attachment to finish uploading…
            </span>
          )}
          {attachments.map((attachment, i) => (
            <span
              key={`${attachment.name}:${i}`}
              title={attachment.kind === "path" ? `${attachment.name} — sent as a reference; the agent reads the file itself` : attachment.name}
              className="flex items-center gap-1.5 rounded-md border border-zinc-200 bg-zinc-50 py-1 pl-1.5 pr-1 text-xs text-zinc-600 dark:border-zinc-700 dark:bg-zinc-800/60 dark:text-zinc-300"
            >
              {attachment.kind === "image" ? (
                <img
                  src={`data:${attachment.mimeType};base64,${attachment.data}`}
                  alt={attachment.name}
                  className="h-8 w-8 rounded object-cover"
                />
              ) : (
                <span aria-hidden className={attachment.kind === "path" ? "font-mono font-bold text-blue-600 dark:text-blue-400" : ""}>
                  {attachment.kind === "path" ? "@" : "📄"}
                </span>
              )}
              <span className="max-w-40 truncate">{attachment.name}</span>
              <button
                type="button"
                onClick={() => onRemoveAttachment(i)}
                title="remove attachment"
                className="rounded px-1 text-zinc-500 dark:text-zinc-400 hover:bg-zinc-200 hover:text-zinc-700 dark:hover:bg-zinc-700 dark:hover:text-zinc-200"
              >
                ✕
              </button>
            </span>
          ))}
        </div>
      )}
      {open && menu && (
        <div
          ref={listRef}
          className="absolute bottom-full left-0 z-20 mb-2 max-h-72 w-full max-w-xl overflow-y-auto rounded-lg border border-zinc-200 bg-white py-1 shadow-xl dark:border-zinc-700 dark:bg-zinc-900"
        >
          {menu.kind === "command"
            ? menu.items.map((command, i) => (
                <button
                  key={command.name}
                  type="button"
                  data-selected={i === selected}
                  onMouseEnter={() => setSelected(i)}
                  onClick={() => pick(command)}
                  className={`flex w-full items-baseline gap-2 px-3 py-1.5 text-left text-sm ${
                    i === selected ? "bg-zinc-100 dark:bg-zinc-800" : ""
                  }`}
                >
                  <span className="font-mono text-zinc-800 dark:text-zinc-200">/{command.name}</span>
                  {command.argumentHint && (
                    <span className="font-mono text-xs text-zinc-500 dark:text-zinc-400">{command.argumentHint}</span>
                  )}
                  {command.description && (
                    <span className="min-w-0 flex-1 truncate text-xs text-zinc-500 dark:text-zinc-400">{command.description}</span>
                  )}
                  <span className="ml-auto shrink-0 rounded bg-zinc-200 px-1 text-[10px] uppercase text-zinc-500 dark:text-zinc-400 dark:bg-zinc-800">
                    {SOURCE_BADGE[command.source]}
                  </span>
                </button>
              ))
            : menu.kind === "argument"
              ? menu.items.map((item, i) => (
                  <button
                    key={`${i}:${item.value}`}
                    type="button"
                    data-selected={i === selected}
                    data-completion={item.value}
                    onMouseEnter={() => setSelected(i)}
                    onClick={() => pickArgument(item)}
                    className={`flex w-full items-baseline gap-2 px-3 py-1.5 text-left text-sm ${
                      i === selected ? "bg-zinc-100 dark:bg-zinc-800" : ""
                    }`}
                  >
                    <span className="font-mono text-zinc-800 dark:text-zinc-200">{item.label}</span>
                    {item.description && (
                      <span className="min-w-0 flex-1 truncate text-xs text-zinc-500 dark:text-zinc-400">{item.description}</span>
                    )}
                  </button>
                ))
            : menu.items.map((entry, i) => (
                <button
                  key={entry.path}
                  type="button"
                  data-selected={i === selected}
                  onMouseEnter={() => setSelected(i)}
                  onClick={() => pickFile(entry)}
                  className={`flex w-full items-baseline gap-2 px-3 py-1.5 text-left text-sm ${
                    i === selected ? "bg-zinc-100 dark:bg-zinc-800" : ""
                  }`}
                >
                  <span className="min-w-0 flex-1 truncate font-mono text-zinc-800 dark:text-zinc-200">
                    {entry.path}
                    {isDirType(entry.type) ? "/" : ""}
                  </span>
                </button>
              ))}
        </div>
      )}

      <DictationNotice dictation={dictation} />
      {shellMode && (
        <div data-testid="shell-mode" className="mb-1 flex items-center gap-2 px-1 text-xs text-emerald-700 dark:text-emerald-400">
          <span className="font-mono font-bold">{excludedShell ? "!!" : "!"}</span>
          <span>{excludedShell ? "shell command — output not sent to the model" : `shell command — ${enterSends ? "Enter" : "Send"} runs it`}</span>
        </div>
      )}
      {noShellCommand && (
        <div data-testid="no-shell" role="status" className="mb-1 px-1 text-xs text-amber-700 dark:text-amber-400">
          This session has no shell: a command typed with ! cannot run here, and is not sent to the model.
        </div>
      )}
      <div
        data-shell-mode={shellMode ? (excludedShell ? "excluded" : "included") : undefined}
        className={`flex items-end border ${phone ? "rounded-[24px] p-0.5" : "gap-2 rounded-xl p-2"} ${
          shellMode
            ? "border-emerald-500 bg-emerald-50/60 focus-within:border-emerald-600 dark:border-emerald-500 dark:bg-emerald-950/30 dark:focus-within:border-emerald-400"
            : "border-zinc-200 bg-zinc-50 focus-within:border-zinc-400 dark:border-zinc-800 dark:bg-zinc-900 dark:focus-within:border-zinc-600"
        }`}
      >
        {phone && attachButton}
        <textarea
          ref={textareaRef}
          value={text}
          onChange={(e) => {
            setText(e.target.value);
            setCursor(e.target.selectionStart ?? e.target.value.length);
          }}
          onFocus={() => (cursorPlacedRef.current = true)}
          onKeyDown={handleKeyDown}
          onClick={syncCursor}
          onKeyUp={syncCursor}
          onPaste={handlePaste}
          placeholder={placeholder}
          enterKeyHint={enterSends ? "send" : "enter"}
          disabled={!connected}
          rows={1}
          aria-description={shellMode ? (excludedShell ? "Shell command; its output is not sent to the model" : "Shell command") : undefined}
          className={`max-h-[min(40vh,20rem)] flex-1 resize-none overflow-y-hidden bg-transparent ${phone ? "min-w-0 px-1 py-2.5 leading-6" : "px-2 py-1.5"} text-[15px] outline-none placeholder:text-zinc-500 disabled:opacity-50 dark:placeholder:text-zinc-400 ${
            shellMode ? "font-mono text-emerald-800 dark:text-emerald-300" : ""
          }`}
        />
        {isStreaming && (
          <button
            type="button"
            onClick={onAbort}
            title="stop"
            aria-label="Stop the agent"
            className={`${phone ? `${ROUND} mr-1` : "rounded-lg p-2"} bg-red-100 text-red-700 hover:bg-red-200 dark:bg-red-900/60 dark:text-red-200 dark:hover:bg-red-900`}
          >
            <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden className="h-4 w-4">
              <rect x="6" y="6" width="12" height="12" rx="2" />
            </svg>
          </button>
        )}
        {!phone && attachButton}
        {dictationButton}
        <input
          ref={fileInputRef}
          type="file"
          multiple
          hidden
          onChange={(e) => {
            if (e.target.files?.length) onAttach(Array.from(e.target.files));
            e.target.value = "";
          }}
        />
        <button
          type="button"
          onClick={submit}
          disabled={!connected || uploading || noShellCommand || (!text.trim() && attachments.length === 0)}
          title={uploading ? "waiting for an attachment to finish uploading" : isStreaming ? "steer" : "send"}
          aria-label={isStreaming ? "Steer the agent" : "Send message"}
          className={`${phone ? ROUND : "rounded-lg p-2"} bg-zinc-900 text-zinc-100 hover:bg-zinc-800 disabled:opacity-30 dark:bg-zinc-100 dark:text-zinc-900 dark:hover:bg-white`}
        >
          {isStreaming ? (
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} aria-hidden className="h-4 w-4">
              <circle cx="6" cy="19" r="3" />
              <path strokeLinecap="round" d="M9 19h8.5a3.5 3.5 0 0 0 0-7h-11a3.5 3.5 0 0 1 0-7H15" />
              <circle cx="18" cy="5" r="3" />
            </svg>
          ) : (
            <svg
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth={1.8}
              aria-hidden
              className="h-4 w-4"
            >
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                d="M6 12 3.27 3.13c6.6 1.9 12.83 4.9 18.43 8.87-5.6 3.97-11.83 6.97-18.43 8.87L6 12Zm0 0h7.5"
              />
            </svg>
          )}
        </button>
      </div>
    </div>
  );
}
