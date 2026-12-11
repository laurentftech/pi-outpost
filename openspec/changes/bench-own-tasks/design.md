## Decisions

- **Add, not replace.** A team's tasks are a supplement to the shared suite, and the ranking is
  read against the whole suite. Selecting only one's own tasks is done with `--tasks` and a tag.
- **Refuse a duplicate id** rather than let one folder win: a result carries only the task id and
  its fingerprint, so a silent override would show the other task's results as outdated.
- **Warn, do not fail,** on results for unknown tasks: a results folder shared between teams may
  legitimately hold tasks one of them does not have.
- **Criteria stay in code.** The report's columns, the HTML panels and the comparability of
  rankings over time rely on one fixed list.
