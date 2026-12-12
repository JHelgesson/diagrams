import { describe, expect, it } from "vitest";
import { indexFlowchartSource, replaceFlowchartLabel } from "./flowchart-source";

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

describe("replaceFlowchartLabel", () => {
  it("replaces only the selected definition's label and keeps the shape and links", () => {
    const source = 'flowchart LR\n  A --> B["Boka tid"]:::active\n  B --> C[Boka tid]';
    const label = indexFlowchartSource(source).nodes.get("B")!.label!;

    expect(label.text).toBe("Boka tid");
    expect(replaceFlowchartLabel(source, label, " Vänta på svar! ")).toBe(
      'flowchart LR\n  A --> B["Vänta på svar!"]:::active\n  B --> C[Boka tid]',
    );
  });

  it("edits line breaks and punctuation without changing the node shape", () => {
    const source = 'flowchart LR\n  A[("Källa / KPP (primär)<br>Region #quot;A#quot;")] --> B';
    const label = indexFlowchartSource(source).nodes.get("A")!.label!;

    expect(label.text).toBe('Källa / KPP (primär)\nRegion "A"');
    expect(replaceFlowchartLabel(source, label, 'Källa / KPP (ny)\nRegion "B"')).toBe(
      'flowchart LR\n  A[("Källa / KPP (ny)<br/>Region #quot;B#quot;")] --> B',
    );
  });

  it("preserves Markdown labels and requires a single label definition", () => {
    const source = [
      "flowchart LR",
      '  A[Start] --> B[["Subroutine"]]',
      '  A["Senaste"] --> C@{ label: "Metadata" }',
      '  D["`**Markdown**`"] --> E',
    ].join("\n");
    const { nodes } = indexFlowchartSource(source);

    expect(nodes.get("B")?.label?.text).toBe("Subroutine");
    const markdown = nodes.get("D")!.label!;
    expect(markdown.text).toBe("**Markdown**");
    expect(replaceFlowchartLabel(source, markdown, "**Ny**\nRad 2")).toContain('D["`**Ny**\nRad 2`"]');
    for (const id of ["A", "C", "E"]) expect(nodes.get(id)?.label).toBeUndefined();
  });

  it("keeps quotes and Mermaid-looking content within the label", () => {
    const source = 'flowchart LR\nA[Start] --> B';
    const label = indexFlowchartSource(source).nodes.get("A")!.label!;
    expect(replaceFlowchartLabel(source, label, 'Tid"] --> Z["Nytt')).toBe(
      'flowchart LR\nA["Tid#quot;] --> Z[#quot;Nytt"] --> B',
    );
    expect(replaceFlowchartLabel(source, label, "  ")).toBeUndefined();
  });
});
