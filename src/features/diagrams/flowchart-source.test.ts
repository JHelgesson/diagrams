import { describe, expect, it } from "vitest";
import { indexFlowchartNodes } from "./flowchart-source";

function markedSource(source: string) {
  return Object.fromEntries([...indexFlowchartNodes(source)].map(([id, { from, to }]) => [id, source.slice(from, to)]));
}

describe("indexFlowchartNodes", () => {
  it("prefers declarations over earlier references and distinguishes IDs that share a label", () => {
    const source = [
      "flowchart LR; A-->A_2; A --> Ö-3",
      'A_2[("Samma titel")]',
      'A["Samma titel"]:::active',
      'Ö-3@{ shape: rect, label: "Boka [tid]" }',
    ].join("\n");

    expect(markedSource(source)).toEqual({
      A: 'A["Samma titel"]',
      A_2: 'A_2[("Samma titel")]',
      "Ö-3": 'Ö-3@{ shape: rect, label: "Boka [tid]" }',
    });
  });

  it("finds nodes created by links and skips labels, comments and non-node statements", () => {
    const source = [
      "---",
      'title: "A[Frontmatter]"',
      "---",
      "%% A[Kommentar]",
      "graph TD",
      "subgraph Team [A]",
      "  A -- Sent --> B:::active",
      "  B-.->|C[Label]| C",
      "  C e1@==>D",
      "  D & E --> F",
      "  direction LR",
      "end",
      "classDef active fill:#eee",
      "style E fill:#fff",
      "click D \"https://example.test\"",
    ].join("\n");

    expect(markedSource(source)).toEqual({ A: "A", B: "B", C: "C", D: "D", E: "E", F: "F" });
  });

  it("keeps exact offsets for multiline declarations and CRLF sources", () => {
    const source = 'flowchart TD\r\n  A["`Start\r\n   eller **avbryt**`"] --> B>Klart]\r\n';
    const ranges = indexFlowchartNodes(source);

    expect(ranges.get("A")?.from).toBe(source.indexOf("A["));
    expect(markedSource(source)).toEqual({ A: 'A["`Start\r\n   eller **avbryt**`"]', B: "B>Klart]" });
  });
});
