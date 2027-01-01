# Scenario coverage — model-search

| Scenario | Status | Evidence |
| --- | --- | --- |
| SearchFindsAWordAnywhere | covered | `ui/src/components/ModelPicker.test.tsx` — SearchFindsAWordAnywhere: in the id's end or in the name, in any case; `e2e/model-search.spec.ts` — SearchFindsAWordAnywhere, KeyboardChoosesAModel, FavoritesComeFirst (300 models) |
| EveryWordMustMatch | covered | `ui/src/components/ModelPicker.test.tsx` — EveryWordMustMatch: in any order, and says when nothing does |
| KeyboardChoosesAModel | covered | `ui/src/components/ModelPicker.test.tsx` — KeyboardChoosesAModel: the field has the focus, arrows move, Enter chooses; `e2e/model-search.spec.ts` — SearchFindsAWordAnywhere, KeyboardChoosesAModel, FavoritesComeFirst |
| ClosingKeepsTheModel | covered | `ui/src/components/ModelPicker.test.tsx` — ClosingKeepsTheModel: Escape, a click elsewhere, or the model already in use |
| ATurnClosesTheList | covered | `ui/src/components/ModelPicker.test.tsx` — ATurnClosesTheList: and its end does not reopen it; `e2e/model-search.spec.ts` — ATurnClosesTheList (a turn started from another page) |
| TheListFitsAPhone | covered | `e2e/model-search.spec.ts` — TheListFitsAPhone: within the screen, the field focused only when touched |
| FavoritesComeFirst | covered | `ui/src/components/ModelPicker.test.tsx` — FavoritesComeFirst: in their own group at once, once each, still there on another opening; `e2e/model-search.spec.ts` — SearchFindsAWordAnywhere, KeyboardChoosesAModel, FavoritesComeFirst (after a reload) |
| AFavoriteIsRemoved | covered | `ui/src/components/ModelPicker.test.tsx` — AFavoriteIsRemoved: the star again, and its group goes with the last one |
| ADoubleClickMarksOneModel | covered | `ui/src/components/ModelPicker.test.tsx` — ADoubleClickMarksOneModel: its second click falls on the row that took the place; `e2e/model-search.spec.ts` — SearchFindsAWordAnywhere, KeyboardChoosesAModel, FavoritesComeFirst (a real double click) |
| FavoritesFromTheKeyboard | covered | `ui/src/components/ModelPicker.test.tsx` — FavoritesFromTheKeyboard: Alt+Enter stars the active model and leaves the list open; `e2e/model-search.spec.ts` — SearchFindsAWordAnywhere, KeyboardChoosesAModel, FavoritesComeFirst |
| AnUnavailableFavoriteIsKept | covered | `ui/src/components/ModelPicker.test.tsx` — AnUnavailableFavoriteIsKept: not shown, and not lost when another is starred |
