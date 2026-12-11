<script lang="ts">
  import CircleAlertIcon from "@lucide/svelte/icons/circle-alert";
  import PanelLeftCloseIcon from "@lucide/svelte/icons/panel-left-close";
  import PanelLeftOpenIcon from "@lucide/svelte/icons/panel-left-open";
  import { onMount } from "svelte";
  import * as Alert from "$lib/components/ui/alert";
  import { Button } from "$lib/components/ui/button";
  import * as Card from "$lib/components/ui/card";
  import { Spinner } from "$lib/components/ui/spinner";
  import * as Tooltip from "$lib/components/ui/tooltip";
  import SvgViewport from "$lib/components/svg-viewport.svelte";
  import type { ResolvedDiagramConfig } from "../diagram-config";
  import { renderMermaid } from "../render-mermaid";
  import { indexFlowchartSource, type FlowchartSource, type SourceRange } from "../flowchart-source";

  const renderDebounceMs = 450;
  const uid = $props.id();

  let {
    source,
    editorHidden,
    onToggleEditor,
    isRendering = $bindable(true),
    renderError = $bindable(""),
    renderedSvg = $bindable(""),
    config,
    compact = false,
    title = "Diagram preview",
    onSourceHover,
    onSourceReveal,
    flowchartIndex = $bindable(),
    activeNodeId,
  }: {
    source: string;
    editorHidden: boolean;
    onToggleEditor: () => void;
    isRendering?: boolean;
    renderError?: string;
    renderedSvg?: string;
    config: ResolvedDiagramConfig;
    compact?: boolean;
    title?: string;
    onSourceHover?: (range: SourceRange | null) => void;
    onSourceReveal?: (range: SourceRange, renderedSource: string) => void;
    flowchartIndex?: { source: string; index: FlowchartSource };
    activeNodeId?: string;
  } = $props();

  let diagram = $state.raw<{ svg: string; source: string }>();
  let renderSequence = 0;
  let isReady = $state(false);

  function nodeIdForElement(node: SVGElement) {
    const renderPrefix = `${node.ownerSVGElement?.id}-`;
    const nodeId = node.id.startsWith(renderPrefix) ? node.id.slice(renderPrefix.length) : node.id;
    return node.dataset.id ?? /^flowchart-(.+)-\d+$/.exec(nodeId)?.[1];
  }

  function rangeForNode(node: SVGElement) {
    if (flowchartIndex?.source !== source) return;
    const id = nodeIdForElement(node);
    const locations = id && flowchartIndex.index.nodes.get(id);
    return locations ? locations.definition ?? locations.occurrences[0] : undefined;
  }

  function selectedElement(svg: SVGSVGElement) {
    if (!activeNodeId || flowchartIndex?.source !== source) return;
    return [...svg.querySelectorAll<SVGGElement>("g.node:not(.cluster)")]
      .find((node) => nodeIdForElement(node) === activeNodeId);
  }

  function findInteractiveNode(target: Element) {
    const node = target.closest<SVGGElement>("g.node:not(.cluster)");
    return node && rangeForNode(node) ? node : null;
  }

  onMount(() => {
    isReady = true;
  });

  $effect(() => {
    if (!isReady) return;

    const currentSource = source;
    const currentConfig = config;
    const currentSequence = ++renderSequence;

    const timeout = window.setTimeout(async () => {
      const renderId = `mermaid-preview-${uid}-${currentSequence}`;
      isRendering = true;

      try {
        const { svg, diagramType } = await renderMermaid(renderId, currentSource, currentConfig);

        if (currentSequence !== renderSequence) return;

        const isFlowchart = diagramType === "flowchart" || diagramType === "flowchart-v2" || diagramType === "flowchart-elk";
        diagram = { svg, source: currentSource };
        flowchartIndex = onSourceReveal && isFlowchart
          ? { source: currentSource, index: indexFlowchartSource(currentSource) }
          : undefined;
        renderedSvg = svg;
        renderError = "";
      } catch (error) {
        if (currentSequence !== renderSequence) return;

        renderError =
          error instanceof Error ? error.message : "Unable to render diagram.";
        flowchartIndex = undefined;
      } finally {
        if (currentSequence === renderSequence) {
          isRendering = false;
        }
      }
    }, renderDebounceMs);

    return () => {
      window.clearTimeout(timeout);
      renderSequence++;
    };
  });
