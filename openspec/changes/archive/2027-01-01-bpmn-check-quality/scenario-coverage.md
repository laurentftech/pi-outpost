# Scenario coverage

| Scenario | Coverage | Assertion evidence |
| --- | --- | --- |
| ShapesOnOneAnotherAreErrors | covered | `server/test/bpmn.test.ts` — `ShapesOnOneAnotherAreErrors` requires exactly one error for an overlap and for a shared border, with both ids and extents, and none one unit apart or in another row. |
| NestedShapesAreNotOverlaps | covered | `server/test/bpmn.test.ts` — two `NestedShapesAreNotOverlaps` cases: pool, lane, expanded sub-process and boundary event give no error; the same overlap is ignored in a collapsed sub-process and reported in an expanded one. |
| DetachedArrowsAreErrors | covered | `server/test/bpmn.test.ts` — `DetachedArrowsAreErrors` checks zero length, a detached start and a detached end with their distances, and accepts border, rounded and centre docking; a second case refuses the empty corner of a gateway and an event and accepts the middle of their sides. |
| ArrowsAcrossTheirOwnShapeAreErrors | covered | `server/test/bpmn.test.ts` — `ArrowsAcrossTheirOwnShapeAreErrors` requires one error for leaving by the far side and one for running along a side, and none for the facing side. |
| UndeclaredPrefixesAreErrors | covered | `server/test/bpmn.test.ts` — `UndeclaredPrefixesAreErrors` removes only the `xsi` declaration and requires one error giving it back; attribute values, comments and CDATA raise nothing. |
| MeaninglessDecisionsAreWarnings | covered | `server/test/bpmn.test.ts` — three `MeaninglessDecisionsAreWarnings` cases cover constant and real conditions, unnamed, default, parallel and nested branches, and a report that passes while listing its warnings. |
| ACleanCheckGivesThePicture | covered | `server/test/bpmn.test.ts` — `ACleanCheckGivesThePicture` compares the exact encoded line for relative and absolute paths, and requires none outside the workspace or with `drawnInReply: false`. `e2e/bpmn-viewer.spec.ts` — `TheAgentWritesChecksAndShowsBpmn` reads the line in the real tool result. |
