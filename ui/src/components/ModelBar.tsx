import { usePhoneLayer } from "../phoneLayers";
import { useEffect, useRef, useState } from "react";
import type { ConfinementVerdict, ContextUsage, ModelChoice, SandboxGrantSet, SandboxRulesState, ThinkingLevel } from "@pi-outpost/shared";
import { ConfinementLock } from "./ConfinementLock";
import { SandboxRulesPanel } from "./SandboxRulesPanel";
import { THINKING_LEVELS } from "@pi-outpost/shared";
import { formatCost, formatTokens, recordedCount, type SessionUsage } from "../util/sessionUsage";
import { eventHitsNode } from "../util/clickOutside";

interface ModelBarProps {
  /** The phone layout: one row, without borders; the session's usage is in the actions sheet. */
  compact?: boolean;
  /** A shell that cannot be confined here: the padlock opens the notice saying why, rather than the rules. */
  onShellUnavailable?: () => void;
  model: string;
  models: ModelChoice[];
  thinkingLevel: string;
  /** The levels the current model accepts, in order; absent means offer the full set. */
  thinkingLevels?: ThinkingLevel[];
  modelSupportsReasoning: boolean;
  isStreaming: boolean;
  contextUsage: ContextUsage | null;
  /** The agent's shell's confinement, as observed: absent when it has no runner. */
  shellConfinement?: ConfinementVerdict;
  /** The session's grants beyond the shell's sandbox, shown on its lock. */
  shellGrants?: SandboxGrantSet;
  /**
   * The project's durable sandbox rules: with `onGetSandboxRules`, the shell's lock opens a panel
   * listing them and the recorded refusals. Absent: the lock is a plain indicator.
   */
  sandboxRules?: SandboxRulesState | null;
  sandboxRuleError?: string | null;
  onGetSandboxRules?: () => void;
  onSetSandboxRule?: (refusalKey: string, decision: "allow" | "refuse") => void;
  onRevokeSandboxRule?: (id: string) => void;
  /** On a phone, where the panel does not fit above the lock: opens the rules in a sheet instead. */
  onOpenSandboxRules?: () => void;
  /** Billed totals for the session so far; absent turns simply do not count. */
  sessionUsage: SessionUsage;
  /**
   * True while the session analysis drawer is open. Optional, with
   * `onToggleAnalysis`, so an embedding host that renders the bar without an
   * analysis panel keeps a plain, non-clickable indicator.
   */
  analysisOpen?: boolean;
  onToggleAnalysis?: () => void;
  isCompacting: boolean;
  onSetModel: (provider: string, id: string) => void;
  onSetThinking: (level: ThinkingLevel) => void;
  onCompact: () => void;
}

function ringColor(usage: ContextUsage | null): string {
  if (!usage || usage.percent === null) return "text-zinc-500 dark:text-zinc-400";
  if (usage.percent >= 85) return "text-red-500";
  if (usage.percent >= 60) return "text-amber-500 dark:text-amber-400";
  return "text-emerald-500";
}

/**
 * What the session has consumed. Tokens lead: they are reported on every
 * deployment, whereas a self-hosted or gateway-fronted model prices nothing, and
 * a cost-first indicator would show an empty slot on exactly those setups.
 *
 * Cost is appended only once some turn carried one, and unpriced turns are named
 * beside it — an amount covering 5 of 7 turns must not read as the whole bill.
 *
 * The figure is also the way in: clicking it opens the breakdown behind it.
 */