</script>

<Card.Root class={compact ? "h-full min-h-56 min-w-0 gap-0 py-0 shadow-sm" : "h-full min-h-[30rem] min-w-0 gap-0 py-0 shadow-sm xl:min-h-0"}>
  <Card.Header class="border-b px-4 py-4 sm:px-5">
    <div>
      {#if !compact}
      <Card.Description class="mb-1 text-[0.65rem] font-semibold tracking-[0.16em] uppercase">
        Output
      </Card.Description>
      {/if}
      <Card.Title class="text-sm">{title}</Card.Title>
    </div>

    {#if !compact}
    <Card.Action class="flex items-center gap-2">
      {#if isRendering && diagram && !renderError}
        <span class="text-muted-foreground flex items-center gap-1.5 text-xs" role="status">
          <Spinner class="size-3.5" aria-hidden="true" /> Rendering…
        </span>
      {/if}
      <Tooltip.Provider>
        <Tooltip.Root>
          <Tooltip.Trigger>
            {#snippet child({ props })}
              <Button
                {...props}
                variant="outline"
                size="icon-sm"
                onclick={onToggleEditor}
                aria-label={editorHidden ? "Show editor" : "Hide editor"}
                aria-pressed={editorHidden}
              >
                {#if editorHidden}
                  <PanelLeftOpenIcon aria-hidden="true" />
                {:else}
                  <PanelLeftCloseIcon aria-hidden="true" />
                {/if}
              </Button>
            {/snippet}
          </Tooltip.Trigger>
          <Tooltip.Content>
            {editorHidden ? "Show editor" : "Hide editor"}
          </Tooltip.Content>
        </Tooltip.Root>
      </Tooltip.Provider>
    </Card.Action>
    {/if}
  </Card.Header>

  <Card.Content
    class="relative grid min-h-0 flex-1 place-items-center overflow-hidden bg-muted/20 p-0"
    style={config.common.background === "white" ? "background-color: white" : undefined}
  >
    <div
      class="pointer-events-none absolute inset-0 bg-[radial-gradient(circle,var(--border)_1px,transparent_1px)] [background-size:18px_18px]"
    ></div>

    {#if renderError}
      <Alert.Root variant="destructive" class="z-10 max-w-lg bg-background/95 shadow-sm">
        <CircleAlertIcon />
        <Alert.Title>Mermaid could not parse this diagram</Alert.Title>
        <Alert.Description
          class="max-h-32 overflow-auto whitespace-pre-wrap font-mono text-[0.65rem] leading-relaxed"
        >
          {renderError}
        </Alert.Description>
      </Alert.Root>
    {:else if diagram}
      <div class:opacity-50={isRendering} class="absolute inset-0 z-10 transition-opacity">
        <SvgViewport
          svg={diagram.svg}
          ariaLabel={title}
          pickElement={flowchartIndex ? findInteractiveNode : undefined}
          {selectedElement}
          enableMinimap={!compact}
          onElementHover={(node) => onSourceHover?.(node ? rangeForNode(node) ?? null : null)}
          onElementActivate={(node) => {
            const range = rangeForNode(node);
            if (range) onSourceReveal?.(range, source);
          }}
        />
      </div>
    {:else}
      <div class="text-muted-foreground z-10 flex items-center gap-2 text-xs">
        <Spinner class="size-3.5" />
        Preparing preview
      </div>
    {/if}
  </Card.Content>

  {#if !compact}<Card.Footer
    class="text-muted-foreground min-h-9 justify-end border-t px-4 text-[0.65rem]"
  >
    Updates as you type
  </Card.Footer>{/if}
</Card.Root>
