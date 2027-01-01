/**
 * What the agent has of its browser: three tools, loaded on demand (`documentTools.ts`), and what the
 * user did on the page, which goes with their next message.
 */
import { Type } from "typebox";
import type { ExtensionAPI, ToolDefinition } from "@earendil-works/pi-coding-agent";
import { windowSize, type AgentBrowser, type Step } from "./agentBrowser.ts";
import { BROWSER_ACT_TOOL, BROWSER_LOOK_TOOL, BROWSER_OPEN_TOOL } from "./documentToolNames.ts";

type Content = { type: "text"; text: string } | { type: "image"; data: string; mimeType: string };

export function createBrowserToolDefinitions(browser: AgentBrowser): ToolDefinition[] {
  const answer = async (text: string, screenshot: boolean | undefined, ctx: unknown) => {
    const seesPictures = (ctx as { model?: { input?: string[] } } | undefined)?.model?.input?.includes("image") ?? false;
    const content: Content[] = [{ type: "text", text: screenshot && !seesPictures ? `${text}\n\nNo screenshot was given: the model in use reads no pictures.` : text }];
    if (screenshot && seesPictures) content.push({ type: "image", data: await browser.screenshot(), mimeType: "image/jpeg" });
    return { content, details: {} };
  };
  const screenshot = Type.Optional(Type.Boolean({ description: "Also return a screenshot: for how it looks. The text is enough for what it says and does." }));
  return [
    {
      name: BROWSER_OPEN_TOOL,
      label: "Open a page",
      promptSnippet: "Open an HTML file or a local development server in a real browser, to see and test it",
      promptGuidelines: [
        "After you write or change a web page, open it with browser_open and use it with browser_act before saying that it works. Never say that you tested a page you did not open.",
      ],
      description:
        "Open a page of the project in a browser you control, to see and test what you built: an HTML file, or a development server running on this machine (http://localhost:5173). The user is asked first, watches the page live, and can click and type on it too: you are told what they did. Returns the page as text with a ref for each control, and its errors. The page has no internet: libraries come from the project.",
      parameters: Type.Object({
        target: Type.String({ description: "An HTML file of the project, or an http://localhost address" }),
        reason: Type.String({ description: "What you want to check, in one short sentence shown to the user" }),
        width: Type.Optional(Type.Number({ description: "Window width, 1000 by default" })),
        height: Type.Optional(Type.Number({ description: "Window height, 700 by default" })),
        screenshot,
      }),
      executionMode: "sequential",
      execute: async (_id, params, signal, _update, ctx) => {
        const asked = params as { target: string; reason: string; width?: number; height?: number; screenshot?: boolean };
        const size = { width: windowSize(asked.width ?? 1000), height: windowSize(asked.height ?? 700) };
        return answer(await browser.open(asked.target, size, asked.reason, signal), asked.screenshot, ctx);
      },
    },
    {
      name: BROWSER_ACT_TOOL,
      label: "Use the page",
      promptSnippet: "Click, type and press keys on the open page",
      description:
        "Do things on the open page, in order, stopping at the first that fails: click, right_click (ref, or x and y), type (text into ref, replacing what it held; in a list, the option to choose), key (key: Enter, Escape, ArrowDown, a, Ctrl+z…), scroll (amount in pixels), wait (amount in ms), resize (x by y), reload (after you changed the files). Group steps in one call. Returns the page after them.",
      parameters: Type.Object({
        steps: Type.Array(
          Type.Object({
            action: Type.String({ description: "click, right_click, type, key, scroll, wait, resize or reload" }),
            ref: Type.Optional(Type.String({ description: "A ref of the last answer, such as e12" })),
            x: Type.Optional(Type.Number()),
            y: Type.Optional(Type.Number()),
            text: Type.Optional(Type.String()),
            key: Type.Optional(Type.String()),
            amount: Type.Optional(Type.Number()),
          }),
          { minItems: 1, maxItems: 40 },
        ),
        screenshot,
      }),
      executionMode: "sequential",
      execute: async (_id, params, signal, _update, ctx) => {
        const asked = params as { steps: Step[]; screenshot?: boolean };
        return answer(await browser.act(asked.steps, signal), asked.screenshot, ctx);
      },
    },
    {
      name: BROWSER_LOOK_TOOL,
      label: "Look at the page",
      promptSnippet: "Read the open page, with a screenshot if needed",
      description: "The open page as it is now, with what the user did on it since your last look. Use it before answering when the user talks about the page.",
      parameters: Type.Object({ screenshot }),
      executionMode: "sequential",
      execute: async (_id, params, signal, _update, ctx) => answer(await browser.look(signal), (params as { screenshot?: boolean }).screenshot, ctx),
    },
  ] as ToolDefinition[];
}

/** What the user did on the page goes with their message, out of the conversation shown. */
export const createBrowserHandExtension = (browser: AgentBrowser) => (pi: ExtensionAPI) => {
  pi.on("before_agent_start", async () => {
    const seen = await browser.sinceLastLook();
    return seen === undefined ? undefined : { message: { customType: "browser-hand", content: `The page open in your browser, which the user has just used.\n\n${seen}`, display: false } };
  });
};
