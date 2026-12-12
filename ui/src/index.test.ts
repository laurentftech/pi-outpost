import { describe, expect, it } from "vitest";
import * as ui from "./index";
import * as theme from "./theme/theme";

/** What `@pi-outpost/ui` hands the web app and the widget: each named value, defined. */
describe("@pi-outpost/ui's public entry", () => {
  it("exports every component, hook and utility it names, as the module that defines it", () => {
    const names = [
      "ThemeContext", "useThemeContext", "useTheme", "loadStoredTheme", "resolveSystemTheme", "storeTheme",
      "diffLines", "toSideBySide", "rowsWithContext", "withContext", "normalizeMathDelimiters", "getFormattedToolOutput",
      "isExternalRef", "isImageFile", "rawFileUrl", "resolveRelativeHref",
      "CopyButton", "CodeHighlight", "Mermaid", "RenderedHtml", "DiffBlock", "SplitDiffBlock",
      "UserMessage", "AssistantMessage", "ToolCard", "CustomMessageCard", "App", "useAgent",
      "addPathAttachment", "imagePreviewToAttachment", "removeAttachment", "replacePreviewAttachment", "textPreviewToAttachment",
      "filesToAttachments", "composePrompt", "mentionedPaths",
      "Composer", "ExtensionDialog", "ExtensionNotifications", "ExtensionWidgets", "FileViewer", "FileTree", "GitCommitView", "GitMenu",
      "Header", "ModelBar", "Onboarding", "SettingsMenu", "AgentResourceManager", "Sidebar", "TokenGate", "TreeMenu", "TerminalPanel", "WorkPlanPanel",
    ];
    for (const name of names) expect(ui[name as keyof typeof ui], name).toBeDefined();
    expect(Object.keys(ui).sort()).toEqual([...names].sort());
    expect(ui.storeTheme).toBe(theme.storeTheme);
  });
});