function UsageIndicator({
  usage,
  analysisOpen,
  onToggleAnalysis,
}: {
  usage: SessionUsage;
  analysisOpen?: boolean;
  onToggleAnalysis?: () => void;
}) {
  const recorded = recordedCount(usage);
  if (usage.turns === 0 && recorded === 0) return null;

  const priced = usage.turns + recorded - usage.unpriced;
  const outside = Object.entries(usage.recorded).map(([kind, count]) => (kind === "btw" ? `${count} /btw question${count === 1 ? "" : "s"}` : `${count} ${kind}`));
  const breakdown = [
    `${usage.turns} turn${usage.turns === 1 ? "" : "s"}`,
    ...outside,
    `input ${usage.input.toLocaleString()}`,
    `output ${usage.output.toLocaleString()}`,
    `cache read ${usage.cacheRead.toLocaleString()}`,
    `cache write ${usage.cacheWrite.toLocaleString()}`,
    ...(usage.unpriced > 0 && priced > 0 ? [`${usage.unpriced} unpriced`] : []),
  ].join(" · ");

  const figures = (
    <>
      <span>{formatTokens(usage.totalTokens)} tok</span>
      {priced > 0 && (
        <span className="text-zinc-500 dark:text-zinc-400">
          {formatCost(usage.cost)}
          {usage.unpriced > 0 && "*"}
        </span>
      )}
    </>
  );
  const base = "flex items-center gap-1.5 rounded-md border px-2 py-1 font-mono text-xs text-zinc-500 dark:text-zinc-400";

  if (!onToggleAnalysis) {
    return (
      <span title={breakdown} className={`${base} border-zinc-300 dark:border-zinc-800`}>
        {figures}
      </span>
    );
  }

  return (
    <button
      type="button"
      onClick={onToggleAnalysis}
      title={`${breakdown} — click for the session analysis`}
      aria-haspopup="dialog"
      aria-expanded={analysisOpen ?? false}
      className={`${base} ${
        analysisOpen
          ? "border-zinc-400 dark:border-zinc-600"
          : "border-zinc-300 hover:border-zinc-400 dark:border-zinc-800 dark:hover:border-zinc-600"
      }`}
    >
      {figures}
    </button>
  );
}

/** Radial progress ring: fills clockwise as context usage grows. */
function ContextRing({ usage }: { usage: ContextUsage | null }) {
  const radius = 15.9155;
  const circumference = 2 * Math.PI * radius;
  const percent = usage?.percent ?? 0;
  const filled = (Math.min(100, Math.max(0, percent)) / 100) * circumference;

  return (
    <svg width={18} height={18} viewBox="0 0 36 36" className="-rotate-90 shrink-0">
      <circle
        cx="18"
        cy="18"
        r={radius}
        fill="none"
        stroke="currentColor"
        strokeWidth="4"
        className="text-zinc-200 dark:text-zinc-800"
      />
      {usage && usage.percent !== null && (
        <circle
          cx="18"
          cy="18"
          r={radius}
          fill="none"
          stroke="currentColor"
          strokeWidth="4"
          strokeLinecap="round"
          strokeDasharray={`${filled} ${circumference - filled}`}
          className={ringColor(usage)}
        />
      )}
    </svg>
  );
}

/**
 * 🧠 button showing the current level; clicking opens a popover with a slider.
 * The slider's stops are the levels the current model accepts — every stop is a
 * level `onSetThinking` will keep, so a selection never snaps back. A model whose
 * accepted set has a gap (`low, medium, xhigh`, no `high`) is presented as three
 * ordered stops, not a range with a dead position. Absent a list, it offers the
 * full set, which is what it did before it was model-aware.
 *
 * A model that accepts one level only gets a sentence instead of a slider: a range
 * whose single stop cannot move reads as a broken control, not as a statement about
 * the model. And a current level the model does not accept is shown as itself,
 * never quietly redrawn at another stop — the server settles that, and until it
 * does the interface should not pretend it already has.
 */
