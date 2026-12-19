import { errorMessage, projectsApi, type TreeNode } from "@/api/projects";
import { settingsApi } from "@/api/settings";
import { renderMarkdownSketches } from "@/features/diagrams/chat-markdown";
import { resolveDiagramConfig } from "@/features/diagrams/diagram-config";
import { getDiagramDefinition } from "@/features/diagrams/diagram-types";
import { isConfig, isLikeC4, modelSources } from "@/features/likec4/files";
import type { ModelData } from "@/features/likec4/preview";
import { parentFolder } from "./context-scope";

export type SketchTarget = { path: string; view?: string };
export type SketchReference = {
  label: string;
  href: string;
  raw: string;
  path?: string;
  view?: string;
  error?: string;
  line: number;
  offset?: number;
  section?: string;
};
type SketchAsset = { src: string } | { data: ModelData } | { error: string };
export type SketchAssets = ReadonlyMap<string, SketchAsset>;
let renderSequence = 0;

export function projectSketches(tree: TreeNode[]) {
  const files: TreeNode[] = [];
  function visit(nodes: TreeNode[], insideModel = false) {
    const config = nodes.find(node => node.kind === "file" && isConfig(node.path));
    if (config) files.push(config);
    const configured = insideModel || Boolean(config);
    for (const node of nodes) {
      if (node.kind === "folder") visit(node.children, configured);
      else if (getDiagramDefinition(node.path) || (!configured && isLikeC4(node.path))) files.push(node);
    }
  }
  visit(tree);
  return files;
}

