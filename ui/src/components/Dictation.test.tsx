import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { insertDictation, toPcm, transcribe } from "../dictation";
import { Composer } from "./Composer";

type Props = React.ComponentProps<typeof Composer>;

/** What the "microphone" hears: every sample of the next decoded recording. */
let heard = 0.3;
let tracks: { stop: ReturnType<typeof vi.fn> }[];
let recorders: FakeRecorder[];
let getUserMedia: ReturnType<typeof vi.fn>;

class FakeRecorder extends EventTarget {
  state = "inactive";
  mimeType = "audio/webm";
  constructor() {
    super();
    recorders.push(this);
  }
  start() {
    this.state = "recording";
  }
  stop() {
    this.state = "inactive";
    // The browser answers later, as a real one does.
    queueMicrotask(() => {
      this.dispatchEvent(Object.assign(new Event("dataavailable"), { data: new Blob(["recorded"]) }));
      this.dispatchEvent(new Event("stop"));
    });
  }
}

class FakeAudioContext {
  async decodeAudioData() {
    return { numberOfChannels: 1, getChannelData: () => new Float32Array(16_000).fill(heard) };
  }
  async close() {}
}

function setup(overrides: Partial<Props> = {}) {
  const onSend = vi.fn();
  const onTranscribe = vi.fn(async (_samples: Blob, _signal: AbortSignal) => "bonjour le monde");
  const props: Props = {
    isStreaming: false,
    connected: true,
    commands: [],
    fileSearch: null,
    prefill: null,
    attachments: [],
    onAttach: vi.fn(),
    onMentionPaths: vi.fn(),
    onRemoveAttachment: vi.fn(),
    onAbort: vi.fn(),
    onSearchFiles: vi.fn(),
    onClearFileSearch: vi.fn(),
    voice: { available: true, maxSeconds: 120 },
    ...overrides,
    onSend,
    onTranscribe: overrides.onTranscribe ?? onTranscribe,
  };
  const view = render(<Composer {...props} />);
  return { onSend, onTranscribe, ...view, rerenderWith: (next: Partial<Props>) => view.rerender(<Composer {...props} {...next} />) };
}

const box = () => screen.getByRole<HTMLTextAreaElement>("textbox");
const microphone = () => screen.getByRole("button", { name: "Dictate" });
const settle = () => act(async () => void (await new Promise((resolve) => setTimeout(resolve, 20))));
const click = async (element: HTMLElement) => {
  fireEvent.click(element);
  await settle();
};
const record = () => click(microphone());
const stop = () => click(screen.getByRole("button", { name: "Stop and transcribe" }));

beforeEach(() => {
  heard = 0.3;
  tracks = [];
  recorders = [];
  getUserMedia = vi.fn(async () => {
    const track = { stop: vi.fn() };
    tracks.push(track);
    return { getTracks: () => [track] };
  });
  vi.stubGlobal("isSecureContext", true);
  vi.stubGlobal("MediaRecorder", FakeRecorder);
  vi.stubGlobal("AudioContext", FakeAudioContext);
  Object.defineProperty(navigator, "mediaDevices", { configurable: true, value: { getUserMedia } });
});
afterEach(() => {
  vi.unstubAllGlobals();
  Reflect.deleteProperty(navigator, "mediaDevices");
});

