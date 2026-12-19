---
name: bpmn
description: Write a BPMN 2.0 business-process diagram (.bpmn) with semantics and display layout, check it with bpmn_check and show it in the reply. Use whenever the user asks for BPMN, a business process model, a process diagram with events, tasks, gateways, pools or lanes, or to change an existing .bpmn file. The conversation and file viewer draw it with bpmn-js.
license: MIT
metadata:
  version: "1.0"
---

# BPMN 2.0 diagrams

A `.bpmn` file is XML with two parts that must agree: the process semantics and the
BPMN Diagram Interchange (BPMN DI) that says where every element is drawn. Writing only
`<bpmn:process>` produces a file that tools can parse but pi-outpost cannot draw, until
`diagram_arrange` has drawn it.

Read `example.bpmn` beside this skill for a complete, checked starting point. You write
the file with your ordinary file tools, check it with `bpmn_check` (you cannot see it
rendered), and show it in your reply, where it is drawn.

## The loop

1. Plan the process: start and end events, tasks, gateways and sequence flows. Name the
   reading direction and give every element a unique, stable id. Use one `BPMNDiagram`
   per file; split a complex model into separate files rather than hiding its layout.
2. Read `example.bpmn`, then write the new `.bpmn`. For a process without pools or lanes,
   write the semantics only and leave `BPMNDiagram` out: the next step draws it. With pools
   or lanes, write the DI too, as described below. Keep the
   namespaces and the `targetNamespace`. Do not add DOCTYPE, entities, scripts or
   external resources.
3. Run `diagram_arrange` on the file, after the write has returned. It draws a process that
   has no diagram, places badly placed shapes again and routes the flows; the process itself
   is not touched. Its report ends with what `bpmn_check` finds. Run `bpmn_check` again after
   any later edit. Both are tools, not shell commands: if one is not in your tool list, load
   it with `tool_search`. Fix every error it names, and each
   warning you did not intend, then run it again until it reports a valid structure. It
   does not judge the process: reread the steps, decisions and end events yourself.
4. Show it in your reply, as a picture of the file — the conversation draws it there:

   ```markdown
   ![Order review](./diagrams/order.bpmn)
   ```

   Write that line as text. No tool call draws a `.bpmn`; `present_structure` does not read
   BPMN. The path is relative to the workspace. Show the file again after each change.

## Process semantics

```xml
<bpmn:definitions xmlns:bpmn="http://www.omg.org/spec/BPMN/20100524/MODEL"
                  xmlns:bpmndi="http://www.omg.org/spec/BPMN/20100524/DI"
                  xmlns:dc="http://www.omg.org/spec/DD/20100524/DC"
                  xmlns:di="http://www.omg.org/spec/DD/20100524/DI"
                  xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"
                  id="Definitions_1"
                  targetNamespace="http://bpmn.io/schema/bpmn">
  <bpmn:process id="Process_1" name="Order review" isExecutable="false">
    <bpmn:startEvent id="Start_1" name="Order received">
      <bpmn:outgoing>Flow_1</bpmn:outgoing>
    </bpmn:startEvent>
    <bpmn:task id="Task_1" name="Review order">
      <bpmn:incoming>Flow_1</bpmn:incoming>
      <bpmn:outgoing>Flow_2</bpmn:outgoing>
    </bpmn:task>
    <bpmn:endEvent id="End_1" name="Reviewed">
      <bpmn:incoming>Flow_2</bpmn:incoming>
    </bpmn:endEvent>
    <bpmn:sequenceFlow id="Flow_1" sourceRef="Start_1" targetRef="Task_1" />
    <bpmn:sequenceFlow id="Flow_2" sourceRef="Task_1" targetRef="End_1" />
  </bpmn:process>
  <!-- The matching BPMNDiagram goes here, after the process. -->
</bpmn:definitions>
```

- `sourceRef` and `targetRef` must name existing flow nodes. `incoming` and `outgoing`
  must name existing sequence flows; keep them consistent with those references.
- Use the BPMN element for the meaning: `startEvent`, `endEvent`, `task`, `userTask`,
  `exclusiveGateway`, `parallelGateway`, `intermediateCatchEvent` and so on. A gateway
  needs its outgoing sequence flows. Name each branch that leaves a decision ("Yes",
  "No"), and give different outcomes different end events.
