/**
 * The model's reasoning, drawn as Markdown like an answer: in sight while it is written, in a frame
 * that follows its end, then folded into one line — for how long, and its last sentence. It is a draft, not an answer: a diagram or a
 * picture it only considers is not drawn or fetched, and stays the text it is.
 */
import { memo, useEffect, useState } from "react";
import type { AssistantBlock } from "@pi-outpost/shared";
import ReactMarkdown, { type Components } from "react-markdown";
import rehypeKatex from "rehype-katex";
import remarkGfm from "remark-gfm";
import remarkMath from "remark-math";
import { lastSentence } from "../util/lastSentence";
import { normalizeMathDelimiters } from "../util/markdownMath";
import { CodePre } from "./Mermaid";
import { elapsed } from "./SubAgents";

const remarkPlugins = [remarkGfm, remarkMath];
const rehypePlugins = [rehypeKatex];
const components: Components = {
  pre: ({ node: _node, ...props }) => <CodePre {...props} highlight />,
  img: ({ alt }) => <span>{alt}</span>,
  a: ({ node: _node, children, ...rest }) => (
    <a {...rest} target="_blank" rel="noreferrer">
      {children}
    </a>
  ),
};

/** From the first piece received to the last. Unknown to a page that did not see the beginning. */
function duration({ receivedFrom, receivedTo }: AssistantBlock): string | undefined {
  if (receivedFrom === undefined || receivedTo === undefined || receivedTo - receivedFrom < 1000) return undefined;
  return elapsed(receivedTo - receivedFrom);
}

/** Whether a second has passed since the first piece. Some providers send a whole reasoning at once, then nothing until the answer. */
function useSecondPassed(since: number | undefined): boolean {
  const [passed, setPassed] = useState<number>();
  useEffect(() => {
    if (since === undefined) return;
    const timer = setTimeout(() => setPassed(since), Math.max(0, since + 1000 - Date.now()));
    return () => clearTimeout(timer);
  }, [since]);
  return since !== undefined && passed === since;
}

export const ThinkingBlock = memo(function ThinkingBlock({ block, writing, unfolded = false }: { block: AssistantBlock; writing: boolean; unfolded?: boolean }) {
  /** The reader's own choice, once made; it then holds, whatever the model does. */
  const [chosen, setChosen] = useState<boolean | null>(null);
  const lasted = duration(block);
  // One that ends within a second is never opened: opened and folded at once, it would only flash.
  // The silence after its last piece opens it, and is not counted as thinking: a long call may be what is being written.
  const secondPassed = useSecondPassed(writing ? block.receivedFrom : undefined);
  const followed = writing && (lasted !== undefined || secondPassed || block.receivedFrom === undefined);
  const open = chosen ?? (unfolded || followed);
  const framed = open && chosen === null && !unfolded;
  return (
    <div className="my-1 rounded-lg border border-zinc-200 bg-zinc-50 text-sm dark:border-zinc-800/80 dark:bg-zinc-900/40">
      <button
        type="button"
        aria-expanded={open}
        data-testid="thinking"
        onClick={() => setChosen(!open)}
        className="flex w-full items-center gap-2 px-3 py-1.5 text-left text-xs text-zinc-600 dark:text-zinc-400"
      >
        <span className={`shrink-0 font-medium ${writing ? "animate-pulse motion-reduce:animate-none" : ""}`}>
          {lasted === undefined ? "thinking" : writing ? `thinking for ${lasted}` : `thought for ${lasted}`}
        </span>
        {!open && <span className="min-w-0 truncate italic">{lastSentence(block.text, writing)}</span>}
        <span aria-hidden className="ml-auto">{open ? "▾" : "▸"}</span>
      </button>
      {open && (
        // Laid out from its end, the frame stays on the latest words by itself, and where its reader scrolled it.
        <div
          data-testid="thinking-text"
          tabIndex={framed ? 0 : undefined}
          role={framed ? "group" : undefined}
          aria-label={framed ? "Reasoning being written" : undefined}
          className={`border-t border-zinc-200 dark:border-zinc-800/80 ${framed ? "flex max-h-64 flex-col-reverse overflow-y-auto" : ""}`}
        >
          <div className="prose-chat px-3 py-2 text-zinc-600 dark:text-zinc-400">
            <ReactMarkdown remarkPlugins={remarkPlugins} rehypePlugins={rehypePlugins} components={components}>
              {normalizeMathDelimiters(block.text)}
            </ReactMarkdown>
          </div>
        </div>
      )}
    </div>
  );
});
