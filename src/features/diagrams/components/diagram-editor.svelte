<script lang="ts">
  import { Handle, Pane, PaneGroup } from "$lib/components/ui/resizable";
  import { tick } from "svelte";
  import { MediaQuery } from "svelte/reactivity";
  import MessageSquareIcon from "@lucide/svelte/icons/message-square";
  import PencilIcon from "@lucide/svelte/icons/pencil";
  import XIcon from "@lucide/svelte/icons/x";
  import * as Dialog from "$lib/components/ui/dialog";
  import { Textarea } from "$lib/components/ui/textarea";
  import { Label } from "$lib/components/ui/label";
  import DiagramComparison from "./diagram-comparison.svelte";
  import DiagramComparisonDialog from "./diagram-comparison-dialog.svelte";
  import ChevronLeftIcon from "@lucide/svelte/icons/chevron-left";
  import ChevronRightIcon from "@lucide/svelte/icons/chevron-right";
  import LocateFixedIcon from "@lucide/svelte/icons/locate-fixed";
  import { Button } from "$lib/components/ui/button";
  import type { DiagramDocument } from "../diagram-document.svelte";
  import type { DiagramType } from "../diagram-types";
  import MermaidEditor from "./mermaid-editor.svelte";
  import MermaidPreview from "./mermaid-preview.svelte";
  import type { ResolvedDiagramConfig } from "../diagram-config";
  import { replaceFlowchartLabel, sourceLine, type FlowchartLabel, type FlowchartSource, type SourceRange } from "../flowchart-source";

  let {
    type,
    document,
    config,
    flowchartIndex = $bindable(),
    onAskNode,
    onCopyImage,
    onExportImage,
  }: {
    type: DiagramType;
    document: DiagramDocument;
    config: ResolvedDiagramConfig;
    flowchartIndex?: { source: string; index: FlowchartSource };
    onAskNode?: (id: string, label?: string) => void;
    onCopyImage?: () => void;
    onExportImage?: () => void;
  } = $props();

  let editorHidden = $state(false);
  let sourceEditor = $state<ReturnType<typeof MermaidEditor>>();
  const stacked = new MediaQuery("width < 48rem");
  let preview = $state<ReturnType<typeof MermaidPreview>>();
  let pinnedId = $state<string>();
  let pinnedNode = $derived(flowchartIndex?.source === document.source && pinnedId
    ? flowchartIndex.index.nodes.get(pinnedId) : undefined);
  let codeMatch = $state<{ source: string; range: SourceRange }>();
  let hover = $state<{ source: string; range: SourceRange }>();
  let labelEdit = $state<{ original: string; label: FlowchartLabel; replacement?: string }>();
  let labelInput = $state("");
  let labelError = $state("");
  let reviewedSvg = $state("");
  let pinnedRange = $derived(pinnedNode && (pinnedNode.definition ?? pinnedNode.occurrences[0]));

  $effect(() => {
    const match = codeMatch?.source === document.source ? codeMatch.range : null;
    const hoveredRange = hover?.source === document.source ? hover.range : null;
    if (!editorHidden) sourceEditor?.highlightSource(hoveredRange ?? pinnedRange ?? match);
  });
  let cursor = $state<number>();
  let activeOccurrence = $derived.by(() => {
    if (cursor === undefined || flowchartIndex?.source !== document.source) return;
    const position = cursor;
    return flowchartIndex.index.occurrences.find(({ from, to }) => position >= from && position <= to);
  });
  let activeNode = $derived(activeOccurrence && flowchartIndex?.index.nodes.get(activeOccurrence.id));

  function stepReference(delta: number) {
    if (!activeNode || !activeOccurrence) return;
    const items = activeNode.occurrences;
    const index = items.indexOf(activeOccurrence);
    sourceEditor?.goToSource(items[(index + delta + items.length) % items.length]);
  }

  export function replaceSource(source: string) {
    return sourceEditor?.replaceSource(source) ?? false;
  }

  function toggleEditor() {
    editorHidden = !editorHidden;
    hover = undefined;
  }

  async function revealSource(range: SourceRange, renderedSource: string, id?: string) {
    if (document.source !== renderedSource) return;
    pinnedId = id;
    codeMatch = id ? undefined : { source: renderedSource, range };
    hover = undefined;
    if (editorHidden) {
      editorHidden = false;
      await tick();
    }
    if (document.source === renderedSource) sourceEditor?.revealSource(range);
  }

  export async function revealNode(id: string) {
    const indexed = flowchartIndex;
    const node = indexed?.index.nodes.get(id);
    if (!indexed || !node || indexed.source !== document.source) return;
    await revealSource(node.definition ?? node.occurrences[0], indexed.source, id);
    preview?.revealNode(id);
  }

  export function revealCode(range: SourceRange, source: string) {
    return revealSource(range, source);
  }

  function editLabel(label: FlowchartLabel) {
    labelInput = label.text;
    labelError = "";
    labelEdit = { original: document.source, label };
  }

  function reviewLabel(event: SubmitEvent) {
    event.preventDefault();
    if (!labelEdit || labelInput.trim() === labelEdit.label.text.trim()) return;
    const replacement = replaceFlowchartLabel(labelEdit.original, labelEdit.label, labelInput);
    if (!replacement) return;
    reviewedSvg = "";
    labelEdit.replacement = replacement;
    labelError = "";
  }

  function applyLabel() {
    if (!labelEdit?.replacement || !reviewedSvg || labelEdit.original !== document.source) return;
    if (replaceSource(labelEdit.replacement)) labelEdit = undefined;
    else labelError = "The source editor is unavailable.";
  }
