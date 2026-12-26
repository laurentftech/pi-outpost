export const CRASH: number;
export const HANG: number;
export const FAIL: number;
export function installFakeVoice(configHome: string, options?: { version?: string; model?: boolean }): Promise<{ dir: string; modelFile: string; log(): Promise<string[]> }>;
export function samples(value: number, seconds?: number): Buffer;
