<script lang="ts">
  import { onMount } from "svelte";
  import ArrowUpRight from "@lucide/svelte/icons/arrow-up-right";
  import CircleAlert from "@lucide/svelte/icons/circle-alert";
  import { Button } from "$lib/components/ui/button";
  import * as Dialog from "$lib/components/ui/dialog";
  import { errorMessage } from "@/api/projects";
  import { isLikeC4 } from "@/features/likec4/files";
  import { getProjectFilesContext } from "@/features/projects/project-files-context";
  import ContextChangeReview from "./context-change-review.svelte";
  import { projectSketches, readSketchModel } from "./markdown-sketches";
  import {
    checkProjectReferences, referencesTo, repairReference,
    type ReferenceCatalog, type ReferenceOccurrence, type ReferenceProblem, type ReferenceRepair,
  } from "./project-references";

  let { mode }: { mode: "check" | "usage" | "repairs" } = $props();
  const project = getProjectFilesContext();
  const abort = new AbortController();
  let catalog = $state.raw<ReferenceCatalog>();
  let problems = $state.raw<ReferenceProblem[]>([]);
  let usages = $derived(project.referenceTarget ? referencesTo(catalog, project.tree, project.referenceTarget) : []);
  let loading = $state(true);
  let error = $state("");
  let review = $state.raw<ReferenceRepair>();
  let relinking = $state.raw<ReferenceOccurrence>();
  let selected = $state("");
  let view = $state("");
  let views = $state.raw<{ id: string; label: string }[]>([]);
  let loadingViews = $state(false);
  let repairError = $state("");
  let targets = $derived(projectSketches(project.tree));
  let viewLookup: AbortController | undefined;

  async function load() {
    loading = true;
    error = "";
    try {
      if (!(await project.flushWorkspace())) throw new Error("Save the current document before checking links.");
      const current = await project.loadReferences(true);
      if (abort.signal.aborted) return;
      catalog = current;
      if (mode === "check") problems = await checkProjectReferences(project.projectName, current, abort.signal);
    } catch (cause) {
      if (!abort.signal.aborted) error = errorMessage(cause);
    } finally {
      if (!abort.signal.aborted) loading = false;
    }
  }

  onMount(() => {
    if (mode !== "repairs") void load();
    return () => { abort.abort(); viewLookup?.abort(); };
  });

  async function open(occurrence: ReferenceOccurrence) {
    project.referenceDialog = undefined;
    await project.openContextFile(occurrence.document, occurrence);
  }

  function chooseReplacement(occurrence: ReferenceOccurrence) {
    viewLookup?.abort();
    relinking = occurrence;
    selected = "";
    view = "";
    views = [];
    repairError = "";
    loadingViews = false;
    const path = occurrence.sketch.path;
    if (path && targets.some(target => target.path === path)) void chooseFile(path);
  }

  async function chooseFile(path: string) {
    viewLookup?.abort();
    selected = path;
    view = "";
    views = [];
    repairError = "";
    loadingViews = isLikeC4(path);
    if (!loadingViews) return;
    const request = new AbortController();
    viewLookup = request;
    try {
      const result = await readSketchModel(project.projectName, path, request.signal);
      if (!request.signal.aborted) views = result.views;
    } catch (cause) {
      if (!request.signal.aborted) repairError = errorMessage(cause);
    } finally {
      if (!request.signal.aborted) loadingViews = false;
    }
  }

  function reviewRelink() {
    if (!catalog || !relinking || !selected || (isLikeC4(selected) && !view)) return;
    const repair = repairReference(catalog, relinking, { path: selected, view: view || undefined });
    if (repair) {
      review = repair;
      relinking = undefined;
    } else {
      repairError = "This destination could not be isolated safely. Open the source document to edit the Markdown link.";
    }
  }

  function applied(repair: ReferenceRepair) {
    review = undefined;
    if (mode === "repairs") {
      project.referenceRepairs = project.referenceRepairs.filter(candidate => candidate !== repair);
      if (!project.referenceRepairs.length && !project.manualReferenceRepairs.length) project.referenceDialog = undefined;
    } else void load();
  }
</script>