- Put the test of a branch in a `conditionExpression`, never a constant such as `true`.
  It needs the `xmlns:xsi` declaration above:

  ```xml
  <bpmn:sequenceFlow id="Flow_Paid" name="Yes" sourceRef="Gateway_Paid" targetRef="Task_Ship">
    <bpmn:conditionExpression xsi:type="bpmn:tFormalExpression">${paid}</bpmn:conditionExpression>
  </bpmn:sequenceFlow>
  ```
- Escape XML text in names and conditions (`&amp;`, `&lt;`, `&gt;`, `&quot;`).

## Display layout

`diagram_arrange` writes this part for a process without pools, lanes or groups. Otherwise
put it after the process yourself, with one shape for every flow node and one edge for every
sequence flow:

```xml
<bpmndi:BPMNDiagram id="Diagram_1">
  <bpmndi:BPMNPlane id="Plane_1" bpmnElement="Process_1">
    <bpmndi:BPMNShape id="Shape_Start" bpmnElement="Start_1">
      <dc:Bounds x="100" y="160" width="36" height="36" />
    </bpmndi:BPMNShape>
    <bpmndi:BPMNShape id="Shape_Task" bpmnElement="Task_1">
      <dc:Bounds x="240" y="140" width="120" height="80" />
    </bpmndi:BPMNShape>
    <bpmndi:BPMNShape id="Shape_End" bpmnElement="End_1">
      <dc:Bounds x="460" y="160" width="36" height="36" />
    </bpmndi:BPMNShape>
    <bpmndi:BPMNEdge id="Edge_1" bpmnElement="Flow_1">
      <di:waypoint x="136" y="178" />
      <di:waypoint x="240" y="178" />
    </bpmndi:BPMNEdge>
    <bpmndi:BPMNEdge id="Edge_2" bpmnElement="Flow_2">
      <di:waypoint x="360" y="178" />
      <di:waypoint x="460" y="178" />
    </bpmndi:BPMNEdge>
  </bpmndi:BPMNPlane>
</bpmndi:BPMNDiagram>
```

- Every `bpmnElement` names an existing semantic element. Every flow element has a
  matching shape or edge; every shape has finite `x`/`y` and positive `width`/`height`.
- Every edge has at least two waypoints with finite coordinates. Start at the source's
  facing side and end at the target's facing side, in the middle of that side: the corners
  of a gateway's or an event's box are empty. Add intermediate waypoints to route
  around other shapes, with orthogonal segments where practical.
- Typical sizes: events 36 × 36, gateways 50 × 50, tasks 120 × 80. Snap coordinates to
  a 10-unit grid, align rows or columns, and leave at least 40 units between shapes.
  Compute each position rather than reusing the example's: the next shape starts at the
  previous `x` + `width` + 60. Put a second branch in its own row, 120 units lower.
- Center a horizontal flow on the shapes' vertical midpoint. For the example above,
  the start center is `(118, 178)`, the task's left center is `(240, 178)`, and the
  first edge runs from `(136, 178)` to `(240, 178)`.
- Do not overlap shapes or route a flow through an unrelated shape or its own endpoints.
  Keep labels readable and split the model when it becomes dense.

## Pools and lanes

Use a `bpmn:collaboration` with participants whose `processRef` names each process when
pool boundaries matter. Give each participant a `BPMNShape` with `isHorizontal="true"`
and bounds containing its flow nodes. Lanes belong in the process's `laneSet`; their
`flowNodeRef` entries name the contained nodes, and their DI shapes contain those nodes.
Keep the first version to one pool only when the process does not need collaboration
semantics.

## Linking requirements to steps

When requirements accompany the process, present them with `present_structure` as a table, one
row per requirement with its `id`, `ref` and `kind`, and give each row a location that names the
step answering it: `"locations": [{ "uri": "diagrams/order.bpmn#Task_Review" }]`. The reader
opens the diagram on that step. Say which requirements no step answers.

## Changing an existing diagram

Read the file first. Preserve ids and semantics you do not intend to change, update both
the semantic references and the DI together, and run `bpmn_check` after every edit. If
the file uses vendor extensions you do not understand, preserve them rather than
deleting them, and tell the user which extensions the viewer may not represent.
