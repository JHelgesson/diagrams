import { createHighlighterCoreSync } from "@shikijs/core";
import { createJavaScriptRegexEngine } from "@shikijs/engine-javascript";
import mermaidGrammars from "@shikijs/langs/mermaid";
import markdownGrammars from "@shikijs/langs/markdown";
import { Extension } from "@tiptap/core";
import type { Node } from "@tiptap/pm/model";
import { Plugin } from "@tiptap/pm/state";
import { Decoration, DecorationSet } from "@tiptap/pm/view";

const [grammar] = mermaidGrammars;
const diagram = grammar.repository?.mermaid;
const flowchartHeader = String.raw`^\s*(graph|flowchart(?:-elk)?|swimlane-beta)(?=[ \t;]|$)(?:[ \t]+(TB|TD|BT|RL|LR|BR)(?=[ \t;]|$))?`;
const mermaid = {
  ...grammar,
  repository: {
    ...grammar.repository,
    mermaid: {
      ...diagram,
      // Reuse flowchart highlighting for its other declarations and same-line statements.
      patterns: diagram?.patterns?.map((rule) => typeof rule.begin === "string" && rule.begin.includes("(graph|flowchart)")
        ? { ...rule, begin: flowchartHeader }
        : rule),
    },
  },
  patterns: [
    { match: "%%.*", name: "comment.line.mermaid" },
    ...grammar.patterns,
    { match: String.raw`^\s*[a-z][\w-]*-beta(?=\s|$)`, name: "keyword.control.mermaid" },
    { match: String.raw`"(?:\\.|[^"\\])*"`, name: "string.quoted.double.mermaid" },
    { match: String.raw`\b\d+(?:\.\d+)?\b`, name: "constant.numeric.mermaid" },
  ],
};

const foreground = "var(--foreground)";
const theme = "mermaid-source";
const highlighter = createHighlighterCoreSync({
  engine: createJavaScriptRegexEngine(),
  langs: [mermaid, ...markdownGrammars.map((grammar) => ({ ...grammar, embeddedLangs: [] }))],
  themes: [{
    name: theme,
    fg: foreground,
    settings: [
      { scope: ["markup.heading", "markup.bold", "markup.italic", "punctuation.definition.list"], settings: { foreground: "var(--mermaid-keyword)" } },
      { scope: ["markup.inline.raw", "markup.fenced_code", "markup.underline.link"], settings: { foreground: "var(--mermaid-string)" } },
      { scope: "comment", settings: { foreground: "var(--mermaid-comment)" } },
      { scope: ["keyword", "storage.type"], settings: { foreground: "var(--mermaid-keyword)" } },
      { scope: "string", settings: { foreground: "var(--mermaid-string)" } },
      { scope: "constant.numeric", settings: { foreground: "var(--mermaid-number)" } },
      { scope: "entity.name.function", settings: { foreground: "var(--mermaid-name)" } },
    ],
  }],
});

function highlight(doc: Node, lang: "mermaid" | "markdown") {
  const decorations: Decoration[] = [];
  doc.descendants((node, position) => {
    if (node.type.name !== "codeBlock") return;

    const lines = highlighter.codeToTokensBase(node.textContent, { lang, theme });
    for (const token of lines.flat()) {
      if (!token.color || token.color === foreground || !token.content.trim()) continue;
      const from = position + 1 + token.offset;
      decorations.push(Decoration.inline(from, from + token.content.length, {
        style: `color: ${token.color}`,
      }));
    }
    return false;
  });
  return DecorationSet.create(doc, decorations);
}

export const SourceHighlighting = Extension.create<{ language: "mermaid" | "markdown" }>({
  name: "sourceHighlighting",
  addOptions() {
    return { language: "mermaid" };
  },
  addProseMirrorPlugins() {
    const language = this.options.language;
    return [new Plugin<DecorationSet>({
      state: {
        init: (_, { doc }) => highlight(doc, language),
        apply: (transaction, previous) => transaction.docChanged ? highlight(transaction.doc, language) : previous,
      },
      props: {
        decorations(state) {
          return this.getState(state);
        },
      },
    })];
  },
});