describe("dictating into the composer", () => {
  // openlore: scenario=TheTranscriptJoinsTheDraft spec=voice-dictation
  it("TheTranscriptJoinsTheDraft: inserted at the cursor, the rest unchanged, nothing sent", async () => {
    const { onSend, onTranscribe } = setup({ initialDraft: "avant après" });
    act(() => box().focus());
    box().setSelectionRange(5, 5);
    await record();
    expect(screen.getByRole("status")).toHaveTextContent("Recording");
    await stop();
    expect(box()).toHaveValue("avant bonjour le monde après");
    expect(box().selectionStart).toBe("avant bonjour le monde".length);
    expect(onSend).not.toHaveBeenCalled();
    // One second at 16 kHz, 16 bits a sample.
    expect(onTranscribe.mock.calls[0]![0].size).toBe(32_000);
    expect(tracks[0]!.stop).toHaveBeenCalled();
  });

  it("keeps what is typed while the server transcribes", async () => {
    let answer = (_text: string) => {};
    setup({ onTranscribe: () => new Promise<string>((resolve) => (answer = resolve)) });
    await record();
    await stop();
    act(() => box().focus());
    fireEvent.change(box(), { target: { value: "typed meanwhile" } });
    box().setSelectionRange(15, 15);
    await act(async () => answer("said"));
    await settle();
    expect(box()).toHaveValue("typed meanwhile said");
  });

  // openlore: scenario=ADiscardedRecordingLeavesNothing spec=voice-dictation
  it("ADiscardedRecordingLeavesNothing: draft unchanged, nothing sent to the server, microphone released", async () => {
    const { onTranscribe } = setup({ initialDraft: "draft" });
    await record();
    await click(screen.getByRole("button", { name: "Discard" }));
    expect(box()).toHaveValue("draft");
    expect(onTranscribe).not.toHaveBeenCalled();
    expect(tracks[0]!.stop).toHaveBeenCalled();
    expect(recorders[0]!.state).toBe("inactive");
    // And another can begin.
    await record();
    await stop();
    expect(box()).toHaveValue("draft bonjour le monde");
  });

  it("discarding while the server transcribes cancels the request", async () => {
    let signal: AbortSignal | undefined;
    setup({
      onTranscribe: (_samples, given) => {
        signal = given;
        return new Promise(() => {});
      },
    });
    await record();
    await stop();
    await click(screen.getByRole("button", { name: "Discard" }));
    expect(signal!.aborted).toBe(true);
    expect(microphone()).toBeEnabled();
  });

  // openlore: scenario=AProjectSwitchKeepsTheTextWithItsProject spec=voice-dictation
  it("AProjectSwitchKeepsTheTextWithItsProject: leaving drops the recording and its request", async () => {
    let answer = (_text: string) => {};
    let signal: AbortSignal | undefined;
    const onDraftChange = vi.fn();
    const { unmount } = setup({
      onDraftChange,
      onTranscribe: (_samples, given) => {
        signal = given;
        return new Promise<string>((resolve) => (answer = resolve));
      },
    });
    await record();
    await stop();
    unmount();
    expect(signal!.aborted).toBe(true);
    onDraftChange.mockClear();
    await act(async () => answer("late"));
    expect(onDraftChange).not.toHaveBeenCalled();
  });

  it("releases a microphone granted after the user has left", async () => {
    let grant = () => {};
    getUserMedia.mockImplementation(
      () =>
        new Promise((resolve) => {
          const track = { stop: vi.fn() };
          tracks.push(track);
          grant = () => resolve({ getTracks: () => [track] });
        }),
    );
    const { unmount } = setup();
    await record();
    unmount();
    await act(async () => grant());
    await settle();
    expect(tracks[0]!.stop).toHaveBeenCalled();
    expect(recorders).toHaveLength(0);
  });

  // openlore: scenario=SilenceInsertsNothing spec=voice-dictation
  it("SilenceInsertsNothing: nothing sent to be transcribed, and it is said", async () => {
    heard = 0.0005;
    const { onTranscribe } = setup({ initialDraft: "draft" });
    await record();
    await stop();
    expect(onTranscribe).not.toHaveBeenCalled();
    expect(box()).toHaveValue("draft");
    expect(screen.getByRole("status")).toHaveTextContent("No speech was heard.");
  });

  it("a double click starts one recording", async () => {
    setup();
    const button = microphone();
    fireEvent.click(button);
    fireEvent.click(button);
    await settle();
    expect(getUserMedia).toHaveBeenCalledTimes(1);
  });

  it("stops by itself at the server's limit", async () => {
    const { onTranscribe } = setup({ voice: { available: true, maxSeconds: 1 } });
    await record();
    await vi.waitFor(() => expect(onTranscribe).toHaveBeenCalledTimes(1), { timeout: 3000 });
  });

  it("a recording can be stopped while the connection is down", async () => {
    const { rerenderWith } = setup();
    await record();
    rerenderWith({ connected: false });
    expect(screen.getByRole("button", { name: "Stop and transcribe" })).toBeEnabled();
  });
});

