const STORAGE_KEY = "pi-outpost:favorite-models";

/** The favorites when the browser refuses to store them: they last as long as the page. */
let unstored: string[] | null = null;

/** The favorite models, as `provider/id`, kept in this browser. Whatever cannot be read is no favorite. */
export function readFavoriteModels(): string[] {
  if (unstored) return unstored;
  try {
    const stored: unknown = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "[]");
    return Array.isArray(stored) ? stored.filter((entry) => typeof entry === "string") : [];
  } catch {
    return [];
  }
}

export function writeFavoriteModels(favorites: string[]): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(favorites));
    unstored = null;
  } catch {
    unstored = favorites;
  }
}
