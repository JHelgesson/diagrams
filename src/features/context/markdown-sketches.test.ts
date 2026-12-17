// @vitest-environment jsdom
import { expect, it } from "vitest";
import { parseMarkdownDocument, sketchReference, withSketchImages } from "./markdown-sketches";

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
