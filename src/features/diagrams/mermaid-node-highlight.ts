import { Extension } from "@tiptap/core";
import { Plugin, PluginKey } from "@tiptap/pm/state";
import { Decoration, DecorationSet } from "@tiptap/pm/view";
import type { SourceRange } from "./flowchart-source";

export const mermaidNodeHighlightKey = new PluginKey<DecorationSet>("mermaidNodeHighlight");

export const MermaidNodeHighlight = Extension.create({
  name: "mermaidNodeHighlight",
  addProseMirrorPlugins() {
    return [new Plugin<DecorationSet>({
      key: mermaidNodeHighlightKey,
      state: {
        init: () => DecorationSet.empty,
        apply(transaction, previous) {
          const range = transaction.getMeta(mermaidNodeHighlightKey) as SourceRange | null | undefined;
          if (transaction.docChanged || range === null) return DecorationSet.empty;
          if (!range) return previous;

          const { doc } = transaction;
          const block = doc.firstChild;
          if (block?.type.name !== "codeBlock" ||
              range.from < 0 || range.to <= range.from || range.to > block.content.size) {
            return DecorationSet.empty;
          }

          return DecorationSet.create(doc, [Decoration.inline(range.from + 1, range.to + 1, {
            class: "mermaid-node-source-match",
          })]);
        },
      },
      props: {
        decorations: (state) => mermaidNodeHighlightKey.getState(state),
      },
    })];
  },
});
