## ADDED Requirements

### Requirement: BpmnCheckLayout

`bpmn_check` SHALL report as errors the layout defects a reader sees as broken, naming the elements and their positions, and SHALL NOT report shapes that share space by design.

#### Scenario: ShapesOnOneAnotherAreErrors
- **WHEN** two unrelated shapes of a plane overlap or touch
- **THEN** an error names both and the space each covers

#### Scenario: NestedShapesAreNotOverlaps
- **WHEN** shapes are in a pool, a lane or an expanded sub-process, are attached to a host, or belong to a collapsed sub-process
- **THEN** no overlap is reported between them and what holds them

#### Scenario: DetachedArrowsAreErrors
- **WHEN** a flow's edge has no length, or starts or ends away from the drawn outline of its source or target, the empty corner of a gateway or event included
- **THEN** an error names the flow, the end concerned, the distance and the points where it may attach

#### Scenario: ArrowsAcrossTheirOwnShapeAreErrors
- **WHEN** a flow's edge crosses its source or target, or runs along its side, instead of meeting it at one point
- **THEN** an error names the flow and the shape

### Requirement: BpmnCheckMeaning

`bpmn_check` SHALL report undeclared XML prefixes as errors and decisions that cannot be read or never vary as warnings. A report without errors SHALL say that the structure is valid and that the process itself was not judged.

#### Scenario: UndeclaredPrefixesAreErrors
- **WHEN** an element or attribute uses a prefix the file never declares
- **THEN** an error names the prefix and the declaration to add

#### Scenario: MeaninglessDecisionsAreWarnings
- **WHEN** a condition is constant, or a branch of an exclusive or inclusive gateway has no name and is not the default
- **THEN** a warning names the flow and the file still passes

### Requirement: BpmnCheckGivesThePicture

After a check without errors, the report SHALL give the exact Markdown picture line that draws the file in the reply, wherever the reply can draw it.

#### Scenario: ACleanCheckGivesThePicture
- **WHEN** a workspace file passes the check
- **THEN** the report contains its picture line, and contains none for a file outside the workspace or a client that does not draw it
