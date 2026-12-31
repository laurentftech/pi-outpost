import type { ModelChoice } from "@pi-outpost/shared";

export interface ModelGroup {
  /** The provider, or `Favorites`. */
  label: string;
  favorites: boolean;
  models: ModelChoice[];
}

export const modelKey = (choice: ModelChoice) => `${choice.provider}/${choice.id}`;

/**
 * The models holding every word of the query, in any order and case, in their provider, id or
 * display name. The favorites come first, in a group of their own; the others are grouped by
 * provider, providers and models in the order they came. A model is in one group only.
 */
export function groupModels(models: ModelChoice[], query: string, favorites: ReadonlySet<string>): ModelGroup[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  const favorite: ModelGroup = { label: "Favorites", favorites: true, models: [] };
  const byProvider = new Map<string, ModelGroup>();
  for (const choice of models) {
    const text = `${modelKey(choice)} ${choice.name}`.toLowerCase();
    if (!words.every((word) => text.includes(word))) continue;
    if (favorites.has(modelKey(choice))) {
      favorite.models.push(choice);
      continue;
    }
    const group = byProvider.get(choice.provider);
    if (group) group.models.push(choice);
    else byProvider.set(choice.provider, { label: choice.provider, favorites: false, models: [choice] });
  }
  return [...(favorite.models.length > 0 ? [favorite] : []), ...byProvider.values()];
}
