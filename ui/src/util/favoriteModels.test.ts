import { afterEach, describe, expect, it, vi } from "vitest";
import { readFavoriteModels, writeFavoriteModels } from "./favoriteModels";

const KEY = "pi-outpost:favorite-models";

afterEach(() => {
  vi.unstubAllGlobals();
  // Also forgets the favorites kept in memory by a refused write.
  writeFavoriteModels([]);
  localStorage.clear();
});

describe("favorite models", () => {
  it("has none before any is stored", () => {
    expect(readFavoriteModels()).toEqual([]);
  });

  it("reads back what was written, from the browser's storage", () => {
    writeFavoriteModels(["openai/gpt"]);
    expect(JSON.parse(localStorage.getItem(KEY)!)).toEqual(["openai/gpt"]);
    expect(readFavoriteModels()).toEqual(["openai/gpt"]);
  });

  it("takes nothing from a stored value that is not a list, and only the names from one that is", () => {
    localStorage.setItem(KEY, '{"openai/gpt":true}');
    expect(readFavoriteModels()).toEqual([]);
    localStorage.setItem(KEY, "{oops");
    expect(readFavoriteModels()).toEqual([]);
    localStorage.setItem(KEY, '["openai/gpt",3,null]');
    expect(readFavoriteModels()).toEqual(["openai/gpt"]);
  });

  it("keeps the favorites for the page when the browser refuses to store them, then stores them again", () => {
    const stored = localStorage;
    vi.stubGlobal("localStorage", {
      getItem: (key: string) => stored.getItem(key),
      setItem: () => {
        throw new DOMException("full", "QuotaExceededError");
      },
    });
    writeFavoriteModels(["openai/gpt"]);
    expect(localStorage.getItem(KEY)).toBeNull();
    expect(readFavoriteModels()).toEqual(["openai/gpt"]);
    vi.unstubAllGlobals();
    writeFavoriteModels(["mistral/codestral"]);
    expect(readFavoriteModels()).toEqual(["mistral/codestral"]);
    expect(localStorage.getItem(KEY)).toBe('["mistral/codestral"]');
  });
});
