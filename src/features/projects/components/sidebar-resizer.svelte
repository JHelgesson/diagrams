<script lang="ts">
  import { innerWidth } from "svelte/reactivity/window";
  import { useSidebar } from "$lib/components/ui/sidebar";

  let { width = $bindable() }: { width: number } = $props();
  const sidebar = useSidebar();
  const key = "kumi.files.width";
  const minimum = 176;
  const initial = 256;

  function readWidth() {
    try {
      const stored = Number(localStorage.getItem(key));
      return Number.isFinite(stored) && stored >= minimum ? stored : initial;
    } catch {
      return initial;
    }
  }

  let preferred = $state(readWidth());
  let maximum = $derived(Math.max(minimum, Math.floor((innerWidth.current ?? 1024) / 2)));
  let drag = $state<{ id: number; offset: number; original: number }>();

  // Narrow windows constrain the panel without overwriting the user's preference.
  $effect(() => {
    width = Math.min(maximum, preferred);
  });

  function save(next: number) {
    preferred = next;
    try {
      localStorage.setItem(key, String(next));
    } catch {
      // The panel remains resizable when persistent storage is unavailable.
    }
  }

  function clamp(value: number) {
    return Math.max(minimum, Math.min(maximum, Math.round(value)));
  }

  function start(event: PointerEvent & { currentTarget: HTMLElement }) {
    if (!event.isPrimary || event.button !== 0 || drag) return;
    event.preventDefault();
    event.currentTarget.setPointerCapture(event.pointerId);
    drag = { id: event.pointerId, offset: event.clientX - width, original: preferred };
  }

  function resize(event: PointerEvent) {
    if (drag?.id === event.pointerId) preferred = clamp(event.clientX - drag.offset);
  }

  function finish(event: PointerEvent) {
    if (drag?.id !== event.pointerId) return;
    if (event.type === "pointerup") save(preferred);
    else preferred = drag.original;
    drag = undefined;
  }

  function keydown(event: KeyboardEvent) {
    if (drag) return;
    const step = event.shiftKey ? 40 : 10;
    switch (event.key) {
      case "ArrowLeft": save(clamp(width - step)); break;
      case "ArrowRight": save(clamp(width + step)); break;
      case "Home": save(minimum); break;
      case "End": save(maximum); break;
      case "Enter": save(initial); break;
      default: return;
    }
    event.preventDefault();
  }
</script>

{#if sidebar.open && !sidebar.isMobile}
  <!-- A focusable ARIA separator is a keyboard-operated window splitter. -->
  <!-- svelte-ignore a11y_no_noninteractive_tabindex, a11y_no_noninteractive_element_interactions -->
  <div
    role="separator"
    tabindex="0"
    aria-label="Resize Files sidebar"
    aria-orientation="vertical"
    aria-valuemin={minimum}
    aria-valuemax={maximum}
    aria-valuenow={width}
    aria-valuetext={width + " pixels"}
    title="Drag to resize Files · Double-click to reset"
    class="files-resizer relative z-30 -mx-1.5 flex w-3 shrink-0 touch-none cursor-col-resize items-center justify-center outline-none select-none"
    class:dragging={!!drag}
    onpointerdown={start}
    onpointermove={resize}
    onpointerup={finish}
    onpointercancel={finish}
    onlostpointercapture={finish}
    ondblclick={() => save(initial)}
    onkeydown={keydown}
  >
    <span class="bg-muted-foreground/45 h-6 w-1 rounded-full"></span>
  </div>
{/if}

<style>
  .files-resizer:is(:hover, :focus-visible, .dragging)::before {
    content: "";
    position: absolute;
    inset-block: 0;
    width: 2px;
    background: var(--primary);
  }

  .files-resizer:is(:hover, :focus-visible, .dragging) span {
    background: var(--primary);
  }

  /* Keep the fixed file panel and its layout spacer in sync during a drag. */
  :global([data-slot="sidebar"]:has(+ .files-resizer.dragging) > :is([data-slot="sidebar-gap"], [data-slot="sidebar-container"])) {
    transition: none;
  }
</style>
