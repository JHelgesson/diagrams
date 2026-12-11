import { Extension } from "@tiptap/core";
import type { Node } from "@tiptap/pm/model";
import { Plugin } from "@tiptap/pm/state";
import { Decoration, DecorationSet } from "@tiptap/pm/view";

function numberLines(doc: Node) {
  const decorations: Decoration[] = [];
  let line = 0;

  function addNumber(position: number) {
    const number = String(++line);
    decorations.push(Decoration.widget(position, () => {
      const marker = document.createElement("span");
      marker.className = "mermaid-line-number";
      marker.setAttribute("aria-hidden", "true");
      marker.textContent = number;
      return marker;
    }, { key: number, side: -1, ignoreSelection: true }));
  }

  doc.descendants((node, position) => {
    if (!node.isTextblock) return;

    const start = position + 1;
    addNumber(start);
    node.forEach((child, offset) => {
      if (child.text) {
        for (const newline of child.text.matchAll(/\n/g)) {
          addNumber(start + offset + newline.index + 1);
        }
      } else if (child.type.name === "hardBreak") {
        addNumber(start + offset + child.nodeSize);
      }
    });
    return false;
  });
  return DecorationSet.create(doc, decorations);
}

export const MermaidLineNumbers = Extension.create({
  name: "mermaidLineNumbers",
  addProseMirrorPlugins() {
    return [new Plugin<DecorationSet>({
      state: {
        init: (_, { doc }) => numberLines(doc),
        apply: (transaction, previous) => transaction.docChanged ? numberLines(transaction.doc) : previous,
      },
      props: {
        decorations(state) {
          return this.getState(state);
        },
      },
    })];
  },
});
