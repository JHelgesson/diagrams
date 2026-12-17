<script lang="ts">
  import MinusIcon from "@lucide/svelte/icons/minus";
  import PlusIcon from "@lucide/svelte/icons/plus";
  import ScanIcon from "@lucide/svelte/icons/scan";
  import MapIcon from "@lucide/svelte/icons/map";
  import { Button } from "$lib/components/ui/button";
  import * as ButtonGroup from "$lib/components/ui/button-group";
  import * as Tooltip from "$lib/components/ui/tooltip";

  const MIN_SCALE = 0.25;
  const MAX_SCALE = 4;
  const SCALE_STEP = 0.2;
  const KEYBOARD_PAN_RATIO = 0.06;
  const CLICK_TOLERANCE = 4;
  const FIT_MARGIN = 16;
  const CONTROLS_INSET = 12;

  type ViewBox = {
    x: number;
    y: number;
    width: number;
    height: number;
  };

  let {
    svg,
    ariaLabel = "SVG preview",
    pickElement,
    onElementHover,
    onElementActivate,
    selectedElement,
    changedElements,
    enableMinimap = false,
  }: {
    svg: string;
    ariaLabel?: string;
    pickElement?: (target: Element) => SVGElement | null;
    onElementHover?: (element: SVGElement | null) => void;
    onElementActivate?: (element: SVGElement) => void;
    selectedElement?: (svg: SVGSVGElement) => SVGElement | undefined;
    changedElements?: (svg: SVGSVGElement) => SVGElement[];
    enableMinimap?: boolean;
  } = $props();

  let viewport: HTMLDivElement;
  let viewportWidth = $state(0);
  let viewportHeight = $state(0);
  let controlsWidth = $state(0);
  let controlsHeight = $state(0);
  let svgElement = $state<SVGSVGElement | null>(null);
  let baseViewBox = $state<ViewBox>({ x: 0, y: 0, width: 1, height: 1 });
  let scale = $state(1);
  // Keep the pan offset relative to the diagram when it is rendered again or the pane resizes.
  let panX = $state(0);
  let panY = $state(0);
  let activePointerId: number | null = null;
  let pointerX = 0;
  let pointerY = 0;
  let pressedElement: SVGElement | null = null;
  let hoveredElement = $state.raw<SVGElement | null>(null);
  let isPanning = $state(false);
  let showMinimap = $state(false);
  let minimapSvg = $state<SVGSVGElement>();
  let minimapImage = $state("");
  let minimapPointer: number | null = null;

  let scalePercent = $derived(Math.round(scale * 100));
  let canZoomIn = $derived(scale < MAX_SCALE);
  let canZoomOut = $derived(scale > MIN_SCALE);
  let fittedViewBox = $derived.by((): ViewBox => {
    if (!viewportWidth || !viewportHeight) return baseViewBox;

    const horizontalMargin = Math.min(FIT_MARGIN, viewportWidth / 4);
    const verticalMargin = Math.min(FIT_MARGIN, viewportHeight / 4);
    const availableWidth = viewportWidth - 2 * horizontalMargin;
    const widthScale = availableWidth / baseViewBox.width;
    const centeredScale = Math.min(widthScale, (viewportHeight - 2 * verticalMargin) / baseViewBox.height);
    const diagramRight = (viewportWidth + baseViewBox.width * centeredScale) / 2;
    const diagramBottom = (viewportHeight + baseViewBox.height * centeredScale) / 2;
    const controlsTop = viewportHeight - CONTROLS_INSET - controlsHeight;
    const controlsLeft = viewportWidth - CONTROLS_INSET - controlsWidth;

    // Keep the controls clear at fit zoom only when the centered diagram would reach that corner.
    const reachesControls = controlsWidth > 0 && controlsHeight > 0 && controlsTop > 2 * verticalMargin &&
      diagramRight > controlsLeft - horizontalMargin && diagramBottom > controlsTop - verticalMargin;
    const bottom = (reachesControls ? controlsTop : viewportHeight) - verticalMargin;
    const fitScale = Math.min(widthScale, (bottom - verticalMargin) / baseViewBox.height);
    const width = viewportWidth / fitScale;

    return {
      x: baseViewBox.x + (baseViewBox.width - width) / 2,
      y: baseViewBox.y + baseViewBox.height / 2 - (verticalMargin + bottom) / (2 * fitScale),
      width,
      height: viewportHeight / fitScale,
    };
  });
  let viewWidth = $derived(fittedViewBox.width / scale);
  let viewHeight = $derived(fittedViewBox.height / scale);
  let centerX = $derived(fittedViewBox.x + fittedViewBox.width / 2 + panX * baseViewBox.width);
  let centerY = $derived(fittedViewBox.y + fittedViewBox.height / 2 + panY * baseViewBox.height);
  let overviewX = $derived(Math.max(baseViewBox.x, centerX - viewWidth / 2));
  let overviewY = $derived(Math.max(baseViewBox.y, centerY - viewHeight / 2));
  let overviewWidth = $derived(Math.max(0, Math.min(baseViewBox.x + baseViewBox.width, centerX + viewWidth / 2) - overviewX));
  let overviewHeight = $derived(Math.max(0, Math.min(baseViewBox.y + baseViewBox.height, centerY + viewHeight / 2) - overviewY));

  $effect(() => {
    const node = svgElement && selectedElement?.(svgElement);
    if (!node) return;
    node.classList.add("svg-source-selected");
    return () => node.classList.remove("svg-source-selected");
  });

  $effect(() => {
    const nodes = svgElement && changedElements?.(svgElement);
    if (!nodes) return;
    for (const node of nodes) node.classList.add("svg-source-changed");
    return () => {
      for (const node of nodes) node.classList.remove("svg-source-changed");
    };
  });

  $effect(() => {
    if (!enableMinimap || !showMinimap || !svg) return;
    const url = URL.createObjectURL(new Blob([svg], { type: "image/svg+xml" }));
    minimapImage = url;
    return () => URL.revokeObjectURL(url);
  });

  function attachViewport(node: HTMLDivElement) {
    viewport = node;
    node.addEventListener("wheel", handleWheel, { passive: false });
    node.addEventListener("pointerdown", handlePointerDown);
    node.addEventListener("pointermove", handlePointerMove);
    node.addEventListener("pointerup", stopPanning);
    node.addEventListener("pointercancel", stopPanning);
    node.addEventListener("lostpointercapture", stopPanning);
    node.addEventListener("pointerleave", clearHover);
    node.addEventListener("keydown", handleKeydown);

    return {
      destroy() {
        node.removeEventListener("wheel", handleWheel);
        node.removeEventListener("pointerdown", handlePointerDown);
        node.removeEventListener("pointermove", handlePointerMove);
        node.removeEventListener("pointerup", stopPanning);
        node.removeEventListener("pointercancel", stopPanning);
        node.removeEventListener("lostpointercapture", stopPanning);
        node.removeEventListener("pointerleave", clearHover);
        node.removeEventListener("keydown", handleKeydown);
        clearHover();
      },
    };
  }

  function readViewBox(element: SVGSVGElement): ViewBox {
    const values = element
      .getAttribute("viewBox")
      ?.trim()
      .split(/[\s,]+/)
      .map(Number);

    if (
      values?.length === 4 &&
      values.every(Number.isFinite) &&
      values[2] > 0 &&
      values[3] > 0
    ) {
      return {
        x: values[0],
        y: values[1],
        width: values[2],
        height: values[3],
      };
    }

    const width = element.width.baseVal.value || 1;
    const height = element.height.baseVal.value || 1;
    return { x: 0, y: 0, width, height };
  }

  function updateRenderedSvg(node: HTMLElement, value: string) {
    clearHover();

    node.innerHTML = value;
    const nextSvg = node.querySelector<SVGSVGElement>("svg");
    if (!nextSvg) {
      svgElement = null;
      return;
    }

    baseViewBox = readViewBox(nextSvg);
    nextSvg.setAttribute("preserveAspectRatio", "xMidYMid meet");
    svgElement = nextSvg;
  }

  function renderSvg(node: HTMLElement, value: string) {
    updateRenderedSvg(node, value);

    return {
      update(nextValue: string) {
        updateRenderedSvg(node, nextValue);
      },
      destroy() {
        svgElement = null;
        node.replaceChildren();
      },
    };
  }

  $effect(() => {
    if (!svgElement) return;

    svgElement.setAttribute(
      "viewBox",
      `${centerX - viewWidth / 2} ${centerY - viewHeight / 2} ${viewWidth} ${viewHeight}`,
    );
  });

  function clampScale(nextScale: number) {
    return Math.min(MAX_SCALE, Math.max(MIN_SCALE, nextScale));
  }

  function clientToSvg(clientX: number, clientY: number) {
    const matrix = svgElement?.getScreenCTM();
    if (!matrix) return null;

    try {
      return new DOMPoint(clientX, clientY).matrixTransform(matrix.inverse());
    } catch {
      return null;
    }
  }

  function zoomAt(nextScale: number, clientX: number, clientY: number) {
    const clampedScale = clampScale(nextScale);
    if (clampedScale === scale) return;

    const cursor = clientToSvg(clientX, clientY);
    if (!cursor) return;

    const centerShift = 1 - scale / clampedScale;
    panX += (cursor.x - centerX) * centerShift / baseViewBox.width;
    panY += (cursor.y - centerY) * centerShift / baseViewBox.height;
    scale = clampedScale;
  }

  function zoomFromCenter(delta: number) {
    const bounds = viewport.getBoundingClientRect();
    zoomAt(
      scale + delta,
      bounds.left + bounds.width / 2,
      bounds.top + bounds.height / 2,
    );
  }

  export function fitView() {
    scale = 1;
    panX = 0;
    panY = 0;
  }

  function centerOn(x: number, y: number) {
    const { x: left, y: top, width, height } = baseViewBox;
    const targetX = Math.min(left + width, Math.max(left, x));
    const targetY = Math.min(top + height, Math.max(top, y));
    panX = (targetX - (fittedViewBox.x + fittedViewBox.width / 2)) / width;
    panY = (targetY - (fittedViewBox.y + fittedViewBox.height / 2)) / height;
  }

  export function revealElement(find: (svg: SVGSVGElement) => SVGElement | undefined) {
    const node = svgElement && find(svgElement);
    if (!node) return;
    const bounds = node.getBoundingClientRect();
    const visible = viewport.getBoundingClientRect();
    if (bounds.left >= visible.left && bounds.right <= visible.right &&
        bounds.top >= visible.top && bounds.bottom <= visible.bottom) return;
    const point = clientToSvg(bounds.left + bounds.width / 2, bounds.top + bounds.height / 2);
    if (point) centerOn(point.x, point.y);
  }

  function moveFromMinimap(event: PointerEvent) {
    if (event.pointerId !== minimapPointer) return;
    const matrix = minimapSvg?.getScreenCTM();
    if (!matrix) return;
    const point = new DOMPoint(event.clientX, event.clientY).matrixTransform(matrix.inverse());
    if (Number.isFinite(point.x) && Number.isFinite(point.y)) centerOn(point.x, point.y);
  }

  function startMinimapDrag(event: PointerEvent & { currentTarget: HTMLButtonElement }) {
    if (minimapPointer !== null || event.button !== 0) return;
    minimapPointer = event.pointerId;
    event.currentTarget.setPointerCapture(event.pointerId);
    moveFromMinimap(event);
  }

  function stopMinimapDrag(event: PointerEvent) {
    if (minimapPointer === event.pointerId) minimapPointer = null;
  }

  function handleWheel(event: WheelEvent) {
    event.preventDefault();
    const zoomFactor = Math.exp(-event.deltaY * 0.0015);
    zoomAt(scale * zoomFactor, event.clientX, event.clientY);
  }

  function interactiveElement(target: EventTarget | null) {
    if (!(target instanceof Element)) return null;
    const element = pickElement?.(target);
    return element && svgElement?.contains(element) ? element : null;
  }

  function setHover(element: SVGElement | null) {
    if (element === hoveredElement) return;
    hoveredElement = element;
    onElementHover?.(element);
  }

  function clearHover() {
    setHover(null);
  }

  function handlePointerDown(event: PointerEvent) {
    if (activePointerId !== null || event.button !== 0) return;

    event.preventDefault();
    activePointerId = event.pointerId;
    pointerX = event.clientX;
    pointerY = event.clientY;
    pressedElement = interactiveElement(event.target);
    isPanning = !pressedElement;
    if (event.pointerType !== "touch") setHover(pressedElement);
    viewport.setPointerCapture(event.pointerId);
  }

  function handlePointerMove(event: PointerEvent) {
    if (activePointerId === null) {
      if (event.pointerType !== "touch") setHover(interactiveElement(event.target));
      return;
    }
    if (event.pointerId !== activePointerId) return;

    if (pressedElement) {
      if (Math.hypot(event.clientX - pointerX, event.clientY - pointerY) < CLICK_TOLERANCE) return;
      pressedElement = null;
      isPanning = true;
      clearHover();
    }

    const previousPoint = clientToSvg(pointerX, pointerY);
    const currentPoint = clientToSvg(event.clientX, event.clientY);
    if (!previousPoint || !currentPoint) return;

    panX -= (currentPoint.x - previousPoint.x) / baseViewBox.width;
    panY -= (currentPoint.y - previousPoint.y) / baseViewBox.height;
    pointerX = event.clientX;
    pointerY = event.clientY;
  }

  function stopPanning(event: PointerEvent) {
    if (event.pointerId !== activePointerId) return;

    const clicked = event.type === "pointerup" && pressedElement &&
      Math.hypot(event.clientX - pointerX, event.clientY - pointerY) < CLICK_TOLERANCE &&
      svgElement?.contains(pressedElement) ? pressedElement : null;

    activePointerId = null;
    pressedElement = null;
    isPanning = false;

    if (viewport.hasPointerCapture(event.pointerId)) {
      viewport.releasePointerCapture(event.pointerId);
    }
    if (event.type === "pointerup" && event.pointerType !== "touch") {
      setHover(interactiveElement(document.elementFromPoint(event.clientX, event.clientY)));
    } else {
      clearHover();
    }
    if (clicked) onElementActivate?.(clicked);
  }

  function handleKeydown(event: KeyboardEvent) {
    switch (event.key) {
      case "+":
      case "=":
        event.preventDefault();
        zoomFromCenter(SCALE_STEP);
        break;
      case "-":
        event.preventDefault();
        zoomFromCenter(-SCALE_STEP);
        break;
      case "0":
        event.preventDefault();
        fitView();
        break;
      case "ArrowLeft":
        event.preventDefault();
        panX += viewWidth * KEYBOARD_PAN_RATIO / baseViewBox.width;
        break;
      case "ArrowRight":
        event.preventDefault();
        panX -= viewWidth * KEYBOARD_PAN_RATIO / baseViewBox.width;
        break;
      case "ArrowUp":
        event.preventDefault();
        panY += viewHeight * KEYBOARD_PAN_RATIO / baseViewBox.height;
        break;
      case "ArrowDown":
        event.preventDefault();
        panY -= viewHeight * KEYBOARD_PAN_RATIO / baseViewBox.height;
        break;
    }
  }
