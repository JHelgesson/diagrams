// @vitest-environment jsdom
import { expect, it } from "vitest";
import type { ContextDocument, TreeNode } from "@/api/projects";
import { parseMarkdownDocument } from "./markdown-sketches";
import { checkProjectReferences, planRenameRepairs, referencesTo, repairReference, type ReferenceCatalog } from "./project-references";

function catalog(files: string[], ...documents: ContextDocument[]): ReferenceCatalog {
  return {
    files: new Map(files.map(path => [path, { path, name: path.split("/").at(-1)!, kind: "file", children: [] } satisfies TreeNode])),
    documents,
    references: documents.flatMap(({ path, source }) => parseMarkdownDocument(source, path)
      .sketches.map((sketch, index) => ({ document: path, sketch, index }))),
    readErrors: [],
  };
}

it("keeps precise usage locations for identical embeds, including two in one paragraph", () => {
  const refs = catalog(["flow.mmd"], {
    path: "docs/notes.md",
    source: "# Architecture\n\n![Flow](../flow.mmd)\n![Flow](../flow.mmd)\n\n## Verification\n\n![Flow](../flow.mmd)",
  });
  const usages = referencesTo(refs, [], { path: "flow.mmd" });
  expect(usages.map(({ index, sketch }) => [index, sketch.line, sketch.section])).toEqual([
    [0, 3, "Architecture"], [1, 4, "Architecture"], [2, 8, "Verification"],
  ]);
  expect(planRenameRepairs(refs, "flow.mmd", "New flow.mmd").repairs[0].replacement.match(/New%20flow\.mmd/g)).toHaveLength(3);
});

it("preserves links within a renamed folder and updates links from other folders", () => {
  const contained = { path: "models/same.md", source: "![Context](likec4.config.json#c1)" };
  const external = { path: "docs/notes.md", source: '![Context](../models/likec4.config.json#c1 "Title")' };
  const refs = catalog(["models/likec4.config.json"], contained, external);
  expect(planRenameRepairs(refs, "models", "Platform models").repairs).toEqual([{
    original: external,
    replacement: '![Context](../Platform%20models/likec4.config.json#c1 "Title")',
  }]);
});

it("selects only the requested LikeC4 view and proposes one replacement with the original content as the review base", () => {
  const path = "model/likec4.config.json";
  const original = {
    path: "docs/notes.md",
    source: "![Context](../model/likec4.config.json#c1)\n![Detail](../model/likec4.config.json#c2)",
  };
  const refs = catalog([path], original);
  const tree = [{ path: "model", name: "model", kind: "folder", children: [refs.files.get(path)!] }] satisfies TreeNode[];
  const [detail] = referencesTo(refs, tree, { path, view: "c2" });
  expect(detail.sketch.label).toBe("Detail");
  expect(repairReference(refs, detail, { path, view: "container" })).toEqual({
    original,
    replacement: original.source.replace("#c2", "#container"),
  });
});

it("reports missing files and never rewrites shared reference definitions or ambiguous source spans", async () => {
  const refs = catalog(["new.mmd"], {
    path: "note.md",
    source: "![Flow][diagram]\n\n![Other](gone.mmd) with example `![Other](gone.mmd)`\n\n[diagram]: old.mmd",
  });
  const issues = await checkProjectReferences("example", refs, new AbortController().signal);
  expect(issues.map(({ occurrence }) => occurrence.sketch.path)).toEqual(["old.mmd", "gone.mmd"]);
  for (const { occurrence } of issues) {
    expect(repairReference(refs, occurrence, { path: "new.mmd" })).toBeUndefined();
  }
});

it("reports shared definitions needing manual review after a rename", () => {
  const refs = catalog(["old.mmd"], {
    path: "note.md",
    source: "![Flow][diagram]\n\n[diagram]: old.mmd",
  });
  const result = planRenameRepairs(refs, "old.mmd", "new.mmd");
  expect(result.repairs).toEqual([]);
  expect(result.manual[0].document).toBe("note.md");
});
