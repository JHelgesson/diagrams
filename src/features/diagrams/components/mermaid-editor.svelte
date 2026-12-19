<script lang="ts">
  import { Editor, Node } from "@tiptap/core";
  import StarterKit from "@tiptap/starter-kit";
  import RotateCcwIcon from "@lucide/svelte/icons/rotate-ccw";
  import { onMount, type Snippet } from "svelte";
  import { Button } from "$lib/components/ui/button";
  import * as Card from "$lib/components/ui/card";
  import {
    getMermaidCompletionContext,
    getMermaidCompletions,
    type MermaidCompletionItem,
  } from "../mermaid-autocomplete";
  import { SourceHighlighting, type SourceLanguage } from "../mermaid-highlighting";
  import { MermaidLineNumbers } from "../mermaid-line-numbers";
  import { MermaidNodeHighlight, mermaidNodeHighlightKey } from "../mermaid-node-highlight";
  import type { SourceRange } from "../flowchart-source";

  const MermaidDocument = Node.create({
    name: "doc",
    topNode: true,
    content: "codeBlock",
  });

  let {
    value = $bindable(),
    scrollElement = $bindable(null),
    initialValue,
    language = "mermaid",
    onCursor,
    nodeNavigation,
    hideHeader = false,
  }: {
    value: string;
    scrollElement?: HTMLDivElement | null;
    initialValue: string;
    language?: SourceLanguage;
    onCursor?: (offset: number | undefined) => void;
    nodeNavigation?: Snippet;
    hideHeader?: boolean;
  } = $props();

  let editorElement: HTMLDivElement;
  let editor: Editor | undefined;
  let completionItems = $state<MermaidCompletionItem[]>([]);
  let activeCompletionIndex = $state(0);
  let completionPopupStyle = $state("");
  let lineNumberDigits = $derived(String(value.split("\n").length).length);
  let suppressNextAutocomplete = false;

  function escapeHtml(source: string) {
    return source
      .replaceAll("&", "&amp;")
      .replaceAll("<", "&lt;")
      .replaceAll(">", "&gt;");
  }

  function setEditorContent(source: string) {
    return editor?.commands.setContent(`<pre><code>${escapeHtml(source)}</code></pre>`) ?? false;
  }

  export function replaceSource(source: string) {
    closeAutocomplete();
    return setEditorContent(source);
  }

  export function insertSourceBlock(block: string) {
    if (!editor || editor.isDestroyed) return;
    const { doc, selection, tr } = editor.state;
    const before = doc.textBetween(0, selection.from);
    const after = doc.textBetween(selection.to, doc.content.size);
    const prefix = before ? "\n".repeat(Math.max(0, 2 - (before.match(/\n*$/)?.[0].length ?? 0))) : "";
    const suffix = after ? "\n".repeat(Math.max(0, 2 - (after.match(/^\n*/)?.[0].length ?? 0))) : "\n";
    editor.view.dispatch(tr.insertText(prefix + block + suffix).scrollIntoView());
  }

  export function highlightSource(range: SourceRange | null) {
    if (!editor || editor.isDestroyed) return;
    editor.view.dispatch(editor.state.tr.setMeta(mermaidNodeHighlightKey, range));
  }

  export function revealSource(range: SourceRange) {
    highlightSource(range);
    editorElement.querySelector(".mermaid-node-source-match")?.scrollIntoView({
      block: "center",
      inline: "nearest",
    });
  }

  export function goToSource(range: SourceRange) {
    editor?.chain().setTextSelection(range.from + 1).focus().scrollIntoView().run();
  }

  function reportCursor(currentEditor: Editor) {
    const selection = currentEditor.state.selection;
    onCursor?.(selection.empty && selection.$from.parent.type.name === "codeBlock" ? selection.$from.parentOffset : undefined);
  }

  export function resetSource() {
    closeAutocomplete();
    value = initialValue;
    setEditorContent(initialValue);
  }

  function closeAutocomplete() {
    completionItems = [];
    activeCompletionIndex = 0;
    completionPopupStyle = "";
  }

  function updateAutocomplete() {
    const currentEditor = editor;
    if (!currentEditor) return;

    if (suppressNextAutocomplete) {
      suppressNextAutocomplete = false;
      closeAutocomplete();
      return;
    }

    const { selection } = currentEditor.state;
    if (!selection.empty || selection.$from.parent.type.name !== "codeBlock") {
      closeAutocomplete();
      return;
    }

    const source = currentEditor.getText({ blockSeparator: "\n" });
    const cursorOffset = selection.$from.parentOffset;
    const nextCompletions = getMermaidCompletions(source, cursorOffset).slice(0, 8);

    if (nextCompletions.length === 0) {
      closeAutocomplete();
      return;
    }

    const cursorPosition = currentEditor.view.coordsAtPos(selection.from);
    completionItems = nextCompletions;
    activeCompletionIndex = Math.min(activeCompletionIndex, nextCompletions.length - 1);
    completionPopupStyle = `left: ${cursorPosition.left}px; top: ${cursorPosition.bottom + 6}px;`;
  }

  function acceptCompletion(item = completionItems[activeCompletionIndex]) {
    const currentEditor = editor;
    if (!currentEditor || !item) return false;

    const { selection } = currentEditor.state;
    if (!selection.empty || selection.$from.parent.type.name !== "codeBlock") {
      closeAutocomplete();
      return false;
    }

    const source = currentEditor.getText({ blockSeparator: "\n" });
    const context = getMermaidCompletionContext(source, selection.$from.parentOffset);
    if (!context) {
      closeAutocomplete();
      return false;
    }

    suppressNextAutocomplete = true;
    currentEditor.view.dispatch(
      currentEditor.state.tr.insertText(
        item.label,
        selection.from - context.prefix.length,
        selection.from,
      ),
    );
    currentEditor.commands.focus();
    closeAutocomplete();
    return true;
  }

  function insertEditorTab() {
    const currentEditor = editor;
    if (!currentEditor) return false;

    const { selection } = currentEditor.state;
    if (selection.$from.parent.type.name !== "codeBlock") return false;

    currentEditor.view.dispatch(
      currentEditor.state.tr.insertText("\t", selection.from, selection.to),
    );
    currentEditor.commands.focus();
    closeAutocomplete();
    return true;
  }

  function handleAutocompleteKeyDown(event: KeyboardEvent) {
    if (event.key === "Enter" && event.shiftKey && editor?.commands.newlineInCode()) {
      event.preventDefault();
      return true;
    }

    if (completionItems.length === 0) {
      if (event.key === "Tab" && !event.shiftKey) {
        event.preventDefault();
        return insertEditorTab();
      }

      return false;
    }

    if ((event.key === "Enter" || event.key === "Tab") && !event.shiftKey) {
      event.preventDefault();
      return acceptCompletion();
    }

    if (event.key === "ArrowDown") {
      event.preventDefault();
      activeCompletionIndex = (activeCompletionIndex + 1) % completionItems.length;
      return true;
    }

    if (event.key === "ArrowUp") {
      event.preventDefault();
      activeCompletionIndex =
        (activeCompletionIndex - 1 + completionItems.length) % completionItems.length;
      return true;
    }

    if (event.key === "Escape") {
      event.preventDefault();
      closeAutocomplete();
      return true;
    }

    return false;
  }

  function completionKindLabel(kind: MermaidCompletionItem["kind"]) {
    return kind === "identifier" ? "node" : kind;
  }

  onMount(() => {
    editor = new Editor({
      element: editorElement,
      extensions: [
        MermaidDocument,
        StarterKit.configure({
          document: false,
          trailingNode: false,
          codeBlock: {
            exitOnTripleEnter: false,
            exitOnArrowDown: false,
            HTMLAttributes: {
              spellcheck: "false",
            },
          },
        }),
        SourceHighlighting.configure({ language }),
        MermaidLineNumbers,
        MermaidNodeHighlight,
      ],
      enableInputRules: false,
      enablePasteRules: false,
      content: `<pre><code>${escapeHtml(value)}</code></pre>`,
      autofocus: language === "markdown" ? false : "end",
      editorProps: {
        attributes: {
          "aria-label": language === "likec4" ? "LikeC4 source" : language === "markdown" ? "Markdown source" : "Mermaid diagram source",
          class: "mermaid-source",
        },
        handleKeyDown: (_view, event) => language !== "markdown" && handleAutocompleteKeyDown(event),
        handlePaste(view, event) {
          const text = event.clipboardData?.getData("text/plain");
          if (!text) return false;

          view.dispatch(view.state.tr.insertText(text.replace(/\r\n?/g, "\n"))
            .setMeta("paste", true).setMeta("uiEvent", "paste").scrollIntoView());
          return true;
        },
        handleDOMEvents: {
          beforeinput(view, event) {
            if (event.inputType !== "insertText" || !event.data || !event.cancelable || event.isComposing || view.composing) return false;

            // Insert at the document selection even when recoloring rebuilt the text under the caret.
            event.preventDefault();
            view.dispatch(view.state.tr.insertText(event.data).scrollIntoView());
            return true;
          },
        },
      },
      onUpdate: ({ editor: currentEditor }) => {
        value = currentEditor.getText({ blockSeparator: "\n" });
        reportCursor(currentEditor);
        if (language === "mermaid") queueMicrotask(updateAutocomplete);
      },
      onSelectionUpdate: ({ editor: currentEditor }) => {
        reportCursor(currentEditor);
        if (language === "mermaid") queueMicrotask(updateAutocomplete);
      },
    });

    return () => editor?.destroy();
  });
