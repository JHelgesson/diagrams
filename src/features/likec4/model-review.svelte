<script lang="ts">
  import { onMount } from "svelte";
  import { diffLines } from "diff";
  import { Button } from "$lib/components/ui/button";
  import * as Dialog from "$lib/components/ui/dialog";
  import { errorMessage, type DiagramVersion } from "@/api/projects";
  import DiagramComparisonDialog from "@/features/diagrams/components/diagram-comparison-dialog.svelte";
  import ModelComparison from "./model-comparison.svelte";
  import { analyze, compareViews, type Analysis, type Sources } from "./analysis";
  import { changedFiles, type Proposal } from "./proposals";
  import type { ModelSession } from "./session.svelte";

  let { session, sources, proposal, validated, activeView, flush, onClose, onApplied, onFix }: {
    session: ModelSession; sources: Sources; proposal?: Proposal; validated?: Analysis; activeView: string;
    flush: () => Promise<boolean>; onClose: () => void;
    onApplied: (sources: Sources) => Promise<void>; onFix: (message: string) => void;
  } = $props();

  let versions = $state.raw<DiagramVersion[]>([]);
  let version = $state<number>();
  let error = $state("");
  let saving = $state(false);
  let file = $state("");
  let view = $state("");
  let linked = $state(true);
  let visual = $state(true);
  let before = $state.raw<Analysis>();
  let after = $state.raw<Analysis>();
  let snapshot = $derived(versions.find(v => v.id === version));
  let candidate: Sources | undefined = $derived(proposal?.after ?? (snapshot && JSON.parse(snapshot.source)));
  let next = $derived(after?.correction?.sources ?? candidate);
  let stale = $derived(!!proposal && changedFiles(proposal.before,sources).length > 0);
  let files = $derived(next ? changedFiles(sources,next) : []);
  let views = $derived(compareViews(before,after));
  let affected = $derived(views.filter(v => v.changed));
  let diff = $derived(next && file ? diffLines(sources[file] ?? "",next[file] ?? "",{timeout:300}) : []);
  let ready = $derived(!!before && !!after);
  const reasons = {manual:"Manual snapshot",beforeAi:"Before AI changes",beforeRestore:"Before restore"};

  async function history(save = false) {
    saving = true;
    error = "";
    try {
      if (!await flush()) throw new Error("Save the current file first.");
      versions = (await session.versions(save)).reverse();
      version = versions[0]?.id;
    } catch (e) { error = errorMessage(e); }
    finally { saving = false; }
  }

  onMount(() => { if (!proposal) void history(); });

  $effect(() => {
    const controller = new AbortController();
    before = undefined;
    analyze(sources,controller.signal).then(result => { if (!controller.signal.aborted) before = result; });
    return () => controller.abort();
  });

  $effect(() => {
    if (!candidate) return;
    if (validated) { after = validated; return; }
    const controller = new AbortController();
    after = undefined;
    analyze(candidate,controller.signal,proposal?.paths).then(result => { if (!controller.signal.aborted) after = result; });
    return () => controller.abort();
  });

  $effect(() => {
    if (!ready) return;
    file = files[0] ?? "";
    view = (affected.find(v => v.id === activeView) ?? affected[0] ?? views[0])?.id ?? "";
    visual = !after?.error && views.length > 0;
  });

  async function apply() {
    if (!next || saving || !ready || !files.length || stale || (proposal && !after?.data)) return;
    saving = true;
    error = "";
    try {
      if (!await flush()) throw new Error("Save the current file first.");
      await session.apply(sources,next,version);
      await onApplied(next);
      onClose();
    } catch (e) { error = errorMessage(e); }
    finally { saving = false; }
  }
</script>