function ThinkingControl({
  thinkingLevel,
  thinkingLevels,
  isStreaming,
  onSetThinking,
  compact,
}: Pick<ModelBarProps, "compact" | "thinkingLevel" | "thinkingLevels" | "isStreaming" | "onSetThinking">) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const active = thinkingLevel !== "off";
  const levels = thinkingLevels && thinkingLevels.length > 0 ? thinkingLevels : THINKING_LEVELS;
  const stop = levels.indexOf(thinkingLevel as ThinkingLevel);
  const adjustable = levels.length > 1;

  usePhoneLayer(open, () => setOpen(false));
  useEffect(() => {
    if (!open) return;
    function onMouseDown(event: MouseEvent) {
      if (ref.current && !eventHitsNode(event, ref.current)) setOpen(false);
    }
    function onKeyDown(event: KeyboardEvent) {
      if (event.key !== "Escape") return;
      event.preventDefault();
      setOpen(false);
    }
    document.addEventListener("mousedown", onMouseDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("mousedown", onMouseDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [open]);

  return (
    <div className="relative" ref={ref}>
      <button
        type="button"
        onClick={() => setOpen(!open)}
        disabled={isStreaming}
        title="thinking level"
        aria-haspopup="true"
        aria-expanded={open}
        className={`flex items-center gap-1.5 rounded-md border px-2 py-1 font-mono text-xs disabled:opacity-50 ${
          active
            ? "border-amber-300 text-amber-700 hover:border-amber-400 dark:border-amber-900 dark:text-amber-400 dark:hover:border-amber-700"
            : "border-zinc-300 text-zinc-500 hover:border-zinc-400 dark:border-zinc-800 dark:text-zinc-400 dark:hover:border-zinc-600"
        }`}
      >
        <span aria-hidden className={`text-sm leading-none ${active ? "" : "opacity-40 grayscale"}`}>🧠</span>
        {thinkingLevel}
      </button>
      {open && (
        <div className={`absolute bottom-full ${compact ? "right-0" : "left-0"} z-20 mb-1 w-48 rounded-lg border border-zinc-200 bg-white p-3 shadow-xl dark:border-zinc-700 dark:bg-zinc-900`}>
          <div className="mb-1 flex items-baseline justify-between text-xs">
            <span className="text-zinc-500 dark:text-zinc-400">thinking</span>
            <span className="font-mono text-zinc-700 dark:text-zinc-200">{thinkingLevel}</span>
          </div>
          {adjustable ? (
            <>
              <input
                type="range"
                min={0}
                max={levels.length - 1}
                step={1}
                value={stop === -1 ? 0 : stop}
                onChange={(e) => onSetThinking(levels[Number(e.target.value)])}
                aria-label="Thinking level"
                aria-valuetext={thinkingLevel}
                className="w-full accent-amber-500"
              />
              <div className={`mt-0.5 flex justify-between font-mono ${compact ? "text-xs" : "text-[9px]"} text-zinc-500 dark:text-zinc-400`}>
                <span>{levels[0]}</span>
                <span>{levels[levels.length - 1]}</span>
              </div>
            </>
          ) : (
            <p className="text-[11px] text-zinc-500 dark:text-zinc-400">
              this model accepts <span className="font-mono">{levels[0]}</span> only
            </p>
          )}
        </div>
      )}
    </div>
  );
}

/**
 * The shell's lock, opening the project's sandbox rules and recorded refusals. The rules are asked
 * for when the panel opens, and again whenever they are dropped while it is open — a project or
 * session switched under it — so it never shows another project's rules, nor waits on a request
 * nobody made.
 */
function SandboxRulesControl(props: ModelBarProps & { shellConfinement: ConfinementVerdict }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  // A fresh callback each render: held in a ref, so a render alone never sends another request.
  const getRules = useRef(props.onGetSandboxRules);
  getRules.current = props.onGetSandboxRules;
  const missing = props.sandboxRules == null;

  useEffect(() => {
    if (open && missing) getRules.current?.();
  }, [open, missing]);

  usePhoneLayer(open, () => setOpen(false));
  useEffect(() => {
    if (!open) return;
    function onMouseDown(event: MouseEvent) {
      if (ref.current && !eventHitsNode(event, ref.current)) setOpen(false);
    }
    function onKeyDown(event: KeyboardEvent) {
      if (event.key !== "Escape") return;
      event.preventDefault();
      setOpen(false);
    }
    document.addEventListener("mousedown", onMouseDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("mousedown", onMouseDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [open]);

  return (
    <div className="relative ml-auto" ref={ref}>
      <button
        type="button"
        data-testid="sandbox-rules-toggle"
        aria-haspopup="true"
        aria-expanded={open}
        aria-label={props.shellConfinement.state === "unavailable" && props.onShellUnavailable ? "Why the agent has no shell" : "Sandbox rules and refusals"}
        onClick={() => {
          if (props.shellConfinement.state === "unavailable" && props.onShellUnavailable) props.onShellUnavailable();
          else if (props.onOpenSandboxRules) props.onOpenSandboxRules();
          else setOpen((was) => !was);
        }}
        className="rounded focus:outline-none focus-visible:ring-2 focus-visible:ring-zinc-400"
      >
        <ConfinementLock verdict={props.shellConfinement} surface="shell" grants={props.shellGrants} compact={props.compact} />
      </button>
      {open && (
        <div className="absolute bottom-full right-0 z-20 mb-1 rounded-lg border border-zinc-200 bg-white shadow-xl dark:border-zinc-700 dark:bg-zinc-900">
          <SandboxRulesPanel
            state={props.sandboxRules ?? null}
            error={props.sandboxRuleError ?? null}
            onSet={(key, decision) => props.onSetSandboxRule?.(key, decision)}
            onRevoke={(id) => props.onRevokeSandboxRule?.(id)}
          />
        </div>
      )}
    </div>
  );
}

export function ModelBar(props: ModelBarProps) {
  const { model, models, thinkingLevel, modelSupportsReasoning, isStreaming, contextUsage, sessionUsage, isCompacting, compact = false } =
    props;

  const nothingToCompact = contextUsage?.compactable === false;

  return (
    // Wraps rather than overflows: beside a file, the conversation column is narrow.
    <div className={compact ? "flex items-center gap-0.5 [&_button]:border-transparent" : "mt-2 flex flex-wrap items-center gap-2"}>
      <select
        value={model}
        aria-label="Model"
        onChange={(e) => {
          const choice = models.find((m) => `${m.provider}/${m.id}` === e.target.value);
          if (choice) props.onSetModel(choice.provider, choice.id);
        }}
        disabled={isStreaming}
        className={`min-w-0 rounded-md border ${compact ? "flex-1 border-transparent bg-transparent" : "max-w-64 border-zinc-300 bg-white dark:border-zinc-800 dark:bg-zinc-900"} px-2 py-1 ${compact ? "truncate font-sans" : "font-mono text-xs"} text-zinc-700 outline-none hover:border-zinc-400 disabled:opacity-50 dark:text-zinc-300 dark:hover:border-zinc-600`}
      >
        {!models.some((m) => `${m.provider}/${m.id}` === model) && <option value={model}>{model}</option>}
        {compact
          ? // The provider as a heading: before the name, it takes the width the name needs.
            [...new Set(models.map((m) => m.provider))].map((provider) => (
              <optgroup key={provider} label={provider}>
                {models
                  .filter((m) => m.provider === provider)
                  .map((m) => (
                    <option key={m.id} value={`${provider}/${m.id}`}>
                      {m.id}
                    </option>
                  ))}
              </optgroup>
            ))
          : models.map((m) => (
              <option key={`${m.provider}/${m.id}`} value={`${m.provider}/${m.id}`}>
                {m.provider}/{m.id}
              </option>
            ))}
      </select>

      {modelSupportsReasoning && (
        <ThinkingControl
          thinkingLevel={thinkingLevel}
          thinkingLevels={props.thinkingLevels}
          isStreaming={isStreaming}
          onSetThinking={props.onSetThinking}
          compact={compact}
        />
      )}

      {props.shellConfinement && props.onGetSandboxRules && <SandboxRulesControl {...props} shellConfinement={props.shellConfinement} />}
      {props.shellConfinement && !props.onGetSandboxRules && (
        props.shellConfinement.state === "unavailable" && props.onShellUnavailable ? (
          <button type="button" aria-label="Why the agent has no shell" onClick={props.onShellUnavailable} className="ml-auto rounded focus:outline-none focus-visible:ring-2 focus-visible:ring-zinc-400">
            <ConfinementLock verdict={props.shellConfinement} surface="shell" grants={props.shellGrants} compact={props.compact} />
          </button>
        ) : (
          <span className="ml-auto">
            <ConfinementLock verdict={props.shellConfinement} surface="shell" grants={props.shellGrants} compact={props.compact} />
          </span>
        )
      )}

      <button
        type="button"
        onClick={props.onCompact}
        disabled={isStreaming || isCompacting || nothingToCompact}
        title={
          contextUsage?.tokens != null
            ? `${contextUsage.tokens.toLocaleString()} / ${contextUsage.contextWindow.toLocaleString()} tokens — ${nothingToCompact ? "nothing to compact yet" : "click to compact"}`
            : nothingToCompact
              ? "Nothing to compact yet"
              : "Click to compact the conversation context"
        }
        className={`${props.shellConfinement ? "" : "ml-auto "}flex items-center gap-1.5 rounded-md border border-zinc-300 px-2 py-1 font-mono text-xs text-zinc-500 hover:border-zinc-400 disabled:opacity-50 dark:border-zinc-800 dark:text-zinc-400 dark:hover:border-zinc-600`}
      >
        <ContextRing usage={contextUsage} />
        {isCompacting ? "compacting…" : contextUsage?.percent != null ? `${Math.round(contextUsage.percent)}%` : "context"}
      </button>
      {!compact && <UsageIndicator usage={sessionUsage} analysisOpen={props.analysisOpen} onToggleAnalysis={props.onToggleAnalysis} />}
    </div>
  );
}
