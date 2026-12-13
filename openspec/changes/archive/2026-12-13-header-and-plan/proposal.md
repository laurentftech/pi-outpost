# Header and plan

## Why

The header carried twelve controls of equal weight, in no order a reader could guess, with two ways
to name things: words for some, symbols for others. Nothing separated what is used every minute from
what is used once a week.

The plan and its result were two panels. "Outcome" repeated the plan's tasks, then added the checks
and the changed files, so a reader went from one to the other to answer one question: what did the
agent set out to do, and what came of it? A floating chip over the conversation opened one, a header
button the other.

## What Changes

- The header is grouped: where the agent works on the left; the conversation, the panels, then the
  settings and the connection on the right.
- One **⋯** menu holds the conversation's less frequent actions at every width, under the names the
  phone layout gives them: go back to an earlier point, choose what is shown, export, change the theme.
- The Work Plan panel holds the plan, its checks and the changed files. The Outcome panel, its header
  button and the floating plan chip are gone.
- A **Plan** button in the header opens that panel, with or without a plan, and shows the plan's
  progress, its tasks on hover and whether it is ready for review.
- On a phone the Plan tab shows the same panel.

## Capabilities

### Modified Capabilities

- `components`: the header groups its controls and keeps secondary actions in one menu
- `work-plan`: the plan's control lives in the header, and its panel shows why a task stopped
- `workspace-outcome`: the result is shown in the plan's panel
- `terminal`: the header control has a new look

## Impact

- `ui/src/components/`: `Header`, `HeaderMore`, `PlanButton`, `WorkPlanPanel`, `OutcomeSections`,
  `PhoneShell`; `ui/src/App.tsx`
- No change to the server, the protocol or the data
