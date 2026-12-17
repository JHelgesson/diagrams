<script lang="ts">
  import { present, type Camera } from "./preview";
  import type { Analysis } from "./analysis";

  let { before, after, view, linked, onView, title }: {
    before: Analysis; after: Analysis; view: string; linked: boolean;
    onView: (id: string) => void; title: string;
  } = $props();

  let left = $state<HTMLDivElement>();
  let right = $state<HTMLDivElement>();
  let leader = -1;
  let cameras: (Camera | undefined)[] = [];

  $effect(() => {
    const id = view;
    const pair = [left,right].map((host,i) => {
      const data = (i ? after : before).data;
      if (!host || !data) return;
      const preview = present(host,data,onView,camera => cameras[i] = camera);
      preview.render(id);
      return preview;
    });
    return () => { cameras = []; pair.forEach(item => item?.destroy()); };
  });

  // Synchronize React Flow cameras only after a gesture, preserving initial fit.
  function follow(host: HTMLElement, index: number) {
    const activate = () => { leader = index; };
    host.addEventListener("pointerdown",activate,true);
    host.addEventListener("wheel",activate,true);
    const observer = new MutationObserver(() => {
      const origin = cameras[index], other = cameras[1-index];
      if (!linked || leader !== index || !origin || !other) return;
      const a = origin.getViewport(), b = other.getViewport();
      if (a.x !== b.x || a.y !== b.y || a.zoom !== b.zoom) void other.setViewport(a);
    });
    let attempts = 0;
    const timer = setInterval(() => {
      if (++attempts >= 60) clearInterval(timer);
      const target = host.querySelector("[data-likec4-instance]")?.shadowRoot?.querySelector(".react-flow__viewport");
      if (target) {
        clearInterval(timer);
        observer.observe(target,{attributes:true,attributeFilter:["style"]});
      }
    },150);
    return { destroy() {
      observer.disconnect();
      clearInterval(timer);
      host.removeEventListener("pointerdown",activate,true);
      host.removeEventListener("wheel",activate,true);
    }};
  }
</script>

<div class="grid min-h-0 flex-1 gap-2 md:grid-cols-2">
  {#each [before,after] as analysis, index}
    <section class="flex min-h-0 min-w-0 flex-col overflow-hidden rounded-lg border">
      <h3 class="bg-muted/40 border-b px-3 py-2 text-xs font-semibold">{index ? title : "Current model"}</h3>
      {#if analysis.error || !analysis.views?.some(item => item.id === view)}
        <p class="text-muted-foreground m-auto max-w-md p-4 text-xs">{analysis.error || "This view does not exist in this version."}</p>
      {:else if index === 0}
        <div class="relative isolate min-h-0 flex-1" use:follow={0} bind:this={left}></div>
      {:else}
        <div class="relative isolate min-h-0 flex-1" use:follow={1} bind:this={right}></div>
      {/if}
    </section>
  {/each}
</div>
