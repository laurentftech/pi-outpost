import { ExtensionAppFrame } from "../components/ExtensionAppFrame";
import type { PresentationProps, ToolItem } from "./types";

export const extensionAppPresentation = {
  id: "extension-app",
  match: (item: ToolItem) => item.app !== undefined,
  stable: false,
  extensionOwned: true,
  startsExpanded: true,
  keptWhenFolded: true,
  showsRawReveal: true,
  Expanded: ({ item }: PresentationProps) => <ExtensionAppFrame item={item} />,
} as const;
