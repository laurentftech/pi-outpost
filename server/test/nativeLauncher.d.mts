export function fakeLauncher(): Promise<{
  env: Record<string, string | undefined>;
  opened(): Promise<string[] | undefined>;
}>;
