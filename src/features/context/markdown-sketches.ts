import { errorMessage, projectsApi, type TreeNode } from "@/api/projects";
import { settingsApi } from "@/api/settings";
import { renderMarkdownSketches } from "@/features/diagrams/chat-markdown";
import { resolveDiagramConfig } from "@/features/diagrams/diagram-config";
import { getDiagramDefinition } from "@/features/diagrams/diagram-types";
import { parentFolder } from "./context-scope";

type SketchReference = { label: string; href: string; path?: string };
type SketchAsset = { src: string } | { error: string };
export type SketchAssets = ReadonlyMap<string, SketchAsset>;
let renderSequence = 0;

export function projectSketches(tree: TreeNode[]) {
  const files: TreeNode[] = [];
  function visit(nodes: TreeNode[]) {
    for (const node of nodes) {
      if (node.kind === "folder") visit(node.children);
      else if (getDiagramDefinition(node.path)) files.push(node);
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

export function sketchReference(documentPath: string, sketch: TreeNode) {
  const folder = parentFolder(documentPath).split("/").filter(Boolean);
  const target = sketch.path.split("/");
  let shared = 0;
  while (shared < folder.length && folder[shared] === target[shared]) shared++;
  const path = [
    ...folder.slice(shared).map(() => ".."),
    ...target.slice(shared).map((part) => encodeURIComponent(part).replaceAll("(", "%28").replaceAll(")", "%29")),
  ].join("/");
  const label = sketch.name.replace(/\.[^.]+$/, "").replace(/[\\[\]]/g, "\\$&");
  return `![${label}](${path})`;
}

export function parseMarkdownDocument(content: string, documentPath: string) {
  const sketches: SketchReference[] = [];
  const html = renderMarkdownSketches(content, ({ href, text }) => {
    try {
      if (!getDiagramDefinition(decodeURIComponent(href))) return;
      const path = resolveReference(documentPath, href);
      return sketches.push({ href, path, label: text || (path ?? href).split("/").at(-1)! }) - 1;
    } catch (error) {
      if (!(error instanceof URIError)) throw error;
      return;
    }
  });
  return { html, sketches };
}

export function withSketchImages(preview: ReturnType<typeof parseMarkdownDocument>, assets: SketchAssets) {
  if (!preview.sketches.length) return preview.html;
  const template = document.createElement("template");
  template.innerHTML = preview.html;
  for (const placeholder of template.content.querySelectorAll<HTMLSpanElement>("[data-sketch]")) {
    const sketch = preview.sketches[Number(placeholder.dataset.sketch)];
    if (!sketch) continue;
    placeholder.removeAttribute("data-sketch");
    const asset = sketch.path ? assets.get(sketch.path) : { error: "Use a relative path inside this project." };
    if (asset && "src" in asset) {
      const image = document.createElement("img");
      image.className = "markdown-sketch";
      image.src = asset.src;
      image.alt = sketch.label;
      placeholder.replaceWith(image);
    } else {
      placeholder.className = "markdown-sketch-status";
      placeholder.textContent = asset ? `${sketch.label} (${sketch.href}) · ${asset.error}` : `Loading ${sketch.label}…`;
    }
  }
  return template.innerHTML;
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

export async function loadProjectSketches(project: string, paths: string[]): Promise<SketchAssets> {
  let appearance: Promise<[Awaited<ReturnType<typeof settingsApi.get>>, Awaited<ReturnType<typeof projectsApi.getDiagramConfig>>]> | undefined;
  return new Map(await Promise.all(paths.map(async (path): Promise<[string, SketchAsset]> => {
    try {
      const source = await projectsApi.readDiagram(project, path);
      if (getDiagramDefinition(path)?.type === "excalidraw") {
        const { renderDrawingSvg } = await import("@/features/drawings/drawing-sdk");
        return [path, { src: imageSource(await renderDrawingSvg(source)) }];
      }
      const { renderMermaid } = await import("@/features/diagrams/render-mermaid");
      appearance ??= Promise.all([settingsApi.get(), projectsApi.getDiagramConfig(project)]);
      const [settings, manifest] = await appearance;
      await document.fonts.ready;
      const config = resolveDiagramConfig(settings.diagramDefaults, manifest.defaults, manifest.diagrams[path]);
      const { svg } = await renderMermaid(`markdown-preview-${++renderSequence}`, source, config);
      return [path, { src: imageSource(svg) }];
    } catch (cause) {
      return [path, { error: errorMessage(cause) }];
    }
  })));
}
