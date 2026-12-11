<script lang="ts">
  import { diffLines } from "diff";
  import type { ResolvedDiagramConfig } from "../diagram-config";
  import MermaidPreview from "./mermaid-preview.svelte";

  let { before, after, config, afterTitle, fillHeight = false }: {
    before: string;
    after: string;
    config: ResolvedDiagramConfig;
    afterTitle: string;
    fillHeight?: boolean;
  } = $props();

  let changes = $derived(diffLines(before, after, { timeout: 200 }));
</script>

<div class={fillHeight ? "flex min-h-full flex-col gap-3" : "grid gap-4"}>
  <div class={[
    "grid gap-3",
    fillHeight ? "min-h-[30rem] flex-1 grid-rows-2 sm:min-h-56 sm:grid-cols-2 sm:grid-rows-1" : "md:grid-cols-2",
  ]}>
    {#each [{ source: before, title: "Current diagram" }, { source: after, title: afterTitle }] as item (item.title)}
      <div class={["min-w-0", fillHeight ? "min-h-0" : "h-64"]}>
        {#if item.source.trim()}
          <MermaidPreview source={item.source} title={item.title} editorHidden={true} onToggleEditor={() => {}} {config} compact />
        {:else}
          <div class="border-border bg-muted/30 grid h-full content-center gap-1 rounded-xl border p-4 text-center text-xs">
            <p class="font-semibold">{item.title}</p>
            <p class="text-muted-foreground">Empty diagram</p>
          </div>
        {/if}
      </div>
    {/each}
  </div>

  <section class="min-w-0 shrink-0" aria-label="Source changes">
    <h3 class="mb-2 text-xs font-semibold">Source changes</h3>
    {#if before === after}
      <p class="text-muted-foreground text-xs">The source is identical.</p>
    {:else if changes}
      <!-- svelte-ignore a11y_no_noninteractive_tabindex (The scrollable diff needs keyboard focus.) -->
      <div class={[
        "bg-background overflow-auto rounded-xl border py-1 font-mono text-xs",
        fillHeight ? "max-h-[clamp(4rem,16dvh,12rem)]" : "max-h-60",
      ]} tabindex="0" role="region" aria-label="Line-by-line diff">
        {#each changes as change}
          {#each change.value.replace(/\n$/, "").split("\n") as line}
            <div class={[
              "min-w-max whitespace-pre px-2 py-0.5",
              change.added ? "bg-emerald-500/15 text-emerald-900 dark:text-emerald-200" :
              change.removed ? "bg-red-500/15 text-red-900 dark:text-red-200" : "text-muted-foreground",
            ]}><span class="inline-block w-4 select-none">{change.added ? "+" : change.removed ? "−" : " "}</span>{line}</div>
          {/each}
        {/each}
      </div>
    {:else}
      <p class="text-muted-foreground text-xs">The line comparison timed out. Both diagram previews are available above.</p>
    {/if}
  </section>
</div>
