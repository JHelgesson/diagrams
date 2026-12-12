<script lang="ts">
  import { tick } from "svelte";
  import { diffLines } from "diff";
  import { sourceLine, type FlowchartNodeSource, type FlowchartSource, type SourceRange } from "../flowchart-source";
  import type { ResolvedDiagramConfig } from "../diagram-config";
  import MermaidPreview from "./mermaid-preview.svelte";

  type IndexedSource = { source: string; index: FlowchartSource };
  type DiffRow = { text: string; kind: "added" | "removed" | "context"; before?: number; after?: number };

  let { before, after, config, afterTitle, afterSvg = $bindable("") }: {
    before: string;
    after: string;
    config: ResolvedDiagramConfig;
    afterTitle: string;
    afterSvg?: string;
  } = $props();

  let beforeIndex = $state.raw<IndexedSource>();
  let afterIndex = $state.raw<IndexedSource>();
  let selection = $state<{ id: string; row?: number }>();
  let diff = $state<HTMLDivElement>();
  let rows = $derived.by(() => {
    const changes = diffLines(before, after, { timeout: 200 });
    if (!changes) return;
    let oldLine = 1;
    let newLine = 1;
    return changes.flatMap((change): DiffRow[] =>
      change.value.replace(/\n$/, "").split("\n").map((text) => ({
        text,
        kind: change.added ? "added" : change.removed ? "removed" : "context",
        before: change.added ? undefined : oldLine++,
        after: change.removed ? undefined : newLine++,
      })),
    );
  });

  function definitionText(source: string, node: FlowchartNodeSource | undefined) {
    return node?.definition ? source.slice(node.definition.from, node.definition.to) : "";
  }

  let changedNodeIds = $derived.by(() => {
    if (beforeIndex?.source !== before || afterIndex?.source !== after) return;
    const oldNodes = beforeIndex.index.nodes;
    const newNodes = afterIndex.index.nodes;
    return new Set([...oldNodes.keys(), ...newNodes.keys()].filter((id) =>
      !oldNodes.has(id) || !newNodes.has(id) ||
      definitionText(before, oldNodes.get(id)) !== definitionText(after, newNodes.get(id)),
    ));
  });

  async function revealDiff(range: SourceRange, source: string, id: string, side: "before" | "after") {
    const index = side === "before" ? beforeIndex : afterIndex;
    if (index?.source !== source) return;
    const startLine = sourceLine(source, range.from);
    const endLine = sourceLine(source, Math.max(range.from, range.to - 1));
    const references = new Set(index.index.nodes.get(id)?.occurrences.map((entry) => sourceLine(source, entry.from)));
    const inDefinition = (row: DiffRow) => {
      const line = row[side];
      return line !== undefined && line >= startLine && line <= endLine;
    };
    const changedDefinition = rows?.findIndex((row) => row.kind !== "context" && inDefinition(row)) ?? -1;
    const changedReference = rows?.findIndex((row) => row.kind !== "context" && references.has(row[side] ?? 0)) ?? -1;
    const row = changedDefinition >= 0 ? changedDefinition : changedReference >= 0 ? changedReference : rows?.findIndex(inDefinition);
    selection = { id, row };
    await tick();
    const target = diff?.querySelector<HTMLElement>("[data-selected-diff-row]");
    if (diff && target) {
      diff.scrollTop += target.getBoundingClientRect().top - diff.getBoundingClientRect().top -
        (diff.clientHeight - target.offsetHeight) / 2;
    }
  }
</script>

{#snippet empty(title: string)}
  <div class="border-border bg-muted/30 grid h-full content-center gap-1 rounded-lg border p-4 text-center text-xs">
    <p class="font-semibold">{title}</p>
    <p class="text-muted-foreground">Empty diagram</p>
  </div>
{/snippet}

<div class="flex min-h-full flex-col gap-3">
  <div class="grid min-h-[30rem] flex-1 grid-rows-2 gap-3 sm:min-h-56 sm:grid-cols-2 sm:grid-rows-1">
    <div class="min-h-0 min-w-0">
      {#if before.trim()}
        <MermaidPreview source={before} title="Current diagram" {config} compact bind:flowchartIndex={beforeIndex}
          activeNodeId={selection?.id} {changedNodeIds}
          onSourceReveal={(range, source, id) => revealDiff(range, source, id, "before")} />
      {:else}
        {@render empty("Current diagram")}
      {/if}
    </div>
    <div class="min-h-0 min-w-0">
      {#if after.trim()}
        <MermaidPreview source={after} title={afterTitle} {config} compact bind:flowchartIndex={afterIndex}
          activeNodeId={selection?.id} {changedNodeIds} bind:renderedSvg={afterSvg}
          onSourceReveal={(range, source, id) => revealDiff(range, source, id, "after")} />
      {:else}
        {@render empty(afterTitle)}
      {/if}
    </div>
  </div>

  <section class="min-w-0 shrink-0" aria-label="Source changes">
    <div class="mb-1.5 flex flex-wrap items-center gap-x-3 gap-y-1">
      <h3 class="text-xs font-semibold">Source changes</h3>
      {#if changedNodeIds?.size}
        <span class="text-muted-foreground flex items-center gap-1.5 text-xs">
          <span class="size-2 rounded-full bg-amber-500" aria-hidden="true"></span>
          {changedNodeIds.size} {changedNodeIds.size === 1 ? "changed node" : "changed nodes"}
        </span>
      {/if}
      {#if selection}
        <span class="text-muted-foreground font-mono text-xs">Node {selection.id}</span>
      {/if}
    </div>
    {#if before === after}
      <p class="text-muted-foreground text-xs">The source is identical.</p>
    {:else if rows}
      <!-- svelte-ignore a11y_no_noninteractive_tabindex (The scrollable diff needs keyboard focus.) -->
      <div bind:this={diff} class="bg-background max-h-[clamp(4rem,16dvh,12rem)] overflow-auto rounded-lg border py-1 font-mono text-xs"
        tabindex="0" role="region" aria-label="Line-by-line diff">
        {#each rows as row, index}
          <div data-selected-diff-row={selection?.row === index ? "" : undefined} class={[
            "min-w-max whitespace-pre px-2 py-0.5",
            row.kind === "added" ? "bg-emerald-500/15 text-emerald-900 dark:text-emerald-200" :
            row.kind === "removed" ? "bg-red-500/15 text-red-900 dark:text-red-200" : "text-muted-foreground",
            selection?.row === index && "outline-primary -outline-offset-2 outline-2",
          ]}><span class="inline-block w-8 text-right opacity-65 select-none">{row.before ?? ""}</span><span class="inline-block w-8 text-right opacity-65 select-none">{row.after ?? ""}</span><span class="inline-block w-6 text-center select-none">{row.kind === "added" ? "+" : row.kind === "removed" ? "−" : " "}</span>{row.text}</div>
        {/each}
      </div>
    {:else}
      <p class="text-muted-foreground text-xs">The line comparison timed out. Both diagram previews are available above.</p>
    {/if}
  </section>
</div>
