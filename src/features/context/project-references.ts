import { errorMessage, projectsApi, type ContextDocument, type TreeNode } from "@/api/projects";
import { containingModel, isLikeC4 } from "@/features/likec4/files";
import { isMarkdownFile } from "./context-scope";
import { parseMarkdownDocument, readSketchModel, relativeSketchHref, type SketchReference, type SketchTarget } from "./markdown-sketches";

export type ReferenceOccurrence = { document: string; index: number; sketch: SketchReference };
export type ReferenceCatalog = {
  files: ReadonlyMap<string, TreeNode>;
  documents: ContextDocument[];
  references: ReferenceOccurrence[];
  readErrors: { path: string; message: string }[];
};
export type ReferenceProblem = { occurrence: ReferenceOccurrence; message: string; replaceable: boolean };
export type ReferenceRepair = { original: ContextDocument; replacement: string };

export async function scanProjectReferences(project: string, tree: TreeNode[]) {
  const files = new Map<string, TreeNode>();
  const visit = (nodes: TreeNode[]) => {
    for (const node of nodes) {
      if (node.kind === "folder") visit(node.children);
      else files.set(node.path, node);
    }
  };
  visit(tree);
  const catalog: ReferenceCatalog = { files, documents: [], references: [], readErrors: [] };
  const markdown = [...files.keys()].filter(isMarkdownFile);
  for (let offset = 0; offset < markdown.length; offset += 8) {
    const results = await Promise.all(markdown.slice(offset, offset + 8).map(async path => {
      try {
        const source = await projectsApi.readContext(project, path);
        const { sketches } = parseMarkdownDocument(source, path);
        return { source, path, sketches };
      } catch (cause) {
        return { path, error: errorMessage(cause) };
      }
    }));
    for (const result of results) {
      if ("error" in result && result.error !== undefined) catalog.readErrors.push({ path: result.path, message: result.error });
      else if (result.sketches) {
        catalog.documents.push({ path: result.path, source: result.source });
        for (const [index, sketch] of result.sketches.entries()) catalog.references.push({ document: result.path, index, sketch });
      }
    }
  }
  return catalog;
}

export function referencesTo(catalog: ReferenceCatalog | undefined, tree: TreeNode[], target: SketchTarget) {
  return catalog?.references.filter(({ sketch }) => {
    if (!sketch.path || sketch.error) return false;
    const match = target.view && isLikeC4(sketch.path)
      ? containingModel(tree, sketch.path)?.path ?? sketch.path
      : sketch.path;
    return match === target.path && (!target.view || sketch.view === target.view);
  }) ?? [];
}

export async function checkProjectReferences(project: string, catalog: ReferenceCatalog, signal: AbortSignal) {
  const models = new Map<string, { views: string[] } | { error: string }>();
  const problems: ReferenceProblem[] = [];
  for (const occurrence of catalog.references) {
    if (signal.aborted) return problems;
    const { path, view, error } = occurrence.sketch;
    if (!path || error) problems.push({ occurrence, message: error ?? "Invalid project link.", replaceable: false });
    else if (!catalog.files.has(path)) problems.push({ occurrence, message: "Referenced file is missing.", replaceable: true });
    else if (view) {
      let model = models.get(path);
      if (!model) {
        try {
          const { views } = await readSketchModel(project, path, signal);
          model = { views: views.map(candidate => candidate.id) };
        } catch (cause) {
          model = { error: errorMessage(cause) };
        }
        models.set(path, model);
      }
      if ("error" in model) problems.push({ occurrence, message: model.error, replaceable: false });
      else if (!model.views.includes(view)) problems.push({ occurrence, message: `LikeC4 view “${view}” was not found.`, replaceable: true });
    }
  }
  return problems;
}

type Replacement = ReferenceOccurrence & { target: SketchTarget };

function replaceReferences(original: ContextDocument, outputPath: string, replacements: Replacement[]) {
  const edits: { start: number; end: number; text: string; replacement: Replacement }[] = [];
  for (const replacement of replacements) {
    const { sketch, target } = replacement;
    // Rewrite unambiguous inline image destinations only. Reference-style
    // definitions can be shared by ordinary links and need manual review.
    const marker = sketch.raw.lastIndexOf("](");
    if (marker === -1) continue;
    const tail = sketch.raw.slice(marker + 2);
    const destination = tail.match(/^\s*(?:<([^<>\r\n]+)>|([^\s()]+))(?=\s|\))/);
    if (!destination || sketch.offset === undefined) continue;
    const href = destination[1] ?? destination[2];
    if (href !== sketch.href) continue;
    const start = sketch.offset + marker + 2 + destination[0].indexOf(href);
    edits.push({ start, end: start + href.length, text: relativeSketchHref(outputPath, target.path, target.view), replacement });
  }
  let content = original.source;
  for (const edit of edits.sort((a, b) => b.start - a.start)) {
    content = content.slice(0, edit.start) + edit.text + content.slice(edit.end);
  }
  const revised = parseMarkdownDocument(content, outputPath).sketches;
  if (!edits.every(({ replacement: { index, target } }) => {
    const result = revised[index];
    return result?.path === target.path && result?.view === target.view;
  })) return { skipped: replacements };
  const updated = new Set(edits.map(({ replacement }) => replacement));
  return {
    content: content !== original.source ? content : undefined,
    skipped: replacements.filter(replacement => !updated.has(replacement)),
  };
}

export function repairReference(catalog: ReferenceCatalog, occurrence: ReferenceOccurrence, target: SketchTarget) {
  const original = catalog.documents.find(file => file.path === occurrence.document);
  if (!original) return;
  const { content } = replaceReferences(original, original.path, [{ ...occurrence, target }]);
  if (content !== undefined) return { original, replacement: content };
}

export function planRenameRepairs(catalog: ReferenceCatalog, oldPath: string, newPath: string) {
  const moved = (path: string) => path === oldPath || path.startsWith(oldPath + "/") ? newPath + path.slice(oldPath.length) : path;
  const byDocument = new Map<string, Replacement[]>();
  for (const { document, index, sketch } of catalog.references) {
    if (!sketch.path || sketch.error || !catalog.files.has(sketch.path)) continue;
    const target = { path: moved(sketch.path), view: sketch.view };
    if (relativeSketchHref(document, sketch.path, sketch.view) === relativeSketchHref(moved(document), target.path, sketch.view)) continue;
    let replacements = byDocument.get(document);
    if (!replacements) byDocument.set(document, replacements = []);
    replacements.push({ document: moved(document), index, sketch, target });
  }
  const repairs: ReferenceRepair[] = [];
  const manual: ReferenceOccurrence[] = [];
  for (const original of catalog.documents) {
    const edits = byDocument.get(original.path);
    if (!edits) continue;
    const path = moved(original.path);
    const { content, skipped } = replaceReferences(original, path, edits);
    if (content !== undefined) repairs.push({ original: { ...original, path }, replacement: content });
    manual.push(...skipped);
  }
  return { repairs, manual };
}
