# Scenario coverage

Scenario inventory: `rg '^#### Scenario:' openspec/changes/header-and-plan/`.

## components

| Scenario | Status | Evidence |
| --- | --- | --- |
| EveryWideSurfaceReads | covered | `e2e/accessibility.spec.ts`: axe over each screen in each theme; the paler read-only files: `ui/src/components/FileTree.test.tsx` |
| EveryIconHasAName | covered | `ui/src/components/Header.test.tsx`, same name: accessible name and title of every control |
| SecondaryActionsWaitInOneMenu | covered | `ui/src/components/Header.test.tsx`, same name: the entries, a choice and the way back; the tree, the filters and the export through it: `ui/src/App.test.tsx`, `ui/src/App.history.test.tsx`, `e2e/html-export-reasoning.spec.ts` |
| TheClosedMenuSaysWhatIsHidden | covered | `ui/src/components/Header.test.tsx`, same name |
| MoreActionsFromTheKeyboard | covered | `ui/src/components/Header.test.tsx`, same name |

## work-plan

| Scenario | Status | Evidence |
| --- | --- | --- |
| Readable overview | covered | `ui/src/components/WorkPlanPanel.test.tsx` ("shows hierarchy, distinct states, focus, and aggregate progress") |
| Preview a collapsed plan | covered | `ui/src/components/Header.test.tsx`, same name; real hover, Escape and opening: `e2e/work-plan.spec.ts` ("agent-owned Work Plan survives reload…") |
| Toggle the panel from the header | covered | `ui/src/components/Header.test.tsx`, same name; `ui/src/App.test.tsx` ("One panel for the plan and what came of it") |
| See why a task stopped without opening it | covered | `ui/src/components/WorkPlanPanel.test.tsx`, same name |
| Reach the plan behind an open file | covered | `e2e/work-plan.spec.ts`, same name |
| Navigate a resource | covered | `ui/src/components/WorkPlanPanel.test.tsx` ("inspects details and navigates known workspace resources"); `e2e/work-plan.spec.ts` opens the file |

## workspace-outcome

| Scenario | Status | Evidence |
| --- | --- | --- |
| One panel for the plan and what came of it | covered | `ui/src/App.test.tsx`, same name: one panel, requested only while shown; `ui/src/components/WorkPlanPanel.test.tsx`: each task once; `e2e/outcome.spec.ts` against two repositories |
| Review without a plan | covered | `ui/src/components/WorkPlanPanel.test.tsx` and `ui/src/App.test.tsx`, same name; `e2e/outcome.spec.ts` ("switching project drops the previous Outcome…") |
| Review readiness shows on the plan | covered | `ui/src/components/Header.test.tsx`, same name; on a phone: `ui/src/App.test.tsx` ("shows the plan's progress and how many other projects need the user") |
| Open a task from Outcome | covered | `ui/src/components/WorkPlanPanel.test.tsx` ("inspects details and navigates known workspace resources"); `e2e/outcome.spec.ts` ("Outcome entries open the source they name") |
| Open a changed file from Outcome | covered | `ui/src/components/WorkPlanPanel.test.tsx` ("routes typed targets…"); `ui/src/App.test.tsx` ("routes changed files through the existing diff-opening path"); `e2e/outcome.spec.ts` |
| Unsupported evidence reference remains legible | covered | `ui/src/components/WorkPlanPanel.test.tsx` ("routes typed targets and leaves unsupported references as text"); `e2e/outcome.spec.ts` |

## terminal

| Scenario | Status | Evidence |
| --- | --- | --- |
| Header button and keyboard shortcut toggle | covered | `e2e/terminal.spec.ts`: the header button, then Ctrl+`, open and minimise it |
| Multi-tab management and inline renaming | covered | `ui/src/components/TerminalPanel.test.tsx` |
| PWD synchronization to workspace root | covered | `ui/src/App.test.tsx` ("toggles terminal panel and repoints workspace root") |
