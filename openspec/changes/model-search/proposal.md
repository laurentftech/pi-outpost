## Why

A provider such as OpenRouter lists hundreds of models. The model selector is a native select, which finds an entry only by the
start of its name: looking for the models marked `:free` means reading the whole list, each time.

## What Changes

- The model's name opens a list with a search field. Every word typed must be in the provider, the id or the name of the model,
  in any order.
- A model can be marked as a favorite. The favorites are the first group of the list. They are kept in the browser, as the other
  display preferences are.
- The keyboard does it all: arrows, `Enter`, `Alt+Enter` for the star, `Escape`.
- On a phone the same list replaces the system's picker; the field takes the focus only when touched.

## Not in this change

- Favorites shared between browsers, which would need the server to keep them.
- Prices, context sizes or other filters: the server does not send them.

## Impact

- New: `ui/src/components/ModelPicker.tsx`, `ui/src/util/modelSearch.ts`, `ui/src/util/favoriteModels.ts`; `ModelBar.tsx` uses
  them. No protocol or server change.
