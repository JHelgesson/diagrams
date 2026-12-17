<script lang="ts">
  import CircleAlertIcon from "@lucide/svelte/icons/circle-alert";
  import ClipboardIcon from "@lucide/svelte/icons/clipboard";
  import DownloadIcon from "@lucide/svelte/icons/download";
  import LocateFixedIcon from "@lucide/svelte/icons/locate-fixed";
  import MessageSquareIcon from "@lucide/svelte/icons/message-square";
  import PencilIcon from "@lucide/svelte/icons/pencil";
  import ScanIcon from "@lucide/svelte/icons/scan";
  import PanelLeftCloseIcon from "@lucide/svelte/icons/panel-left-close";
  import PanelLeftOpenIcon from "@lucide/svelte/icons/panel-left-open";
  import { onMount, type Snippet } from "svelte";
  import * as Alert from "$lib/components/ui/alert";
  import { Button } from "$lib/components/ui/button";
  import * as Card from "$lib/components/ui/card";
  import * as ContextMenu from "$lib/components/ui/context-menu";
  import { openContextMenuFromKeyboard } from "$lib/components/ui/context-menu/open-from-keyboard";
  import { Spinner } from "$lib/components/ui/spinner";
  import * as Tooltip from "$lib/components/ui/tooltip";
  import SvgViewport from "$lib/components/svg-viewport.svelte";
  import type { ResolvedDiagramConfig } from "../diagram-config";
  import { renderMermaid } from "../render-mermaid";
  import { indexFlowchartSource, isFlowchartDiagram, type FlowchartSource, type SourceRange } from "../flowchart-source";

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
    changedNodeIds,
    nodeActions,
    onCopyImage,
    onExportImage,
    onEditNodeLabel,
    onAskNode,
  }: {
    source: string;
    editorHidden?: boolean;
    onToggleEditor?: () => void;
    isRendering?: boolean;
    renderError?: string;
    renderedSvg?: string;
    config: ResolvedDiagramConfig;
    compact?: boolean;
    title?: string;
    onSourceHover?: (range: SourceRange | null) => void;
    onSourceReveal?: (range: SourceRange, renderedSource: string, id: string) => void;
    flowchartIndex?: { source: string; index: FlowchartSource };
    activeNodeId?: string;
    changedNodeIds?: ReadonlySet<string>;
    nodeActions?: Snippet;
    onCopyImage?: () => void;
    onExportImage?: () => void;
    onEditNodeLabel?: (id: string) => void;
    onAskNode?: (id: string, label?: string) => void;
  } = $props();

  let diagram = $state.raw<{ svg: string; source: string }>();
  let renderSequence = 0;
  let viewport = $state<ReturnType<typeof SvgViewport>>();
  let contextNode = $state.raw<{ id: string; range: SourceRange; source: string }>();
  let menuNode = $derived(contextNode?.source === source ? contextNode : undefined);
  let menuLabel = $derived(menuNode && flowchartIndex?.index.nodes.get(menuNode.id)?.label);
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

  function svgNodes(svg: SVGSVGElement) {
    return [...svg.querySelectorAll<SVGGElement>("g.node:not(.cluster)")];
  }

  function selectedElement(svg: SVGSVGElement) {
    if (!activeNodeId || flowchartIndex?.source !== source) return;
    return svgNodes(svg).find((node) => nodeIdForElement(node) === activeNodeId);
  }

  function changedElements(svg: SVGSVGElement) {
    const changed = changedNodeIds;
    if (!changed?.size || flowchartIndex?.source !== source) return [];
    return svgNodes(svg).filter((node) => changed.has(nodeIdForElement(node) ?? ""));
  }

  export function revealNode(id: string) {
    viewport?.revealElement((svg) => svgNodes(svg).find((node) => nodeIdForElement(node) === id));
  }

  function findInteractiveNode(target: Element) {
    const node = target.closest<SVGGElement>("g.node:not(.cluster)");
    return node && rangeForNode(node) ? node : null;
  }

  function prepareMenu(event: MouseEvent) {
    const node = event.target instanceof Element ? findInteractiveNode(event.target) : null;
    const id = node && nodeIdForElement(node);
    const range = node && rangeForNode(node);
    contextNode = id && range ? { id, range, source } : undefined;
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

        diagram = { svg, source: currentSource };
        flowchartIndex = onSourceReveal && isFlowchartDiagram(diagramType)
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

<Card.Root class={compact
  ? "h-full min-h-56 min-w-0 gap-0 rounded-lg border py-0 shadow-none ring-0"
  : "h-full min-h-0 min-w-0 gap-0 rounded-none py-0 shadow-none ring-0"}>
  <Card.Header class="flex h-9 shrink-0 items-center justify-between gap-2 border-b px-3 py-0 pb-0!">
    <Card.Title class="text-sm">{title}</Card.Title>
    {#if !compact && onToggleEditor}
    <div class="flex items-center gap-2">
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
                variant="ghost"
                size="icon-xs"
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
    </div>
    {/if}
  </Card.Header>

  {@render nodeActions?.()}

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
      <ContextMenu.Root>
      <ContextMenu.Trigger disabled={compact || !onToggleEditor}
        class={["absolute inset-0 z-10 transition-opacity", isRendering && "opacity-50"]}
        oncontextmenu={prepareMenu} onkeydown={onToggleEditor && !compact ? openContextMenuFromKeyboard : undefined}>
        <SvgViewport
          bind:this={viewport}
          svg={diagram.svg}
          ariaLabel={title}
          pickElement={flowchartIndex ? findInteractiveNode : undefined}
          {selectedElement}
          {changedElements}
          enableMinimap={!compact}
          onElementHover={(node) => onSourceHover?.(node ? rangeForNode(node) ?? null : null)}
          onElementActivate={(node) => {
            const range = rangeForNode(node);
            const id = nodeIdForElement(node);
            if (range && id) onSourceReveal?.(range, source, id);
          }}
        />
      </ContextMenu.Trigger>
      {#if !compact && onToggleEditor}
        <ContextMenu.Content class="workspace-menu">
          <ContextMenu.Label title={menuNode?.id}>{menuNode?.id ?? "Mermaid preview"}</ContextMenu.Label>
          {#if menuNode}
            {@const node = menuNode}
            <ContextMenu.Item onSelect={() => onSourceReveal?.(node.range, node.source, node.id)}>
              <LocateFixedIcon />Go to source
            </ContextMenu.Item>
            {#if menuLabel && onEditNodeLabel}
              <ContextMenu.Item onSelect={() => onEditNodeLabel?.(node.id)}><PencilIcon />Edit label…</ContextMenu.Item>
            {/if}
            {#if onAskNode}
              <ContextMenu.Item onSelect={() => onAskNode?.(node.id, menuLabel?.text)}><MessageSquareIcon />Ask Chat about this node</ContextMenu.Item>
            {/if}
            <ContextMenu.Separator />
          {/if}
          <ContextMenu.Item onSelect={() => viewport?.fitView()}><ScanIcon />Fit to view</ContextMenu.Item>
          {#if onCopyImage || onExportImage}
            <ContextMenu.Separator />
            {#if onCopyImage}
              <ContextMenu.Item onSelect={onCopyImage}><ClipboardIcon />Copy image</ContextMenu.Item>
            {/if}
            {#if onExportImage}
              <ContextMenu.Item onSelect={onExportImage}><DownloadIcon />Export PNG…</ContextMenu.Item>
            {/if}
          {/if}
        </ContextMenu.Content>
      {/if}
      </ContextMenu.Root>
    {:else}
      <div class="text-muted-foreground z-10 flex items-center gap-2 text-xs">
        <Spinner class="size-3.5" />
        Preparing preview
      </div>
    {/if}
  </Card.Content>
</Card.Root>
