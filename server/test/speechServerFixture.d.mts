import type { IncomingHttpHeaders, IncomingMessage, ServerResponse } from "node:http";

export interface SeenRequest {
  method: string;
  url: string;
  headers: IncomingHttpHeaders;
  /** The client left before the answer. */
  closed: boolean;
  model?: string | null;
  language?: string | null;
  name?: string;
  wav?: Buffer;
}
export type Behaviour = (req: IncomingMessage, res: ServerResponse, seen: SeenRequest) => void;
export function startSpeechServer(options?: { port?: number; tls?: { key: Buffer; cert: Buffer }; behave?: Behaviour }): Promise<{
  host: string;
  port: number;
  url: string;
  requests: SeenRequest[];
  behave(next: Behaviour | undefined): void;
  stop(): Promise<void>;
}>;
