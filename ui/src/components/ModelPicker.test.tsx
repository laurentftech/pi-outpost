import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, within } from "@testing-library/react";
import { ModelPicker } from "./ModelPicker";

const model = (provider: string, id: string, name = id) => ({ provider, id, name, reasoning: false });
const MODELS = [
  model("mistral", "codestral-latest", "Codestral"),
  model("openrouter", "google/gemma-4-31b-it:free", "Gemma 4 31B"),
  model("openrouter", "openai/gpt-oss-120b", "GPT OSS 120B"),
  model("openrouter", "z-ai/glm-4.6", "GLM (free trial)"),
];

function mount(overrides: Partial<React.ComponentProps<typeof ModelPicker>> = {}) {
  const props = { model: "mistral/codestral-latest", models: MODELS, disabled: false, onSetModel: vi.fn(), ...overrides };
  const view = render(<ModelPicker {...props} />);
  return { ...props, update: (next: Partial<typeof props>) => view.rerender(<ModelPicker {...props} {...next} />) };
}
const trigger = () => screen.getByRole("button", { name: /^Model: / });
const open = () => fireEvent.click(trigger());
const field = () => screen.getByRole("combobox", { name: "Search models" });
const search = (value: string) => fireEvent.change(field(), { target: { value } });
const press = (key: string, more = {}) => fireEvent.keyDown(field(), { key, ...more });
const star = (key: string) => screen.getByRole("button", { name: `Favorite: ${key}` });
const listed = () => screen.queryAllByRole("gridcell").map((cell) => cell.getAttribute("aria-label")).filter(Boolean);
const active = () => document.getElementById(field().getAttribute("aria-activedescendant")!)?.getAttribute("aria-label");

beforeEach(() => localStorage.clear());

describe("ModelPicker search", () => {
  it("SearchFindsAWordAnywhere: in the id's end or in the name, in any case", () => {
    mount();
    open();
    expect(listed()).toHaveLength(4);
    search("FREE");
    expect(listed()).toEqual(["openrouter/google/gemma-4-31b-it:free", "openrouter/z-ai/glm-4.6"]);
    expect(screen.getByRole("status")).toHaveTextContent("2 of 4");
  });

  it("EveryWordMustMatch: in any order, and says when nothing does", () => {
    mount();
    open();
    search("free gemma openrouter");
    expect(listed()).toEqual(["openrouter/google/gemma-4-31b-it:free"]);
    search("free codestral");
    expect(listed()).toEqual([]);
    expect(screen.getByRole("status")).toHaveTextContent("No model matches");
  });

  it("KeyboardChoosesAModel: the field has the focus, arrows move, Enter chooses", () => {
    const props = mount();
    open();
    expect(field()).toHaveFocus();
    expect(active()).toBe("mistral/codestral-latest");
    search("openrouter");
    press("ArrowDown");
    expect(active()).toBe("openrouter/openai/gpt-oss-120b");
    press("ArrowUp");
    press("ArrowUp");
    expect(active()).toBe("openrouter/z-ai/glm-4.6");
    press("Enter");
    expect(props.onSetModel).toHaveBeenCalledExactlyOnceWith("openrouter", "z-ai/glm-4.6");
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(trigger()).toHaveFocus();
  });

  it("ClosingKeepsTheModel: Escape, a click elsewhere, or the model already in use", () => {
    const props = mount();
    open();
    search("free");
    fireEvent.keyDown(document, { key: "Escape" });
    expect(screen.queryByRole("dialog")).toBeNull();
    open();
    expect(field()).toHaveValue("");
    fireEvent.mouseDown(document.body);
    expect(screen.queryByRole("dialog")).toBeNull();
    open();
    fireEvent.click(screen.getByRole("gridcell", { name: "mistral/codestral-latest" }));
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(props.onSetModel).not.toHaveBeenCalled();
  });

  it("ATurnClosesTheList: and its end does not reopen it", () => {
    const { update } = mount();
    open();
    update({ disabled: true });
    expect(screen.queryByRole("dialog")).toBeNull();
    update({ disabled: false });
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("follows a list of models that changes while it is open", () => {
    const { update } = mount();
    open();
    search("free");
    press("ArrowDown");
    update({ models: MODELS.slice(0, 2) });
    expect(listed()).toEqual(["openrouter/google/gemma-4-31b-it:free"]);
    expect(active()).toBe("openrouter/google/gemma-4-31b-it:free");
    update({ models: [] });
    press("ArrowDown");
    press("Enter");
    expect(screen.getByRole("status")).toHaveTextContent("No model matches");
  });
});

describe("ModelPicker favorites", () => {
  const GPT = "openrouter/openai/gpt-oss-120b";

  it("FavoritesComeFirst: in their own group at once, once each, still there on another opening", () => {
    const props = mount();
    open();
    expect(star(GPT)).toHaveAttribute("aria-pressed", "false");
    fireEvent.click(star(GPT));
    expect(star(GPT)).toHaveAttribute("aria-pressed", "true");
    expect(listed()[0]).toBe(GPT);
    expect(props.onSetModel).not.toHaveBeenCalled();
    open();
    open();
    expect(listed()[0]).toBe(GPT);
    expect(listed().filter((key) => key === GPT)).toHaveLength(1);
    expect(within(screen.getByRole("rowgroup", { name: "Favorites" })).getByText(GPT)).toBeTruthy();
  });

  it("AFavoriteIsRemoved: the star again, and its group goes with the last one", () => {
    localStorage.setItem("pi-outpost:favorite-models", JSON.stringify([GPT]));
    mount();
    open();
    fireEvent.click(star(GPT));
    expect(screen.queryByRole("rowgroup", { name: "Favorites" })).toBeNull();
    expect(listed()).toEqual(MODELS.map(({ provider, id }) => `${provider}/${id}`));
  });

  it("ADoubleClickMarksOneModel: its second click falls on the row that took the place", () => {
    mount();
    open();
    fireEvent.click(star(GPT), { detail: 1 });
    fireEvent.click(star("openrouter/z-ai/glm-4.6"), { detail: 2 });
    expect(star("openrouter/z-ai/glm-4.6")).toHaveAttribute("aria-pressed", "false");
  });

  it("FavoritesFromTheKeyboard: Alt+Enter stars the active model and leaves the list open", () => {
    const props = mount();
    open();
    search("gpt");
    press("Enter", { altKey: true });
    expect(star(GPT)).toHaveAttribute("aria-pressed", "true");
    expect(active()).toBe(GPT);
    expect(props.onSetModel).not.toHaveBeenCalled();
  });

  it("AnUnavailableFavoriteIsKept: not shown, and not lost when another is starred", () => {
    localStorage.setItem("pi-outpost:favorite-models", JSON.stringify(["gone/model"]));
    mount();
    open();
    expect(listed()).not.toContain("gone/model");
    fireEvent.click(star(GPT));
    expect(JSON.parse(localStorage.getItem("pi-outpost:favorite-models")!)).toEqual(["gone/model", GPT]);
  });

  it("keeps a favorite another tab added since the list was opened", () => {
    mount();
    open();
    localStorage.setItem("pi-outpost:favorite-models", JSON.stringify(["mistral/codestral-latest"]));
    fireEvent.click(star(GPT));
    expect(JSON.parse(localStorage.getItem("pi-outpost:favorite-models")!)).toEqual(["mistral/codestral-latest", GPT]);
  });

  it("opens with no favorite when what is stored is not a list", () => {
    localStorage.setItem("pi-outpost:favorite-models", "{oops");
    mount();
    open();
    expect(listed()).toHaveLength(4);
  });
});
