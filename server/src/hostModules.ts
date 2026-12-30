/**
 * pi's packages as the program holds them, by the names pi lends them to extensions under. Only an executable's bundle
 * has them: its build puts the SDK's own map here (`server/scripts/sea-inline-assets.mjs`). Elsewhere there is nothing to lend.
 */
export const loadHostModules = async (): Promise<Record<string, object> | undefined> => undefined;