</script>

<div class="relative h-full w-full min-w-0 overflow-hidden">
  <!-- svelte-ignore a11y_no_noninteractive_tabindex -->
  <div
    use:attachViewport
    bind:clientWidth={viewportWidth}
    bind:clientHeight={viewportHeight}
    class={[
      "absolute inset-0 block h-full w-full touch-none overflow-hidden border-0 bg-transparent p-0 text-inherit select-none outline-none focus-visible:ring-2 focus-visible:ring-ring/40 focus-visible:ring-inset",
      isPanning ? "cursor-grabbing" : hoveredElement ? "cursor-pointer" : "cursor-grab",
    ]}
    role="application"
    tabindex="0"
    aria-label={ariaLabel}
  >
    <div class="svg-content h-full w-full" use:renderSvg={svg}></div>
  </div>

  {#if enableMinimap && showMinimap}
    <button type="button" class="border-border bg-background/95 focus-visible:ring-ring absolute right-3 top-3 z-20 h-24 w-36 touch-none cursor-crosshair overflow-hidden rounded-xl border p-1 shadow-sm focus-visible:ring-2 sm:h-28 sm:w-44"
      aria-label="Navigate minimap" title="Click or drag to move the viewport"
      onpointerdown={startMinimapDrag} onpointermove={moveFromMinimap} onpointerup={stopMinimapDrag}
      onpointercancel={stopMinimapDrag} onlostpointercapture={stopMinimapDrag} onkeydown={handleKeydown}
      onclick={(event) => { if (event.detail === 0) centerOn(baseViewBox.x + baseViewBox.width / 2, baseViewBox.y + baseViewBox.height / 2); }}>
      <svg bind:this={minimapSvg} viewBox={`${baseViewBox.x} ${baseViewBox.y} ${baseViewBox.width} ${baseViewBox.height}`} class="h-full w-full" aria-hidden="true">
        {#if minimapImage}
          <image href={minimapImage} x={baseViewBox.x} y={baseViewBox.y} width={baseViewBox.width} height={baseViewBox.height} />
        {/if}
        <rect x={overviewX} y={overviewY} width={overviewWidth} height={overviewHeight} vector-effect="non-scaling-stroke"
          class="fill-primary/15 stroke-ring" stroke-width="2" />
      </svg>
    </button>
  {/if}

  <Tooltip.Provider>
    <div
      class="absolute z-20"
      style:right={`${CONTROLS_INSET}px`}
      style:bottom={`${CONTROLS_INSET}px`}
      bind:clientWidth={controlsWidth}
      bind:clientHeight={controlsHeight}
    >
      <ButtonGroup.Root
        class="overflow-hidden rounded-4xl bg-background/95 shadow-md backdrop-blur"
        aria-label="SVG zoom controls"
      >
        {#if enableMinimap}
          <Button variant="outline" size="icon-sm" onclick={() => (showMinimap = !showMinimap)}
            aria-label="Minimap" title={showMinimap ? "Hide minimap" : "Show minimap"} aria-pressed={showMinimap}>
            <MapIcon aria-hidden="true" />
          </Button>
        {/if}
        <Tooltip.Root>
          <Tooltip.Trigger>
            {#snippet child({ props })}
              <Button
                {...props}
                variant="outline"
                size="icon-sm"
                disabled={!canZoomOut}
                onclick={() => zoomFromCenter(-SCALE_STEP)}
                aria-label="Zoom out"
              >
                <MinusIcon aria-hidden="true" />
              </Button>
            {/snippet}
          </Tooltip.Trigger>
          <Tooltip.Content>Zoom out</Tooltip.Content>
        </Tooltip.Root>

        <div
          class="border-border flex min-w-14 items-center justify-center border-y bg-background px-2 text-[0.65rem] font-medium tabular-nums"
          aria-live="polite"
          aria-label={`Zoom ${scalePercent}%`}
        >
          {scalePercent}%
        </div>

        <Tooltip.Root>
          <Tooltip.Trigger>
            {#snippet child({ props })}
              <Button
                {...props}
                variant="outline"
                size="icon-sm"
                disabled={!canZoomIn}
                onclick={() => zoomFromCenter(SCALE_STEP)}
                aria-label="Zoom in"
              >
                <PlusIcon aria-hidden="true" />
              </Button>
            {/snippet}
          </Tooltip.Trigger>
          <Tooltip.Content>Zoom in</Tooltip.Content>
        </Tooltip.Root>

        <Tooltip.Root>
          <Tooltip.Trigger>
            {#snippet child({ props })}
              <Button
                {...props}
                variant="outline"
                size="icon-sm"
                onclick={fitView}
                aria-label="Fit SVG to view"
              >
                <ScanIcon aria-hidden="true" />
              </Button>
            {/snippet}
          </Tooltip.Trigger>
          <Tooltip.Content>Fit to view</Tooltip.Content>
        </Tooltip.Root>
      </ButtonGroup.Root>
    </div>
  </Tooltip.Provider>
</div>

<style>
  .svg-content :global(.svg-source-changed > :is(.label-container, .outer-path)) {
    stroke: var(--color-amber-600) !important;
    stroke-width: 2.5px !important;
  }

  .svg-content :global(.svg-source-changed) {
    filter: drop-shadow(0 0 3px var(--color-amber-400));
  }

  .svg-content :global(.svg-source-selected > :is(.label-container, .outer-path)) {
    stroke: var(--primary) !important;
    stroke-width: 3px !important;
  }

  .svg-content :global(.svg-source-selected) {
    filter: drop-shadow(0 0 3px var(--ring));
  }

  .svg-content :global(svg) {
    display: block;
    width: 100% !important;
    height: 100% !important;
    max-width: none !important;
    max-height: none !important;
    filter: drop-shadow(0 0.75rem 1.25rem rgb(15 23 42 / 0.06));
  }
</style>
