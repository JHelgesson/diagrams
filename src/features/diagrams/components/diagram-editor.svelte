<script lang="ts">
  import { Handle, Pane, PaneGroup } from "$lib/components/ui/resizable";
  import { tick } from "svelte";
  import ChevronLeftIcon from "@lucide/svelte/icons/chevron-left";
  import ChevronRightIcon from "@lucide/svelte/icons/chevron-right";
  import LocateFixedIcon from "@lucide/svelte/icons/locate-fixed";
  import { Button } from "$lib/components/ui/button";
  import type { DiagramDocument } from "../diagram-document.svelte";
  import type { DiagramType } from "../diagram-types";
  import MermaidEditor from "./mermaid-editor.svelte";
  import MermaidPreview from "./mermaid-preview.svelte";
  import type { ResolvedDiagramConfig } from "../diagram-config";
  import type { FlowchartSource, SourceRange } from "../flowchart-source";

  let {
    type,
    document,
    config,
  }: {
    type: DiagramType;
    document: DiagramDocument;
    config: ResolvedDiagramConfig;
  } = $props();

  let editorHidden = $state(false);
  let sourceEditor = $state<ReturnType<typeof MermaidEditor>>();
  let flowchartIndex = $state.raw<{ source: string; index: FlowchartSource }>();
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
    if (editorHidden) sourceEditor?.highlightSource(null);
  }

  async function revealSource(range: SourceRange, renderedSource: string) {
    if (editorHidden) {
      editorHidden = false;
      await tick();
    }
    if (document.source === renderedSource) sourceEditor?.revealSource(range);
  }
</script>

{#if type === "mermaid"}
  <PaneGroup
    direction="horizontal"
    autoSaveId="diagram-workspace"
    class="min-h-0 min-w-0 flex-1 max-xl:block! max-xl:space-y-3 max-xl:overflow-y-auto!"
  >
    <Pane defaultSize={43} minSize={25} class={editorHidden ? "hidden" : "min-w-0 p-px"}>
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
          {:else}
            <span>Mermaid syntax</span>
          {/if}
        {/snippet}
      </MermaidEditor>
    </Pane>
    <Handle
      withHandle
      disabled={editorHidden}
      aria-label="Resize editor and preview"
      aria-orientation="vertical"
      title="Drag to resize editor and preview"
      class={editorHidden
        ? "hidden"
        : "hidden w-3 shrink-0 bg-transparent xl:flex [&>div]:bg-muted-foreground/50 hover:[&>div]:bg-foreground data-[active=pointer]:[&>div]:bg-foreground"}
    />
    <Pane defaultSize={57} minSize={32} class="min-w-0 p-px">
      <MermaidPreview
        source={document.source}
        {config}
        {editorHidden}
        onToggleEditor={toggleEditor}
        onSourceHover={(range) => {
          if (!editorHidden) sourceEditor?.highlightSource(range);
        }}
        onSourceReveal={revealSource}
        bind:flowchartIndex
        activeNodeId={editorHidden ? undefined : activeOccurrence?.id}
        bind:isRendering={document.isRendering}
        bind:renderError={document.renderError}
        bind:renderedSvg={document.renderedSvg}
      />
    </Pane>
  </PaneGroup>
{/if}
