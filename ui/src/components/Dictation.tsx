import { useCallback, useEffect, useRef, useState } from "react";
import type { VoiceStatus } from "@pi-outpost/shared";
import { DictationError, type Recording, samplesOf, startRecording, whyNoRecording } from "../dictation";

export interface DictationProps {
  /** As the server says; absent, there is no dictation and no button. */
  voice: VoiceStatus | undefined;
  onTranscribe: (samples: Blob, signal: AbortSignal) => Promise<string>;
}

type Stage = "idle" | "asking" | "recording" | "transcribing";

/** One dictation at a time, from the microphone to the text. Leaving the page's composer drops it. */
export function useDictation(voice: VoiceStatus | undefined, onTranscribe: DictationProps["onTranscribe"] | undefined, onText: (text: string) => void) {
  const [stage, setStage] = useState<Stage>("idle");
  const [seconds, setSeconds] = useState(0);
  const [notice, setNotice] = useState<string | null>(null);
  const run = useRef<{ controller: AbortController; recording?: Recording } | null>(null);
  const latest = useRef({ onTranscribe, onText });
  latest.current = { onTranscribe, onText };

  const discard = useCallback(() => {
    run.current?.controller.abort();
    run.current = null;
    setStage("idle");
  }, []);
  // A project switch replaces the composer: the text must not land in the other project's draft.
  useEffect(
    () => () => {
      run.current?.controller.abort();
      run.current = null;
    },
    [],
  );

  const blocked = voice === undefined ? undefined : voice.available ? whyNoRecording() : voice.reason;
  const maxSeconds = voice?.available ? voice.maxSeconds : 0;

  useEffect(() => {
    if (stage !== "recording") return;
    const started = Date.now();
    setSeconds(0);
    const timer = window.setInterval(() => {
      const elapsed = (Date.now() - started) / 1000;
      setSeconds(Math.floor(elapsed));
      if (elapsed >= maxSeconds) run.current?.recording?.stop();
    }, 250);
    return () => clearInterval(timer);
  }, [stage, maxSeconds]);

  async function start() {
    if (run.current) return;
    if (blocked !== undefined) {
      setNotice(blocked);
      return;
    }
    const mine: { controller: AbortController; recording?: Recording } = { controller: new AbortController() };
    const { signal } = mine.controller;
    run.current = mine;
    setNotice(null);
    setStage("asking");
    try {
      mine.recording = await startRecording(signal);
      if (signal.aborted) return;
      setStage("recording");
      const recorded = await mine.recording.done;
      if (signal.aborted) return;
      setStage("transcribing");
      const samples = await samplesOf(recorded, maxSeconds);
      if (signal.aborted) return;
      const text = samples && latest.current.onTranscribe ? (await latest.current.onTranscribe(samples, signal)).trim() : "";
      if (signal.aborted) return;
      if (text) latest.current.onText(text);
      else setNotice("No speech was heard.");
    } catch (error) {
      if (signal.aborted) return;
      setNotice(error instanceof DictationError ? error.message : "The dictation failed.");
    } finally {
      if (run.current === mine) {
        run.current = null;
        setStage("idle");
      }
    }
  }

  const server = voice?.available ? voice.server : undefined;
  return { stage, seconds, notice, blocked, server, start: () => void start(), stop: () => run.current?.recording?.stop(), discard };
}

type Dictation = ReturnType<typeof useDictation>;

export function DictationNotice({ dictation }: { dictation: Dictation }) {
  const { stage, seconds, notice, server } = dictation;
  if (stage === "idle" && notice === null) return null;
  const clock = `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
  return (
    <div className="mb-1 flex items-center gap-2 px-1 text-xs text-zinc-600 dark:text-zinc-300">
      {/* The clock is outside: a screen reader would read every second of it. */}
      <span role="status">
        {stage === "asking" ? "Waiting for the microphone…" : stage === "recording" ? "Recording" : stage === "transcribing" ? "Transcribing…" : notice}
      </span>
      {stage === "recording" && <span aria-hidden>{clock}</span>}
      {/* A touch screen shows no tooltip: here is where it can still be discarded. */}
      {stage === "recording" && server !== undefined && <span className="min-w-0 truncate">for {server}</span>}
      {stage !== "idle" && (
        <button type="button" onClick={dictation.discard} className="rounded px-1.5 py-0.5 underline hover:bg-zinc-200 dark:hover:bg-zinc-800">
          Discard
        </button>
      )}
    </div>
  );
}

export function DictationButton({ dictation, connected, className }: { dictation: Dictation; connected: boolean; className: string }) {
  const { stage, blocked, server } = dictation;
  const recording = stage === "recording";
  const label = recording ? "Stop and transcribe" : (blocked ?? (server === undefined ? "Dictate" : `Dictate. The recording is sent to ${server}`));
  return (
    <button
      type="button"
      onClick={recording ? dictation.stop : dictation.start}
      // Not `disabled` when it cannot work: a press says why, and a touch screen has no tooltip.
      disabled={stage === "asking" || stage === "transcribing" || (stage === "idle" && !connected)}
      aria-disabled={blocked !== undefined || undefined}
      title={label}
      aria-label={recording ? "Stop and transcribe" : "Dictate"}
      aria-pressed={recording}
      className={`${className} ${
        recording
          ? "bg-red-100 text-red-700 hover:bg-red-200 dark:bg-red-900/60 dark:text-red-200 dark:hover:bg-red-900"
          : `text-zinc-500 hover:bg-zinc-200 hover:text-zinc-700 disabled:opacity-30 dark:text-zinc-400 dark:hover:bg-zinc-800 dark:hover:text-zinc-200 ${blocked !== undefined ? "opacity-40" : ""}`
      }`}
    >
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" aria-hidden className="h-4 w-4">
        <rect x="9" y="3" width="6" height="11" rx="3" />
        <path d="M5 11a7 7 0 0 0 14 0M12 18v3" />
      </svg>
    </button>
  );
}