{#snippet location(occurrence: ReferenceOccurrence)}
  <button type="button" class="hover:bg-muted focus-visible:ring-ring flex min-w-0 items-center gap-2 rounded-md p-2 text-left focus-visible:ring-2"
    onclick={() => open(occurrence)}>
    <ArrowUpRight class="text-primary size-4 shrink-0" aria-hidden="true" />
    <span class="min-w-0">
      <span class="block text-xs font-medium break-all">{occurrence.document}:{occurrence.sketch.line}</span>
      <span class="text-muted-foreground block text-xs">{occurrence.sketch.section ? occurrence.sketch.section + " · " : ""}{occurrence.sketch.label}</span>
    </span>
  </button>
{/snippet}

<Dialog.Root open={!review} onOpenChange={open => { if (!open && !review) project.referenceDialog = undefined; }}>
  <Dialog.Content class="max-h-[85dvh] gap-0 overflow-hidden p-0 sm:max-w-2xl">
    <Dialog.Header class="gap-1 border-b p-4 pr-12">
      <Dialog.Title>{mode === "usage" ? "Used in" : mode === "repairs" ? "Review link updates" : "Check project links"}</Dialog.Title>
      <Dialog.Description>
        {#if mode === "usage"}{project.referenceTarget?.path}{project.referenceTarget?.view ? " · " + project.referenceTarget.view : ""}
        {:else if mode === "repairs"}The renamed entry is saved. Review each Markdown update before applying it.
        {:else}Check local Markdown links to Mermaid, Excalidraw and LikeC4 views.{/if}
      </Dialog.Description>
    </Dialog.Header>
    <div class="grid max-h-[63dvh] gap-2 overflow-auto p-3">
      {#if mode === "repairs"}
        {#each project.referenceRepairs as repair (repair.original.path)}
          <div class="flex items-center justify-between gap-2 rounded-lg border p-2">
            <span class="min-w-0 break-all text-xs">{repair.original.path}</span>
            <Button size="xs" variant="outline" onclick={() => review = repair}>Review</Button>
          </div>
        {/each}
        {#if project.manualReferenceRepairs.length}
          <p class="text-muted-foreground px-2 pt-2 text-xs">These links need to be updated in Markdown.</p>
          {#each project.manualReferenceRepairs as occurrence}
            {@render location(occurrence)}
          {/each}
        {/if}
      {:else if loading}
        <p class="text-muted-foreground p-2 text-xs" role="status">Reading project references…</p>
      {:else if error}
        <p class="text-destructive p-2 text-xs" role="alert">{error}</p>
        <Button size="xs" variant="outline" class="justify-self-start" onclick={load}>Retry</Button>
      {:else if mode === "usage"}
        {#each usages as occurrence}
          {@render location(occurrence)}
        {:else}
          <p class="text-muted-foreground p-2 text-xs">No Markdown references to this sketch were found.</p>
        {/each}
      {:else}
        {#each problems as { occurrence, message, replaceable }}
          <div class="grid gap-1 rounded-lg border p-1">
            <div class="flex items-start justify-between gap-2">
              {@render location(occurrence)}
              {#if replaceable}
                <Button size="xs" variant="ghost" class="mt-1 shrink-0" onclick={() => chooseReplacement(occurrence)}>Relink…</Button>
              {/if}
            </div>
            <p class="text-destructive flex items-start gap-1.5 px-2 pb-1 text-xs">
              <CircleAlert class="size-3.5 shrink-0" aria-hidden="true" />{message} <span class="break-all">{occurrence.sketch.href}</span>
            </p>
            {#if relinking === occurrence}
              <form class="grid gap-2 border-t p-2 text-xs" onsubmit={event => { event.preventDefault(); reviewRelink(); }}>
                <label class="grid gap-1">
                  Sketch file
                  <select class="bg-background rounded-md border p-1.5" value={selected} onchange={event => chooseFile(event.currentTarget.value)}>
                    <option value="">Choose a sketch</option>
                    {#each targets as target (target.path)}<option value={target.path}>{target.path}</option>{/each}
                  </select>
                </label>
                {#if loadingViews}
                  <p role="status">Loading LikeC4 views…</p>
                {:else if isLikeC4(selected) && views.length}
                  <label class="grid gap-1">
                    LikeC4 view
                    <select class="bg-background rounded-md border p-1.5" bind:value={view}>
                      <option value="">Choose a view</option>
                      {#each views as candidate (candidate.id)}<option value={candidate.id}>{candidate.label} · {candidate.id}</option>{/each}
                    </select>
                  </label>
                {:else if isLikeC4(selected) && !repairError}
                  <p>No views were found.</p>
                {/if}
                {#if repairError}<p class="text-destructive" role="alert">{repairError}</p>{/if}
                <div class="flex justify-end gap-2">
                  <Button size="xs" variant="ghost" type="button" onclick={() => { viewLookup?.abort(); relinking = undefined; }}>Cancel</Button>
                  <Button size="xs" type="submit" disabled={!selected || (isLikeC4(selected) && !view)}>Review replacement</Button>
                </div>
              </form>
            {/if}
          </div>
        {:else}
          {#if !catalog?.readErrors.length}
            <p class="text-muted-foreground p-2 text-xs">{catalog?.references.length ?? 0} links checked. No broken sketch links found.</p>
          {/if}
        {/each}
      {/if}
      {#if catalog?.readErrors.length}
        <p class="text-muted-foreground px-2 pt-2 text-xs">Some Markdown files could not be checked.</p>
        {#each catalog.readErrors as item (item.path)}
          <p class="text-destructive px-2 text-xs">{item.path} · {item.message}</p>
        {/each}
      {/if}
    </div>
  </Dialog.Content>
</Dialog.Root>

{#if review}
  {@const repair = review}
  <ContextChangeReview original={repair.original} replacement={repair.replacement}
    onClose={() => review = undefined} onApplied={() => applied(repair)} />
{/if}
