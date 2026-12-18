# BPMN check: catch what makes a valid file unusable

## Why

A small model wrote a Shopify sales process that `bpmn_check` called "valid, displayable". Its shapes touched, three arrows were detached or had no length, its `xsi` prefix was never declared and its decision was `true` on one side and `false` on the other. Told the file was fine, the model had nothing to repair; it then called `present_structure` four times instead of writing the picture that draws the file.

## What Changes

- Shapes that overlap or touch, arrows with no length or away from their shapes, and undeclared XML prefixes are errors.
- Constant conditions and unnamed branches of a decision are warnings.
- The report says the structure is valid, not that the process is right, and gives the exact picture line to write in the reply.
- The `bpmn` skill says `bpmn_check` is a tool, declares `xsi`, shows a real condition and explains how to space shapes.

## Impact

- `server`: `bpmn.ts`, a new `bpmnLayout.ts`, `bpmnTool.ts`, and the MCP server, which omits the picture line because another program shows the reply.
- `skills/bpmn/`, `docs/features.md`, `docs/comparison.md`.
