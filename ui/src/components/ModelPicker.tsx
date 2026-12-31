import { useEffect, useId, useMemo, useRef, useState } from "react";
import type { ModelChoice } from "@pi-outpost/shared";
import { usePhoneLayer } from "../phoneLayers";
import { eventHitsNode } from "../util/clickOutside";
import { readFavoriteModels, writeFavoriteModels } from "../util/favoriteModels";
import { groupModels, modelKey } from "../util/modelSearch";

interface ModelPickerProps {
  /** `provider/id`, as the server reports it — listed or not. */
  model: string;
  models: ModelChoice[];
  disabled: boolean;
  compact?: boolean;
  onSetModel: (provider: string, id: string) => void;
}

/**
 * The model's name, opening the list of models with a search field: a provider such as
 * OpenRouter lists hundreds, and a native select only finds one by the start of its name.
 *
 * The list opens upwards from the composer, so the field is under it: at the top, it would move
 * at each key as the list shrinks. The panel is placed against the bar (its nearest positioned
 * ancestor), not the button, so it never exceeds the conversation's column.
 *
 * Favorites come first, a star taking its row there at once.
 */
export function ModelPicker({ model, models, disabled, compact = false, onSetModel }: ModelPickerProps) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [active, setActive] = useState<string | null>(null);
  const [favorites, setFavorites] = useState<string[]>([]);
  /** The active row is brought into view when it was moved to, not when a star reorders the list under a reader. */
  const follow = useRef(false);
  const root = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const id = useId();

  const groups = useMemo(() => (open ? groupModels(models, query, new Set(favorites)) : []), [open, models, query, favorites]);
  const matches = useMemo(() => groups.flatMap((group) => group.models), [groups]);
  // The models can change while the list is open: an active one that left falls back to the first.
  const activeIndex = Math.max(0, matches.findIndex((choice) => modelKey(choice) === active));
  const shown = open && !disabled;

  const close = () => setOpen(false);
  usePhoneLayer(shown, close);

  // A turn that starts closes the list for good, rather than hiding it until the turn ends.
  useEffect(() => {
    if (disabled) setOpen(false);
  }, [disabled]);

  useEffect(() => {
    if (!shown) return;
    function onMouseDown(event: MouseEvent) {
      if (root.current && !eventHitsNode(event, root.current)) setOpen(false);
    }
    function onKeyDown(event: KeyboardEvent) {
      if (event.key !== "Escape") return;
      event.preventDefault();
      setOpen(false);
      button.current?.focus();
    }
    document.addEventListener("mousedown", onMouseDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("mousedown", onMouseDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [shown]);

  // Not scrollIntoView: it would also scroll the page that embeds the widget.
  useEffect(() => {
    const box = list.current;
    const row = box?.querySelector<HTMLElement>('[data-active="true"]');
    if (!shown || !box || !row || !follow.current) return;
    follow.current = false;
    if (row.offsetTop < box.scrollTop) box.scrollTop = row.offsetTop;
    else if (row.offsetTop + row.offsetHeight > box.scrollTop + box.clientHeight) box.scrollTop = row.offsetTop + row.offsetHeight - box.clientHeight;
  }, [shown, activeIndex, matches]);

  const toggle = () => {
    if (!open) {
      setFavorites(readFavoriteModels());
      follow.current = true;
      setQuery("");
      setActive(model);
    }
    setOpen(!open);
  };

  const choose = (choice: ModelChoice) => {
    setOpen(false);
    button.current?.focus();
    if (modelKey(choice) !== model) onSetModel(choice.provider, choice.id);
  };

  const toggleFavorite = (choice: ModelChoice) => {
    const key = modelKey(choice);
    // Read again: another tab may have changed them since this list was opened.
    const others = readFavoriteModels().filter((entry) => entry !== key);
    const next = favorites.includes(key) ? others : [...others, key];
    setFavorites(next);
    writeFavoriteModels(next);
  };

  const onFieldKeyDown = (event: React.KeyboardEvent) => {
    if (event.nativeEvent.isComposing) return;
    if (event.key === "Tab") return close();
    if (event.key === "Enter") {
      event.preventDefault();
      const choice = matches[activeIndex];
      if (choice && event.altKey) {
        follow.current = true;
        setActive(modelKey(choice));
        toggleFavorite(choice);
      } else if (choice) choose(choice);
      return;
    }
    const step = event.key === "ArrowDown" ? 1 : event.key === "ArrowUp" ? -1 : 0;
    if (step === 0 || matches.length === 0) return;
    event.preventDefault();
    follow.current = true;
    setActive(modelKey(matches[(activeIndex + step + matches.length) % matches.length]));
  };

  const listed = models.find((choice) => modelKey(choice) === model);

  return (
    <div ref={root} className={compact ? "min-w-0 flex-1" : "min-w-0"}>
      <button
        ref={button}
        type="button"
        onClick={toggle}
        disabled={disabled}
        title={model}
        aria-label={`Model: ${model}`}
        aria-haspopup="dialog"
        aria-expanded={shown}
        className={`flex min-w-0 items-center gap-1.5 rounded-md border ${compact ? "w-full bg-transparent font-sans" : "max-w-64 border-zinc-300 bg-white font-mono text-xs dark:border-zinc-800 dark:bg-zinc-900"} px-2 py-1 text-zinc-700 hover:border-zinc-400 disabled:opacity-50 dark:text-zinc-300 dark:hover:border-zinc-600`}
      >
        {/* On a phone the provider, before the name, takes the width the name needs. */}
        <span className="truncate">{compact && listed ? listed.id : model}</span>
        <span aria-hidden className="shrink-0 text-zinc-400">▾</span>
      </button>
      {shown && (
        <div
          role="dialog"
          aria-label="Choose a model"
          className="absolute bottom-full left-0 z-20 mb-1 flex w-full max-w-lg flex-col rounded-lg border border-zinc-200 bg-white shadow-xl dark:border-zinc-700 dark:bg-zinc-900"
        >
          <div ref={list} id={`${id}-list`} role="grid" aria-label="Models" className="relative max-h-[min(20rem,45vh)] overflow-y-auto overscroll-contain p-1">
            {groups.map((group) => (
              <div key={`${group.favorites}:${group.label}`} role="rowgroup" aria-label={group.label}>
                <div aria-hidden className="px-2 pb-0.5 pt-2 text-xs text-zinc-500 dark:text-zinc-400">
                  {group.label}
                </div>
                {group.models.map((choice) => {
                  const key = modelKey(choice);
                  const index = matches.indexOf(choice);
                  const starred = favorites.includes(key);
                  return (
                    <div
                      key={key}
                      role="row"
                      data-active={index === activeIndex}
                      // Keeps the focus in the field.
                      onMouseDown={(event) => event.preventDefault()}
                      className={`flex items-center rounded ${compact ? "text-sm" : "text-xs"} text-zinc-700 dark:text-zinc-200 ${index === activeIndex ? "bg-zinc-100 dark:bg-zinc-800" : "hover:bg-zinc-50 dark:hover:bg-zinc-800/50"}`}
                    >
                      <div
                        id={`${id}-${index}`}
                        role="gridcell"
                        aria-label={key}
                        aria-selected={key === model}
                        title={choice.name}
                        onClick={() => choose(choice)}
                        className={`flex min-w-0 flex-1 cursor-pointer items-baseline gap-2 px-2 ${compact ? "py-2" : "py-1"}`}
                      >
                        <span aria-hidden className="w-3 shrink-0">{key === model ? "✓" : ""}</span>
                        {/* Among the favorites the provider is no longer the heading. */}
                        <span className="min-w-0 break-all font-mono">{group.favorites ? key : choice.id}</span>
                      </div>
                      <div role="gridcell" className="shrink-0">
                        <button
                          type="button"
                          // The list can hold hundreds: Tab leaves it, and Alt+Enter is the keyboard's star.
                          tabIndex={-1}
                          aria-pressed={starred}
                          aria-label={`Favorite: ${key}`}
                          title={starred ? "Remove from favorites (Alt+Enter)" : "Add to favorites (Alt+Enter)"}
                          onClick={(event) => {
                            // The row has left: a double click's second one is on another model's star.
                            if (event.detail < 2) toggleFavorite(choice);
                          }}
                          className={`rounded ${compact ? "px-3 py-2" : "px-2 py-1"} leading-none ${starred ? "text-amber-600 dark:text-amber-400" : "text-zinc-500 hover:text-amber-600 dark:text-zinc-400 dark:hover:text-amber-400"}`}
                        >
                          <span aria-hidden>{starred ? "★" : "☆"}</span>
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            ))}
          </div>
          <div className="flex items-center gap-2 border-t border-zinc-200 p-2 dark:border-zinc-700">
            <input
              type="search"
              role="combobox"
              // On a phone the keyboard would cover the list before it is seen.
              autoFocus={!compact}
              value={query}
              onChange={(event) => {
                follow.current = true;
                setQuery(event.target.value);
                setActive(null);
              }}
              onKeyDown={onFieldKeyDown}
              placeholder="Search models, e.g. free"
              aria-label="Search models"
              aria-expanded
              aria-haspopup="grid"
              aria-controls={`${id}-list`}
              aria-activedescendant={matches.length > 0 ? `${id}-${activeIndex}` : undefined}
              autoComplete="off"
              spellCheck={false}
              className={`min-w-0 flex-1 rounded-md border border-zinc-300 bg-white px-2 py-1 ${compact ? "text-base" : "text-xs"} text-zinc-700 outline-none focus:border-zinc-500 dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-200`}
            />
            <span role="status" className="shrink-0 text-xs text-zinc-500 dark:text-zinc-400">
              {matches.length === 0 ? "No model matches" : query.trim() ? `${matches.length} of ${models.length}` : `${models.length}`}
            </span>
          </div>
        </div>
      )}
    </div>
  );
}