<Dialog.Root open onOpenChange={open => { if (!open && !saving) onClose(); }}>
  <DiagramComparisonDialog title={proposal ? "Review model changes" : "Model version history"}
    description="The entire model is saved as a snapshot before applying or restoring changes."
    busy={saving} error={error || (stale ? "This proposal is out of date. Ask for a new proposal using the current model." : "")}>
    {#snippet toolbar()}
      {#if !proposal}
        <Button size="sm" variant="outline" disabled={saving} onclick={() => history(true)}>Save snapshot</Button>
      {/if}
    {/snippet}
    <div class="flex h-full min-h-0 gap-4 text-xs">
      <aside class="flex w-[22%] min-w-36 max-w-80 flex-col gap-3 overflow-y-auto border-r pr-3">
        {#if !proposal}
          <h3 class="font-semibold">Snapshots</h3>
          <div class="max-h-[36vh] shrink-0 space-y-1 overflow-y-auto">
            {#each versions as entry}
              <button disabled={saving} class={["hover:bg-muted block w-full rounded-md p-2 text-left",version === entry.id && "bg-primary/10 text-primary"]}
                onclick={() => {version = entry.id; error = "";}}>
                <strong class="block">{reasons[entry.reason]}</strong>{new Date(entry.createdAt).toLocaleString()}
              </button>
            {/each}
          </div>
        {/if}
        {#if next}
          {#if after?.correction}
            <div class="bg-muted rounded-md p-2 wrap-anywhere">
              <strong>Adjusted IDs locally</strong>
              {#each after.correction.identifiers as name}
                <div class="mt-1 font-mono">{name}</div>
              {/each}
            </div>
          {/if}
          <h3 class="font-semibold">Changed files · {files.length}</h3>
          <div>
            {#each files as path}
              <button class={["hover:bg-muted flex w-full items-center gap-2 rounded-md p-2 text-left font-mono",!visual && file === path && "bg-primary/10 text-primary"]}
                title={path} onclick={() => {file = path; visual = false;}}>
                <span class="font-semibold">{Object.hasOwn(sources,path) ? Object.hasOwn(next,path) ? "M" : "D" : "A"}</span>
                <span class="truncate">{path}</span>
              </button>
            {/each}
          </div>
          {#if ready && !after?.error}
            <h3 class="font-semibold">Affected views · {affected.length}</h3>
            <div>
              {#each affected as item}
                <button class={["hover:bg-muted w-full truncate rounded-md p-2 text-left",visual && view === item.id && "bg-primary/10 text-primary"]}
                  onclick={() => {view = item.id; visual = true;}}>{item.label}</button>
              {/each}
            </div>
          {/if}
        {/if}
      </aside>

      <div class="flex min-h-0 min-w-0 flex-1 flex-col gap-3">
        {#if !next}
          <p class="text-muted-foreground m-auto">{saving ? "Loading…" : "No snapshots yet. Save the current model to start its history."}</p>
        {:else if !ready}
          <p class="text-muted-foreground m-auto">Validating both models and comparing views…</p>
        {:else if !files.length}
          <p class="text-muted-foreground m-auto">Identical to the current model.</p>
        {:else if before && after}
          <div class="flex flex-wrap items-center gap-2">
            <Button size="sm" variant={visual ? "secondary" : "ghost"} disabled={!views.length} onclick={() => visual = true}>Visual comparison</Button>
            <Button size="sm" variant={!visual ? "secondary" : "ghost"} onclick={() => visual = false}>Source diff</Button>
            {#if visual}
              <select aria-label="Compare view" class="bg-background max-w-[40%] rounded-md border p-1.5" bind:value={view}>
                {#each views as item}<option value={item.id}>{item.label}</option>{/each}
              </select>
              <label class="flex items-center gap-1"><input type="checkbox" class="accent-primary" bind:checked={linked}/>Sync pan & zoom</label>
            {/if}
            {#if !after.error}<span class="text-primary ml-auto font-medium">✓ Valid model</span>{/if}
          </div>
          {#if after.error}
            <div class="bg-destructive/5 text-destructive max-h-[25vh] overflow-auto rounded-md border p-3" role="alert">
              <strong>{proposal ? "Invalid proposal" : "This snapshot contains errors"}</strong>
              <pre class="mt-1 whitespace-pre-wrap wrap-anywhere">{after.diagnostics || after.error}</pre>
            </div>
          {/if}
          {#if visual}
            {#key view}
              <ModelComparison {before} {after} {view} {linked} title={proposal ? "Proposed model" : "Snapshot"} onView={id => view = id} />
            {/key}
          {:else}
            <p class="font-mono font-semibold">{file}</p>
            <div class="min-h-0 flex-1 overflow-auto rounded-lg border font-mono leading-relaxed" aria-label="Source changes">
              {#if diff}
                {#each diff as chunk}
                  {#each chunk.value.replace(/\n$/,"").split("\n") as line}
                    <div class={["min-w-max whitespace-pre px-3 py-0.5",chunk.added ? "bg-emerald-500/15" : chunk.removed ? "bg-red-500/15" : "text-muted-foreground"]}><span class="mr-3 select-none">{chunk.added ? "+" : chunk.removed ? "−" : " "}</span>{line}</div>
                  {/each}
                {/each}
              {:else}
                <pre>{sources[file]}</pre><hr/><pre>{next[file]}</pre>
              {/if}
            </div>
          {/if}
        {/if}
      </div>
    </div>
    {#snippet actions()}
      <Button variant="outline" disabled={saving} onclick={onClose}>Cancel</Button>
      {#if proposal && (after?.error || stale)}
        <Button disabled={saving || !ready} onclick={() => onFix([
          stale && "The model changed. Rebase the request onto the current model.",
          after?.diagnostics || after?.error,
        ].filter(Boolean).join("\n"))}>Ask AI to fix</Button>
      {:else}
        <Button disabled={saving || !ready || !files.length || Boolean(proposal && !after?.data)} onclick={apply}>{proposal ? "Apply model" : "Restore snapshot"}</Button>
      {/if}
    {/snippet}
  </DiagramComparisonDialog>
</Dialog.Root>