</script>

<Card.Root class={["h-full min-h-0 min-w-0 gap-0 py-0 shadow-none ring-0", hideHeader ? "rounded-none" : "workspace-surface"]}>
  {#if !hideHeader}
    <Card.Header
      class="surface-header flex h-10 shrink-0 items-center justify-between gap-2 border-b px-3 py-0 pb-0!"
    >
      <Card.Title class="text-sm">{language === "likec4" ? "LikeC4 source" : language === "markdown" ? "Markdown source" : "Source"}</Card.Title>
      <div class="text-muted-foreground flex min-w-0 items-center gap-2 text-xs">
        {#if nodeNavigation}{@render nodeNavigation()}{/if}
        <Button variant="ghost" size="xs" class="rounded-md" onclick={resetSource}>
          <RotateCcwIcon data-icon="inline-start" />
          Reset
        </Button>
      </div>
    </Card.Header>
  {/if}

  <Card.Content bind:ref={scrollElement} class="min-h-0 min-w-0 flex-1 overflow-auto p-0 [overflow-anchor:none]">
    <div
      class="mermaid-editor-surface relative min-h-full"
      style:--line-number-digits={lineNumberDigits}
      bind:this={editorElement}
    ></div>
  </Card.Content>

</Card.Root>

{#if completionItems.length > 0}
  <div
    class="mermaid-completions"
    style={completionPopupStyle}
    role="listbox"
    aria-label="Mermaid autocomplete suggestions"
  >
    {#each completionItems as item, index (item.kind + item.label)}
      <button
        type="button"
        class:active={index === activeCompletionIndex}
        role="option"
        aria-selected={index === activeCompletionIndex}
        onmouseenter={() => (activeCompletionIndex = index)}
        onmousedown={(event) => {
          event.preventDefault();
          acceptCompletion(item);
        }}
      >
        <span>{item.label}</span>
        <small>{completionKindLabel(item.kind)}</small>
      </button>
    {/each}
  </div>
{/if}

<style>
  .mermaid-editor-surface {
    --mermaid-gutter-width: calc(max(2.25rem, var(--line-number-digits) * .5rem + 1rem) * var(--editor-text-scale, 1));
    --mermaid-source-font-size: calc(0.78rem * var(--editor-text-scale, 1));
    --mermaid-source-line-height: calc(var(--mermaid-source-font-size) * 1.65);
  }

  .mermaid-editor-surface::before {
    content: "";
    position: absolute;
    inset-block: 0;
    inset-inline-start: 0;
    width: var(--mermaid-gutter-width);
    border-inline-end: 1px solid var(--border);
    background: color-mix(in oklab, var(--muted) 20%, transparent);
    pointer-events: none;
  }

  :global(.mermaid-source) {
    --mermaid-comment: #657079;
    --mermaid-keyword: #6d3eaa;
    --mermaid-string: #006d64;
    --mermaid-number: #964516;
    --mermaid-name: #315998;
    position: relative;
    min-height: 100%;
    padding: .75rem;
    padding-inline-start: calc(var(--mermaid-gutter-width) + .75rem);
    font: var(--mermaid-source-font-size) / var(--mermaid-source-line-height) var(--font-mono);
    outline: none;
    caret-color: var(--primary);
  }

  :global(.dark .mermaid-source) {
    --mermaid-comment: #a4afb8;
    --mermaid-keyword: #cba7f6;
    --mermaid-string: #8ddbd0;
    --mermaid-number: #ffb078;
    --mermaid-name: #95bbff;
  }

  :global(.mermaid-source pre) {
    margin: 0;
    padding: 0;
    color: var(--foreground);
    background: transparent;
    font-family: var(--font-mono);
    font-size: var(--mermaid-source-font-size);
    line-height: var(--mermaid-source-line-height);
    white-space: pre-wrap;
    word-break: normal;
  }

  :global(.mermaid-source .mermaid-line-number) {
    position: absolute;
    inset-inline-start: 0;
    width: var(--mermaid-gutter-width);
    padding-inline-end: 0.65rem;
    color: var(--muted-foreground);
    font-size: calc(0.65rem * var(--editor-text-scale, 1));
    line-height: var(--mermaid-source-line-height);
    text-align: end;
    user-select: none;
    pointer-events: none;
  }

  :global(.mermaid-source code) {
    color: inherit;
    background: transparent;
  }

  :global(.mermaid-source .mermaid-node-source-match) {
    background-color: color-mix(in oklab, var(--ring) 40%, transparent);
    border-radius: 0.18em;
  }

  :global(.mermaid-source .ProseMirror-selectednode) {
    outline: 2px solid color-mix(in oklab, var(--primary) 35%, transparent);
    outline-offset: 4px;
  }

  .mermaid-completions {
    position: fixed;
    z-index: 50;
    min-width: 11rem;
    max-width: min(20rem, calc(100vw - 2rem));
    overflow: hidden;
    border: 1px solid var(--border);
    border-radius: 0.5rem;
    background: var(--popover);
    color: var(--popover-foreground);
    box-shadow: 0 12px 28px color-mix(in oklab, var(--foreground) 16%, transparent);
  }

  .mermaid-completions button {
    display: flex;
    width: 100%;
    align-items: center;
    justify-content: space-between;
    gap: 1rem;
    padding: 0.45rem 0.65rem;
    border: 0;
    color: inherit;
    background: transparent;
    font-family: var(--font-mono);
    font-size: 0.72rem;
    line-height: 1.2;
    text-align: left;
  }

  .mermaid-completions button:hover,
  .mermaid-completions button.active {
    background: var(--accent);
    color: var(--accent-foreground);
  }

  .mermaid-completions small {
    color: var(--muted-foreground);
    font-family: var(--font-sans);
    font-size: 0.62rem;
  }
</style>
