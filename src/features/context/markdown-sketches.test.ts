// @vitest-environment jsdom
import { expect, it } from "vitest";
import type { TreeNode } from "@/api/projects";
import { parseMarkdownDocument, projectSketches, sketchReference, sketchTargets, withSketchImages } from "./markdown-sketches";

it("keeps local sketch markers through sanitization and embeds only rendered project assets", () => {
  const documentPath = "docs/review.md";
  const name = "Möte (utkast).excalidraw";
  const path = "sketches/" + name;
  const reference = sketchReference(documentPath, { name, path, kind: "file", children: [] });
  const preview = parseMarkdownDocument([
    reference,
    "![Remote](https://example.test/flow.mmd)",
    '<img src="https://example.test/other.png">',
    "```md\n![Example](example.mmd)\n```",
  ].join("\n\n"), documentPath);
  expect(preview.sketches).toHaveLength(2);
  expect(preview.sketches[0].path).toBe(path);
  expect(preview.sketches[1].path).toBeUndefined();
  const src = "data:image/svg+xml,%3Csvg%20xmlns='http://www.w3.org/2000/svg'/%3E";
  const template = document.createElement("template");
  template.innerHTML = withSketchImages(preview, new Map([[path, { src }]]));
  const images = template.content.querySelectorAll("img");
  expect(images).toHaveLength(1);
  expect(images[0].alt).toBe("Möte (utkast)");
  expect(images[0].getAttribute("src")).toBe(src);
});

it("resolves parent folders within the project and rejects traversal past the root", () => {
  const preview = parseMarkdownDocument([
    "![In project](../flow.mmd)",
    "![Outside](../%2e%2e/flow.mmd)",
    "![Absolute](/flow.mmd)",
    "![Encoded separator](..%2fother/flow.mmd)",
  ].join("\n\n"), "docs/review.md");
  expect(preview.sketches.map(({ path }) => path)).toEqual(["flow.mmd", undefined, undefined, undefined]);
});

it("keeps the path and view ID separate and deduplicates only identical view references", () => {
  const file: TreeNode = { name: "likec4.config.json", path: "Arkitektur #1/likec4.config.json", kind: "file", children: [] };
  const reference = sketchReference("docs/readme.md", file, { id: "workspace-flow", label: "Arbetsyta [översikt]" });
  expect(reference).toBe("![Arbetsyta \\[översikt\\]](../Arkitektur%20%231/likec4.config.json#workspace-flow)");
  const preview = parseMarkdownDocument([
    reference,
    reference,
    reference.replace("#workspace-flow", "#index"),
    "![Loose](../loose.c4#view)",
    "![No view](../loose.c4)",
    "![Outside](../../loose.c4#view)",
    "![Remote](https://example.test/loose.c4#view)",
    "![Invalid](../loose.c4#bad%2Fview)",
  ].join("\n\n"), "docs/readme.md");
  expect(sketchTargets(preview)).toEqual([
    { path: file.path, view: "index" },
    { path: file.path, view: "workspace-flow" },
    { path: "loose.c4", view: "view" },
  ]);
  expect(preview.sketches.slice(4).map(sketch => sketch.error)).toEqual([
    "Add a LikeC4 view ID after #.",
    "Use a relative path inside this project.",
    "Use a relative path inside this project.",
    "Add a LikeC4 view ID after #.",
  ]);
});

it("offers each LikeC4 model once and keeps loose sources and existing sketch types", () => {
  const file = (path: string): TreeNode => ({ name: path.split("/").at(-1)!, path, kind: "file", children: [] });
  const folder = (path: string, children: TreeNode[]): TreeNode => ({ ...file(path), kind: "folder", children });
  const files = projectSketches([
    folder("model", [
      file("model/likec4.config.json"),
      file("model/model.c4"),
      folder("model/nested", [
        file("model/nested/.likec4rc"),
        file("model/nested/other.c4"),
        file("model/nested/flow.mmd"),
      ]),
    ]),
    file("loose.c4"),
    file("drawing.excalidraw"),
  ]);
  expect(files.map(node => node.path)).toEqual([
    "model/likec4.config.json", "model/nested/.likec4rc", "model/nested/flow.mmd", "loose.c4", "drawing.excalidraw",
  ]);
});

it("keeps source positions across link definitions, sketches and fenced code", () => {
  const source = [
    "",
    "# Overview",
    "",
    "[source]: https://example.test",
    "",
    "See [the source][source].",
    "",
    "![Architecture](model.c4#index)",
    "",
    "```text",
    "# A line inside the fence",
    "```",
    "",
    "## Next section",
  ].join("\r\n");
  const preview = parseMarkdownDocument(source, "review.md");
  const template = document.createElement("template");
  template.innerHTML = withSketchImages(preview, new Map());
  expect([...template.content.querySelectorAll("[data-markdown-line]")].map(marker =>
    [marker.getAttribute("data-markdown-line"), marker.nextElementSibling?.localName]
  )).toEqual([
    ["2", "h1"], ["6", "p"], ["8", "p"], ["10", "pre"], ["14", "h2"],
  ]);
  expect(template.content.querySelector("a")?.getAttribute("href")).toBe("https://example.test");
});
