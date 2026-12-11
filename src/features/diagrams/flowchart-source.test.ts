import { describe, expect, it } from "vitest";
import { indexFlowchartSource } from "./flowchart-source";

function markedSource(source: string) {
  return Object.fromEntries([...indexFlowchartSource(source).nodes].map(([id, node]) => {
    const { from, to } = node.definition ?? node.occurrences[0];
    return [id, source.slice(from, to)];
  }));
}

describe("indexFlowchartSource", () => {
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
    const { nodes } = indexFlowchartSource(source);

    expect(nodes.get("A")?.definition?.from).toBe(source.indexOf("A["));
    expect(markedSource(source)).toEqual({ A: 'A["`Start\r\n   eller **avbryt**`"]', B: "B>Klart]" });
  });

  it("keeps every occurrence in source order without indexing matching text in labels or comments", () => {
    const source = 'flowchart LR\n  A --> B["A"]\n  %% A\n  A[Start] --> C\n  C --> A';
    const { nodes, occurrences } = indexFlowchartSource(source);

    expect(nodes.get("A")?.occurrences.map(({ from }) => from)).toEqual([
      source.indexOf("A -->"), source.indexOf("A[Start]"), source.lastIndexOf("A"),
    ]);
    expect(occurrences.map(({ id }) => id)).toEqual(["A", "B", "A", "C", "C", "A"]);
  });
});
