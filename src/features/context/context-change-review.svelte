<script lang="ts">
  import { diffLines } from "diff";
  import { onMount } from "svelte";
  import { errorMessage, projectsApi, type ContextDocument } from "@/api/projects";
  import { Button } from "$lib/components/ui/button";
  import * as Dialog from "$lib/components/ui/dialog";
  import { getProjectFilesContext } from "@/features/projects/project-files-context";
  import DiagramComparisonDialog from "@/features/diagrams/components/diagram-comparison-dialog.svelte";

  let { original, replacement, onClose, onApplied }: {
    original: ContextDocument;
    replacement: string;
    onClose: () => void;
    onApplied: () => void;
  } = $props();

  const project = getProjectFilesContext();
  let loading = $state(true);
  let saving = $state(false);
  let error = $state("");
  let changes = $derived(diffLines(original.source, replacement, { timeout: 200 }));

  onMount(async () => {
    try {
      const current = await projectsApi.readContext(project.projectName, original.path);
      if (current === replacement) error = "This change is already in the file.";
      else if (current !== original.source) error = "This file has changed since the proposal. Ask for a new proposal using the current file.";
    } catch (cause) {
      error = errorMessage(cause);
    } finally {
      loading = false;
    }
  });

  async function apply() {
    if (loading || saving || error) return;
    saving = true;
    try {
      await project.applyContextChange(original.path, original.source, replacement);
      onApplied();
    } catch (cause) {
      error = errorMessage(cause);
    } finally {
      saving = false;
    }
  }
</script>

<Dialog.Root open onOpenChange={(open) => { if (!open && !saving) onClose(); }}>
  <DiagramComparisonDialog title="Review context change" description={original.path} busy={saving} {error}>
    {#if changes}
      <div class="overflow-x-auto rounded-lg border font-mono text-xs leading-relaxed" aria-label="Markdown changes">
        {#each changes as change}
          {#each change.value.replace(/\n$/, "").split("\n") as line}
            <div class={[
              "min-w-max whitespace-pre px-2 py-0.5",
              change.added ? "bg-emerald-500/15 text-emerald-900 dark:text-emerald-200" :
              change.removed ? "bg-red-500/15 text-red-900 dark:text-red-200" : "text-muted-foreground",
            ]}><span class="inline-block w-6 select-none">{change.added ? "+" : change.removed ? "−" : " "}</span>{line}</div>
          {/each}
        {/each}
      </div>
    {:else}
      <div class="grid gap-3 md:grid-cols-2">
        <pre class="overflow-auto rounded-lg border p-3 font-mono text-xs" aria-label="Current Markdown">{original.source}</pre>
        <pre class="overflow-auto rounded-lg border p-3 font-mono text-xs" aria-label="Proposed Markdown">{replacement}</pre>
      </div>
    {/if}
    {#snippet actions()}
      <Button variant="outline" onclick={onClose} disabled={saving}>Cancel</Button>
      <Button onclick={apply} disabled={loading || saving || Boolean(error) || original.source === replacement}>
        {saving ? "Applying…" : "Apply to context"}
      </Button>
    {/snippet}
  </DiagramComparisonDialog>
</Dialog.Root>