</script>

{#if type === "mermaid"}
  <PaneGroup
    direction={stacked.current ? "vertical" : "horizontal"}
    autoSaveId={stacked.current ? "diagram-workspace-stacked" : "diagram-workspace"}
    keyboardResizeBy={4}
    class="min-h-0 min-w-0 flex-1"
  >
    <Pane defaultSize={43} minSize={25} class={editorHidden ? "hidden" : "min-h-0 min-w-0"}>
      <MermaidEditor
        bind:this={sourceEditor}
        bind:value={document.source}
        initialValue={document.lastSavedSource}
        onCursor={(position) => (cursor = position)}
      >
        {#snippet nodeNavigation()}
          {#if activeNode && activeOccurrence}
            {@const definition = activeNode.definition ?? activeNode.occurrences[0]}
            <div class="flex min-w-0 items-center gap-1" aria-label="Node references">
              <span class="truncate" title={activeOccurrence.id}>{activeOccurrence.id}</span>
              <Button size="icon-xs" variant="ghost" title="Go to node definition" aria-label="Go to node definition" onclick={() => sourceEditor?.goToSource(definition)}><LocateFixedIcon /></Button>
              <Button size="icon-xs" variant="ghost" title="Previous node occurrence" aria-label="Previous node occurrence" disabled={activeNode.occurrences.length < 2} onclick={() => stepReference(-1)}><ChevronLeftIcon /></Button>
              <Button size="icon-xs" variant="ghost" title="Next node occurrence" aria-label="Next node occurrence" disabled={activeNode.occurrences.length < 2} onclick={() => stepReference(1)}><ChevronRightIcon /></Button>
              <span class="shrink-0 tabular-nums">{activeNode.occurrences.indexOf(activeOccurrence) + 1}/{activeNode.occurrences.length}</span>
            </div>
          {/if}
        {/snippet}
      </MermaidEditor>
    </Pane>
    <Handle
      withHandle
      disabled={editorHidden}
      aria-label="Resize editor and preview"
      aria-orientation={stacked.current ? "horizontal" : "vertical"}
      title="Drag to resize editor and preview"
      class={editorHidden
        ? "hidden"
        : "z-20 w-2 shrink-0 data-[direction=vertical]:h-2 [&>div]:bg-muted-foreground/45 hover:[&>div]:bg-primary data-[active=pointer]:[&>div]:bg-primary"}
    />
    <Pane defaultSize={57} minSize={32} class="min-h-0 min-w-0">
      <MermaidPreview
        bind:this={preview}
        title="Preview"
        source={document.source}
        {config}
        {editorHidden}
        onToggleEditor={toggleEditor}
        onSourceHover={(range) => (hover = range ? { source: document.source, range } : undefined)}
        onSourceReveal={revealSource}
        {onAskNode}
        {onCopyImage}
        {onExportImage}
        onEditNodeLabel={id => {
          if (flowchartIndex?.source !== document.source) return;
          const label = flowchartIndex.index.nodes.get(id)?.label;
          if (label) editLabel(label);
        }}
        bind:flowchartIndex
        activeNodeId={pinnedNode ? pinnedId : activeOccurrence?.id}
        bind:isRendering={document.isRendering}
        bind:renderError={document.renderError}
        bind:renderedSvg={document.renderedSvg}
      >
        {#snippet nodeActions()}
          {#if pinnedNode && pinnedId && pinnedRange}
            <div class="bg-primary/5 flex min-h-9 shrink-0 flex-wrap items-center gap-x-2 gap-y-0.5 border-b px-2 py-0.5 text-xs" aria-label="Selected node">
              <div class="flex min-w-0 flex-1 items-center gap-1.5">
                <strong class="min-w-0 truncate font-mono" title={pinnedId}>{pinnedId}</strong>
                {#if pinnedNode.label && pinnedNode.label.text !== pinnedId}
                  <span class="min-w-0 truncate" title={pinnedNode.label.text}>{pinnedNode.label.text}</span>
                {/if}
                <button type="button" class="text-muted-foreground shrink-0 rounded px-1 hover:underline"
                  onclick={() => pinnedRange && revealSource(pinnedRange, document.source, pinnedId)}>
                  Line {sourceLine(document.source, pinnedRange.from)}
                </button>
              </div>
              <div class="ml-auto flex shrink-0 items-center gap-0.5">
                {#if pinnedNode.label}
                  <Button size="xs" variant="outline" aria-label="Edit label" title="Edit label"
                    onclick={() => { if (pinnedNode?.label) editLabel(pinnedNode.label); }}>
                    <PencilIcon aria-hidden="true" />Edit label
                  </Button>
                {:else}
                  <Button size="xs" variant="outline" title="Edit this node in Mermaid source"
                    onclick={async () => {
                      if (!pinnedRange) return;
                      const range = pinnedRange;
                      await revealSource(range, document.source, pinnedId);
                      sourceEditor?.goToSource(range);
                    }}>
                    <PencilIcon aria-hidden="true" />Edit source
                  </Button>
                {/if}
                {#if onAskNode}
                  <Button size="xs" variant="ghost" aria-label="Ask Chat about this node" title="Ask Chat about this node"
                    onclick={() => { if (pinnedId) onAskNode?.(pinnedId, pinnedNode?.label?.text); }}>
                    <MessageSquareIcon aria-hidden="true" /><span class="hidden min-[1024px]:inline">Ask Chat</span>
                  </Button>
                {/if}
                <Button size="icon-xs" variant="ghost" onclick={() => (pinnedId = undefined)}
                  title="Clear selected node" aria-label="Clear selected node"><XIcon /></Button>
              </div>
            </div>
          {/if}
        {/snippet}
      </MermaidPreview>
    </Pane>
  </PaneGroup>
{/if}

<Dialog.Root open={Boolean(labelEdit)} onOpenChange={(open) => { if (!open) labelEdit = undefined; }}>
  {#if labelEdit?.replacement}
    {@const stale = labelEdit.original !== document.source}
    <DiagramComparisonDialog
      title="Review label change"
      description="Compare the diagrams before applying the new label."
      busy={false}
      error={stale ? "The source has changed. Open the comparison again." : labelError}
    >
      <DiagramComparison before={labelEdit.original} after={labelEdit.replacement} {config} afterTitle="New label"
        bind:afterSvg={reviewedSvg} />
      {#snippet actions()}
        <Button variant="outline" onclick={() => (labelEdit = undefined)}>Cancel</Button>
        <Button disabled={stale || !reviewedSvg} onclick={applyLabel}>Apply label</Button>
      {/snippet}
    </DiagramComparisonDialog>
  {:else if labelEdit}
    <Dialog.Content>
      <Dialog.Header>
        <Dialog.Title>Edit node label</Dialog.Title>
        <Dialog.Description>Use line breaks to split the label across rows.</Dialog.Description>
      </Dialog.Header>
      <form class="grid gap-3" onsubmit={reviewLabel}>
        <div class="grid gap-2">
          <Label for="node-label">Label</Label>
          <Textarea id="node-label" rows={3} class="min-h-24 font-mono" bind:value={labelInput} />
        </div>
        {#if labelError}<p class="text-destructive text-xs" role="alert">{labelError}</p>{/if}
        <Dialog.Footer>
          <Button type="button" variant="outline" onclick={() => (labelEdit = undefined)}>Cancel</Button>
          <Button type="submit" disabled={!labelInput.trim() || labelInput.trim() === labelEdit.label.text.trim()}>
            Review change
          </Button>
        </Dialog.Footer>
      </form>
    </Dialog.Content>
  {/if}
</Dialog.Root>