function resolveReference(documentPath: string, href: string) {
  if (/^(?:\/|[a-z][a-z\d+.-]*:)/i.test(href) || /[?#]/.test(href)) return;
  const path = parentFolder(documentPath).split("/").filter(Boolean);
  for (const part of href.split("/")) {
    const name = decodeURIComponent(part);
    if (/[/\\\x00-\x1f]/.test(name)) return;
    if (name === "..") {
      if (!path.length) return;
      path.pop();
    } else if (name && name !== ".") {
      path.push(name);
    }
  }
  return path.join("/");
}

export function relativeSketchHref(documentPath: string, targetPath: string, view?: string) {
  const folder = parentFolder(documentPath).split("/").filter(Boolean);
  const target = targetPath.split("/");
  let shared = 0;
  while (shared < folder.length && folder[shared] === target[shared]) shared++;
  const path = [
    ...folder.slice(shared).map(() => ".."),
    ...target.slice(shared).map((part) => encodeURIComponent(part).replaceAll("(", "%28").replaceAll(")", "%29")),
  ].join("/");
  return view ? path + "#" + encodeURIComponent(view) : path;
}

export function sketchReference(documentPath: string, sketch: TreeNode, view?: { id: string; label: string }) {
  const label = (view?.label ?? sketch.name.replace(/\.[^.]+$/, "")).replace(/[\\[\]]/g, "\\$&").replace(/\s*\n\s*/g, " ");
  return `![${label}](${relativeSketchHref(documentPath, sketch.path, view?.id)})`;
}

export function parseMarkdownDocument(content: string, documentPath: string) {
  const sketches: SketchReference[] = [];
  const { html, positions } = renderMarkdownSketches(content, ({ href, text, raw }) => {
    try {
      const separator = href.indexOf("#");
      const file = separator === -1 ? href : href.slice(0, separator);
      const likec4 = isLikeC4(decodeURIComponent(file));
      if (!likec4 && !getDiagramDefinition(decodeURIComponent(href))) return;
      const path = resolveReference(documentPath, likec4 ? file : href);
      const view = likec4 && separator !== -1 ? decodeURIComponent(href.slice(separator + 1)) : undefined;
      const error = !path ? "Use a relative path inside this project."
        : likec4 && (!view || /[\s\x00-\x1f#/?\\]/.test(view)) ? "Add a LikeC4 view ID after #." : undefined;
      return sketches.push({ href, raw, path, view, error, label: text || (path ?? href).split("/").at(-1)!, line: 1 }) - 1;
    } catch (error) {
      if (!(error instanceof URIError)) throw error;
      return;
    }
  });
  const starts = [0];
  for (const line of content.split("\n")) starts.push(starts.at(-1)! + line.length + 1);
  const occurrences = new Map<number, Map<string, { indices: number[]; endLine: number }>>();
  for (const [index, { line, endLine, section }] of positions) {
    const sketch = sketches[index];
    sketch.line = line;
    sketch.section = section;
    let block = occurrences.get(line);
    if (!block) occurrences.set(line, block = new Map());
    let images = block.get(sketch.raw);
    if (!images) block.set(sketch.raw, images = { indices: [], endLine });
    images.indices.push(index);
  }
  for (const [line, block] of occurrences) {
    const start = starts[line - 1];
    for (const [raw, { indices, endLine }] of block) {
      const source = content.slice(start, starts[endLine - 1]);
      const offsets: number[] = [];
      for (let offset = source.indexOf(raw); offset !== -1; offset = source.indexOf(raw, offset + raw.length)) offsets.push(offset);
      // Do not guess if the same source also occurs as inline code or escaped text.
      if (offsets.length !== indices.length) continue;
      for (const [position, index] of indices.entries()) {
        sketches[index].offset = start + offsets[position];
        sketches[index].line += source.slice(0, offsets[position]).split("\n").length - 1;
      }
    }
  }
  return { html, sketches };
}

function assetKey({ path, view }: SketchTarget) {
  return view ? JSON.stringify([path, view]) : path;
}

export function sketchTargets(preview: ReturnType<typeof parseMarkdownDocument> | undefined) {
  const targets = new Map<string, SketchTarget>();
  for (const { path, view, error } of preview?.sketches ?? []) {
    if (!path || error) continue;
    const target = { path, view };
    targets.set(assetKey(target), target);
  }
  return [...targets.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([, target]) => target);
}

export function withSketchImages(
  preview: ReturnType<typeof parseMarkdownDocument>,
  assets: SketchAssets,
  projectHasFile?: (path: string) => boolean,
) {
  if (!preview.sketches.length) return preview.html;
  const template = document.createElement("template");
  template.innerHTML = preview.html;
  for (const placeholder of template.content.querySelectorAll<HTMLSpanElement>("[data-sketch]")) {
    const index = placeholder.dataset.sketch;
    const sketch = preview.sketches[Number(index)];
    if (!sketch) continue;
    placeholder.removeAttribute("data-sketch");
    if (projectHasFile && index) placeholder.dataset.referenceIndex = index;
    const asset = sketch.error ? { error: sketch.error } : sketch.path
      ? assets.get(assetKey({ path: sketch.path, view: sketch.view })) : undefined;
    if (asset && "src" in asset) {
      const image = document.createElement("img");
      image.className = "markdown-sketch";
      image.src = asset.src;
      image.alt = sketch.label;
      placeholder.replaceWith(image);
      if (projectHasFile && index) {
        image.dataset.referenceIndex = index;
        image.after(openOriginal(index, sketch.label));
      }
    } else if (asset && "data" in asset) {
      const view = document.createElement("span");
      view.className = "markdown-likec4";
      view.dataset.likec4Sketch = index;
      view.setAttribute("role", "img");
      view.setAttribute("aria-label", sketch.label);
      placeholder.replaceWith(view);
      if (projectHasFile && index) {
        view.dataset.referenceIndex = index;
        view.after(openOriginal(index, sketch.label));
      }
    } else {
      placeholder.className = "markdown-sketch-status";
      placeholder.textContent = asset ? `${sketch.label} (${sketch.href}) · ${asset.error}` : `Loading ${sketch.label}…`;
      if (asset && index && sketch.path && projectHasFile?.(sketch.path)) {
        placeholder.after(openOriginal(index, sketch.label, isLikeC4(sketch.path)));
      }
    }
  }
  return template.innerHTML;
}

function openOriginal(index: string, label: string, modelSource = false) {
  const button = document.createElement("button");
  button.type = "button";
  button.dataset.openSketch = index;
  button.className = "markdown-open-sketch";
  if (modelSource) button.dataset.modelSource = "";
  const action = modelSource ? "Open model source" : "Open original";
  button.textContent = action;
  button.setAttribute("aria-label", `${action}: ${label}`);
  return button;
}

export async function readSketchModel(project: string, path: string, signal?: AbortSignal) {
  const files = await projectsApi.readLikeC4Model(project, path);
  const active = files.find(file => file.path === path);
  if (!active) throw new Error("The referenced LikeC4 file is missing.");
  const { analyze } = await import("@/features/likec4/analysis");
  const { data, views, error } = await analyze(modelSources(files, active.path, active.source), signal);
  if (!data || !views) throw new Error(error || "Cannot load the LikeC4 model.");
  return { data, views };
}

export async function mountLikeC4Sketches(
  host: HTMLElement,
  preview: ReturnType<typeof parseMarkdownDocument>,
  assets: SketchAssets,
  signal: AbortSignal,
) {
  const views = host.querySelectorAll<HTMLElement>("[data-likec4-sketch]");
  if (!views.length) return;
  const { embedView } = await import("@/features/likec4/preview");
  if (signal.aborted) return;
  await Promise.all(Array.from(views, async element => {
    const sketch = preview.sketches[Number(element.dataset.likec4Sketch)];
    if (!sketch?.path || !sketch.view) return;
    const asset = assets.get(assetKey({ path: sketch.path, view: sketch.view }));
    if (!asset || !("data" in asset)) return;
    try {
      await embedView(element, asset.data, sketch.view, signal);
    } catch (cause) {
      if (signal.aborted) return;
      element.className = "markdown-sketch-status";
      element.textContent = `${sketch.label} (${sketch.href}) · ${errorMessage(cause)}`;
    }
  }));
}

function imageSource(source: string) {
  const svg = new DOMParser().parseFromString(source, "image/svg+xml").documentElement;
  if (svg.localName !== "svg") throw new Error("The sketch did not produce a valid image.");
  const bounds = svg.getAttribute("viewBox")?.trim().split(/[\s,]+/).map(Number);
  if (bounds?.length === 4 && bounds[2] > 0 && bounds[3] > 0) {
    svg.setAttribute("width", String(bounds[2]));
    svg.setAttribute("height", String(bounds[3]));
    svg.style.removeProperty("max-width");
  }
  return "data:image/svg+xml;charset=utf-8," + encodeURIComponent(new XMLSerializer().serializeToString(svg));
}

export async function loadProjectSketches(project: string, targets: SketchTarget[], signal?: AbortSignal): Promise<SketchAssets> {
  let appearance: Promise<[Awaited<ReturnType<typeof settingsApi.get>>, Awaited<ReturnType<typeof projectsApi.getDiagramConfig>>]> | undefined;
  const models = new Map<string, ReturnType<typeof readSketchModel>>();
  return new Map(await Promise.all(targets.map(async (target): Promise<[string, SketchAsset]> => {
    const { path, view } = target;
    const key = assetKey(target);
    try {
      if (view) {
        let model = models.get(path);
        if (!model) models.set(path, model = readSketchModel(project, path, signal));
        const { data, views } = await model;
        if (!views.some(candidate => candidate.id === view)) throw new Error(`LikeC4 view “${view}” was not found.`);
        return [key, { data }];
      }
      const source = await projectsApi.readDiagram(project, path);
      if (getDiagramDefinition(path)?.type === "excalidraw") {
        const { renderDrawingSvg } = await import("@/features/drawings/drawing-sdk");
        return [key, { src: imageSource(await renderDrawingSvg(source)) }];
      }
      const { renderMermaid } = await import("@/features/diagrams/render-mermaid");
      appearance ??= Promise.all([settingsApi.get(), projectsApi.getDiagramConfig(project)]);
      const [settings, manifest] = await appearance;
      await document.fonts.ready;
      const config = resolveDiagramConfig(settings.diagramDefaults, manifest.defaults, manifest.diagrams[path]);
      const { svg } = await renderMermaid(`markdown-preview-${++renderSequence}`, source, config);
      return [key, { src: imageSource(svg) }];
    } catch (cause) {
      return [key, { error: errorMessage(cause) }];
    }
  })));
}