describe("why dictation cannot start", () => {
  // openlore: scenario=VoiceIsOffByDefault spec=voice-dictation
  it("VoiceIsOffByDefault: no button when the server says nothing of voice", () => {
    setup({ voice: undefined });
    expect(screen.queryByRole("button", { name: "Dictate" })).toBeNull();
  });

  // openlore: scenario=APageWithoutASecureContext spec=voice-dictation
  it("APageWithoutASecureContext: unavailable, and says the microphone needs HTTPS", async () => {
    vi.stubGlobal("isSecureContext", false);
    setup();
    expect(microphone()).toHaveAttribute("aria-disabled", "true");
    expect(microphone().title).toMatch(/needs HTTPS/);
    await record();
    expect(screen.getByRole("status")).toHaveTextContent(/needs HTTPS/);
    expect(getUserMedia).not.toHaveBeenCalled();
  });

  // openlore: scenario=ThePermissionIsRefused spec=voice-dictation
  it("ThePermissionIsRefused: said, and the draft stays editable", async () => {
    getUserMedia.mockRejectedValue(new DOMException("no", "NotAllowedError"));
    setup();
    await record();
    expect(screen.getByRole("status")).toHaveTextContent("The microphone was refused.");
    fireEvent.change(box(), { target: { value: "still here" } });
    expect(box()).toHaveValue("still here");
    expect(microphone()).toBeEnabled();
  });

  it.each([
    ["no microphone", () => getUserMedia.mockRejectedValue(new DOMException("", "NotFoundError")), "No microphone was found."],
    ["a microphone in use elsewhere", () => getUserMedia.mockRejectedValue(new DOMException("", "NotReadableError")), /another application may be using it/],
    ["a browser without recording", () => vi.stubGlobal("MediaRecorder", undefined), "This browser cannot record from a microphone."],
    ["a recorder that does not start", () => vi.spyOn(FakeRecorder.prototype, "start").mockImplementationOnce(() => { throw new Error("no codec"); }), "This browser could not record from the microphone."],
  ])("%s: said, the microphone released, and the draft stays editable", async (_case, arrange, message) => {
    arrange();
    const { onTranscribe } = setup();
    await record();
    expect(screen.getByRole("status")).toHaveTextContent(message);
    for (const track of tracks) expect(track.stop).toHaveBeenCalled();
    expect(onTranscribe).not.toHaveBeenCalled();
    fireEvent.change(box(), { target: { value: "typed instead" } });
    expect(box().value).toBe("typed instead");
    expect(screen.queryByRole("button", { name: "Stop and transcribe" })).toBeNull();
  });

  it("a recording the browser cannot read back is said, and not sent", async () => {
    vi.spyOn(FakeAudioContext.prototype, "decodeAudioData").mockRejectedValueOnce(new Error("bad data"));
    const { onTranscribe } = setup();
    await record();
    await stop();
    expect(screen.getByRole("status")).toHaveTextContent("The recording could not be read.");
    expect(onTranscribe).not.toHaveBeenCalled();
  });

  // openlore: scenario=TheHostIsNamed spec=voice-dictation
  it("TheHostIsNamed: on the button before recording, and beside the recording for a touch screen", async () => {
    const { rerenderWith } = setup({ voice: { available: true, maxSeconds: 120, server: "ai.example.com" } });
    expect(microphone()).toHaveAccessibleDescription("Dictate. The recording is sent to ai.example.com");
    expect(screen.queryByText("for ai.example.com")).toBeNull();
    await record();
    expect(screen.getByText("for ai.example.com")).toBeVisible();
    await click(screen.getByRole("button", { name: "Discard" }));
    // Transcribed where pi-outpost runs: no host to name.
    rerenderWith({ voice: { available: true, maxSeconds: 120 } });
    expect(microphone().title).toBe("Dictate");
  });

  it("shows the server's reason when it cannot transcribe", async () => {
    setup({ voice: { available: false, reason: "The speech model is missing" } });
    await record();
    expect(screen.getByRole("status")).toHaveTextContent("The speech model is missing");
    expect(getUserMedia).not.toHaveBeenCalled();
  });
});

describe("samples and text", () => {
  it("mixes channels, clips, and cuts at the limit", async () => {
    const pcm = toPcm([new Float32Array(20_000).fill(1), new Float32Array(20_000).fill(0)], 1)!;
    expect(pcm.size).toBe(32_000);
    const bytes = await new Promise<ArrayBuffer>((resolve) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result as ArrayBuffer);
      reader.readAsArrayBuffer(pcm);
    });
    expect(new DataView(bytes).getInt16(0, true)).toBe(Math.round(0.5 * 32767));
  });

  it("one short word in a long silence is speech", () => {
    const quiet = new Float32Array(160_000);
    quiet.fill(0.05, 80_000, 82_000);
    expect(toPcm([quiet], 60)).toBeDefined();
  });

  it.each([
    ["", 0, "said"],
    ["a b", 2, "a said b"],
    ["a b", 1, "a said b"],
    ["fin.", 3, "fin said."],
  ])("spaces %j at %i as %j", (text, at, expected) => {
    expect(insertDictation(text, at, "said").text).toBe(expected);
  });

  it("says so when the server cannot be reached, or a proxy answers in its place", async () => {
    const send = () => transcribe("http://server", null, new Blob(["x"]), new AbortController().signal);
    const fetched = vi.fn().mockRejectedValueOnce(new TypeError("fetch failed")).mockImplementation(async () => new Response("<html>Bad gateway</html>", { status: 502 }));
    vi.stubGlobal("fetch", fetched);
    await expect(send()).rejects.toThrow("The server could not be reached");
    await expect(send()).rejects.toThrow("The server answered 502");
    expect(fetched.mock.calls[0]![1].headers).not.toHaveProperty("Authorization");
  });

  it("sends the token in the header, and gives the server's own message on a refusal", async () => {
    const fetchMock = vi.fn(async () => new Response(JSON.stringify({ message: "Recordings are limited to 2 seconds." }), { status: 413 }));
    vi.stubGlobal("fetch", fetchMock);
    await expect(transcribe("https://pi.example", "secret", new Blob(["x"]), new AbortController().signal)).rejects.toThrow("Recordings are limited to 2 seconds.");
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("https://pi.example/transcribe");
    expect(init.headers).toMatchObject({ Authorization: "Bearer secret" });
  });
});
