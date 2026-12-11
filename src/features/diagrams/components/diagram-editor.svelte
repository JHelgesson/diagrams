<script lang="ts">
  import { Handle, Pane, PaneGroup } from "$lib/components/ui/resizable";
  import { tick } from "svelte";
  import type { DiagramDocument } from "../diagram-document.svelte";
  import type { DiagramType } from "../diagram-types";
  import MermaidEditor from "./mermaid-editor.svelte";
  import MermaidPreview from "./mermaid-preview.svelte";
  import type { ResolvedDiagramConfig } from "../diagram-config";
  import type { SourceRange } from "../flowchart-source";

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
      />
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
        bind:isRendering={document.isRendering}
        bind:renderError={document.renderError}
        bind:renderedSvg={document.renderedSvg}
      />
    </Pane>
  </PaneGroup>
{/if}
