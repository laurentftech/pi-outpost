import { createContext, useContext } from "react";

/** What the application lends an extension app's card: its extension, and the composer's draft. */
export interface ExtensionAppAccess {
  open: (id: string) => Promise<string>;
  call: (id: string, toolCallId: string, name: string, args: Record<string, unknown>) => Promise<unknown>;
  /** New data for the app's page drawn for `toolCallId`; returns how to stop listening. */
  onData: (id: string, toolCallId: string, listener: (data: Record<string, unknown>) => void) => () => void;
  /** Add text after the draft in the composer. Never sends it. */
  draft: (text: string) => void;
}

/** Null outside the application: a card there shows the tool's text. */
export const ExtensionAppContext = createContext<ExtensionAppAccess | null>(null);

export const useExtensionApps = () => useContext(ExtensionAppContext);
