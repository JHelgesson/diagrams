<script lang="ts">
  import { untrack } from "svelte";
  import { Button } from "$lib/components/ui/button";
  import * as Dialog from "$lib/components/ui/dialog";
  import { errorMessage, projectsApi, type DiagramVersion } from "@/api/projects";
  import type { ResolvedDiagramConfig } from "../diagram-config";
  import DiagramComparison from "./diagram-comparison.svelte";

  let { open = $bindable(false), project, path, source, config, onRestore }: {
    open?: boolean;
    project: string;
    path: string;
    source: string;
    config: ResolvedDiagramConfig;
    onRestore: (expected: string, replacement: string) => Promise<void>;
  } = $props();

  const reasonLabel = { manual: "Manual snapshot", beforeAi: "Before AI changes", beforeRestore: "Before restore" };
  const formatDate = new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "medium" });
  let versions = $state<DiagramVersion[]>([]);
  let selectedId = $state<number>();
  let selected = $derived(versions.find(({ id }) => id === selectedId));
  let error = $state("");
  let working = $state(false);

  async function load() {
    versions = (await projectsApi.listVersions(project, path)).reverse();
    if (!versions.some(({ id }) => id === selectedId)) selectedId = versions[0]?.id;
  }

  async function run(action: () => Promise<void>) {
    if (working) return;
    working = true;
    error = "";
    try {
      await action();
    } catch (cause) {
      error = errorMessage(cause);
    } finally {
      working = false;
    }
  }

  $effect(() => {
    if (open) untrack(() => void run(load));
  });

  function save() {
    void run(async () => {
      await projectsApi.saveVersion(project, path, source, "manual");
      selectedId = undefined;
      await load();
    });
  }

  function restore(version: DiagramVersion) {
    void run(async () => {
      await onRestore(source, version.source);
      open = false;
    });
  }
</script>

<Dialog.Root bind:open>
  <Dialog.Content class="flex max-h-[92dvh] flex-col gap-4 overflow-hidden sm:max-w-5xl"
    escapeKeydownBehavior={working ? "ignore" : "close"} interactOutsideBehavior={working ? "ignore" : "close"} showCloseButton={!working}>
    <Dialog.Header class="shrink-0 pr-10">
      <Dialog.Title>Version history</Dialog.Title>
      <Dialog.Description>Compare local snapshots with the current diagram.</Dialog.Description>
    </Dialog.Header>

    <div class="min-h-0 overflow-y-auto p-px" aria-busy={working}>
      {#if selected}
        <label class="mb-3 grid gap-1 text-xs font-medium">
          Saved version
          <select class="bg-background max-w-full rounded-lg border px-2 py-1.5 text-xs"
            value={selected.id} disabled={working} onchange={(event) => (selectedId = Number(event.currentTarget.value))}>
            {#each versions as version (version.id)}
              <option value={version.id}>{formatDate.format(version.createdAt)} · {reasonLabel[version.reason]}</option>
            {/each}
          </select>
        </label>
        <DiagramComparison before={source} after={selected.source} {config} afterTitle="Saved diagram" />
      {:else if working}
        <p class="text-muted-foreground py-5 text-xs" role="status">Loading versions…</p>
      {:else if !error}
        <p class="text-muted-foreground py-5 text-xs">No saved versions yet.</p>
      {/if}
      {#if error}<p class="text-destructive mt-3 text-xs" role="alert">{error}</p>{/if}
    </div>

    <Dialog.Footer class="shrink-0">
      <Button variant="outline" onclick={save} disabled={working}>Save snapshot</Button>
      {#if selected}
        {@const version = selected}
        <Button onclick={() => restore(version)} disabled={working || version.source === source}>Restore this version</Button>
      {/if}
    </Dialog.Footer>
  </Dialog.Content>
</Dialog.Root>
