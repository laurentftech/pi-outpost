/**
 * Shared pieces the server reads aloud: a provider's failure made one line, a profile and its
 * rules listed for a reviewer, and the two small predicates on an exchange.
 */
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { describeProviderError } from "../../shared/src/providerError.ts";
import { isProposal, isStructuralRow } from "../../shared/src/structuredExchange.ts";
import { describeLinkConditions, profileListing, rulesListing, type StructuredExchangeProfile } from "../../shared/src/structuredExchangeProfile.ts";

describe("a provider's failure, one line", () => {
  test("named, decimal and hexadecimal entities are decoded; an unknown one is left as written", () => {
    assert.equal(describeProviderError("<html><body><h1>Caf&eacute; &#233; &#xE9; &amp; &nbsp;</h1></body></html>"), "Caf&eacute; é é &");
  });

  test("a page with no text is its status, or itself when nothing precedes it", () => {
    assert.equal(describeProviderError("502 <html><body><script>x()</script></body></html>"), "502");
    assert.equal(describeProviderError("<html><body></body></html>"), "<html><body></body></html>");
    assert.equal(describeProviderError("   "), "");
    assert.equal(describeProviderError(undefined as unknown as string), "");
  });
});

describe("the exchange's predicates", () => {
  test("a proposal is an envelope with a target; a structural row is a heading, not an array of cells", () => {
    assert.equal(isProposal({ target: { id: "x" } } as never), true);
    assert.equal(isProposal({} as never), false);
    assert.equal(isStructuralRow({ heading: "Section" } as never), true);
    assert.equal(isStructuralRow(["a", "b"] as never), false);
    assert.equal(isStructuralRow({ cells: [] } as never), false);
  });
});

describe("a profile listed for a reviewer", () => {
  const profile: StructuredExchangeProfile = {
    schema: "urn:structured-exchange:profile:1" as never,
    id: "acme",
    label: "ACME",
    description: "The company's model.",
    elementKinds: [
      {
        kind: "Component",
        description: "A part of the system.",
        attributes: [
          { name: "status", type: "enumeration", closed: true, required: true, values: ["draft", "approved"], description: "Where it stands." },
          { name: "tags", type: "enumeration", list: true },
          { name: "owner", type: "string" },
        ],
      },
    ] as never,
    relationshipKinds: [{ kind: "uses", from: ["Component"], to: ["Component"] }, { kind: "relates" }] as never,
    viewpoints: [
      { id: "v1", label: "Structure", concern: "What is made of what", elementKinds: ["Component"], relationshipKinds: ["uses"] },
      { id: "v2", label: "Everything", concern: "All of it" },
    ] as never,
  };

  test("every kind, attribute, value and viewpoint, in the author's order, with what each is", () => {
    const text = profileListing(profile);
    assert.equal(
      text,
      [
        "Profile acme — ACME",
        "The company's model.",
        "",
        "Element kinds (graph elements and table rows): 1",
        "  Component",
        "    A part of the system.",
        "    status: enumeration, closed, required — 2 values",
        "      Where it stands.",
        "      - draft",
        "      - approved",
        "    tags: list of enumeration, open, optional — 0 values",
        "    owner: string, optional",
        "",
        "Relationship kinds (graph relationships and table relations): 2",
        "  uses",
        "    source: Component",
        "    target: Component",
        "    (no attributes)",
        "  relates",
        "    source: any element kind",
        "    target: any element kind",
        "    (no attributes)",
        "",
        "Viewpoints: 2",
        "  v1 — Structure: What is made of what",
        "    element kinds: Component",
        "    relationship kinds: uses",
        "  v2 — Everything: All of it",
        "",
      ].join("\n"),
    );
    assert.match(profileListing({ ...profile, description: undefined, elementKinds: undefined, relationshipKinds: undefined, viewpoints: undefined }), /^Profile acme — ACME\n\nElement kinds \(graph elements and table rows\): 0\n\nRelationship kinds .*: 0\n\nViewpoints: 0\n$/);
  });

  test("each rule beside what it checks: an element's, a relationship's, forbidden or conditioned", () => {
    const text = rulesListing("acme", [
      { id: "r1", level: "error", source: "ISO 42010", statement: "An approved component has an owner.", element: "Component", when: { status: ["approved"] }, then: { owner: ["alice", "bob"] } },
      { id: "r2", level: "warning", statement: "Nothing uses a draft.", relationship: "uses", when: { to: { status: ["draft"] } }, then: "forbidden" },
      { id: "r3", level: "error", statement: "Drafts are not related.", element: "Component", then: "forbidden" },
      { id: "r4", level: "info", statement: "Use reaches an approved one.", relationship: "uses", then: { from: { status: ["approved"] }, to: { status: ["approved"] } } },
    ] as never);
    assert.match(text, /^Rules for acme: 4\n/);
    assert.match(text, /  r1 — error — ISO 42010\n    An approved component has an owner\.\n    applies to: element Component\n    when: status ∈ \{"approved"\}\n    then: owner ∈ \{"alice", "bob"\}/);
    assert.match(text, /  r2 — warning\n    Nothing uses a draft\.\n    applies to: relationship uses\n    when: target status ∈ \{"draft"\}\n    then: forbidden/);
    assert.match(text, /  r3 — error\n.*\n    applies to: element Component\n    when: always\n    then: forbidden/);
    assert.match(text, /    when: always\n    then: source status ∈ \{"approved"\} and target status ∈ \{"approved"\}/);
    assert.equal(describeLinkConditions({}), "always");
  });
});
