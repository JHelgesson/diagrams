<script lang="ts">
  import FilePlusIcon from "@lucide/svelte/icons/file-plus-2";
  import PencilIcon from "@lucide/svelte/icons/pencil";
  import { errorMessage } from "@/api/projects";
  import { Button } from "$lib/components/ui/button";
  import * as Dialog from "$lib/components/ui/dialog";
  import { getProjectFilesContext } from "@/features/projects/project-files-context";
  import { containingModel } from "@/features/likec4/files";
  import { markdownInFolder } from "./context-scope";

  let { folder }: { folder: string } = $props();
  const project = getProjectFilesContext();
  let allMarkdown = $state(false);
  let selected = $state<string[]>([]);
  let saving = $state(false);
  let error = $state("");
  let files = $derived(markdownInFolder(project.tree, folder));

  $effect(() => {
    const rule = project.contextRules[folder];
    allMarkdown = rule?.allMarkdown ?? false;
    selected = [...(rule?.files ?? [])];
  });

  function close() {
    if (!saving) project.contextFolder = undefined;
  }

  async function save(event: SubmitEvent) {
    event.preventDefault();
    if (saving) return;
    saving = true;
    error = "";
    try {
      await project.saveContextSelection(folder, { allMarkdown, files: selected });
      project.contextFolder = undefined;
    } catch (cause) {
      error = errorMessage(cause);
    } finally {
      saving = false;
    }
  }
</script>

<Dialog.Root open onOpenChange={(open) => { if (!open) close(); }}>
  <Dialog.Content class="sm:max-w-xl" escapeKeydownBehavior={saving ? "ignore" : "close"}
    interactOutsideBehavior={saving ? "ignore" : "close"} showCloseButton={!saving}>
    <Dialog.Header>
      <Dialog.Title>Folder context</Dialog.Title>
      <Dialog.Description>
        Files selected in <strong>{folder || project.projectName}</strong> are included in chats for diagrams here and in its subfolders.
      </Dialog.Description>
    </Dialog.Header>
    <form class="grid gap-3" onsubmit={save}>
      <label class="flex items-center gap-2 text-sm font-medium">
        <input type="checkbox" class="accent-primary size-4 rounded" bind:checked={allMarkdown} disabled={saving} />
        Include all Markdown files in this folder
      </label>
      <div class="max-h-[42dvh] divide-y overflow-auto rounded-lg border">
        {#each files as file (file.path)}
          <div class="flex items-center gap-2 px-2 py-1">
            <label class="flex min-w-0 flex-1 items-center gap-2 p-1 text-sm">
              <input type="checkbox" class="accent-primary size-4 shrink-0 rounded"
                checked={allMarkdown || selected.includes(file.name)} disabled={allMarkdown || saving}
                onchange={(event) => {
                  selected = event.currentTarget.checked ? [...selected, file.name] : selected.filter((item) => item !== file.name);
                }} />
              <span class="truncate font-mono text-xs" title={file.name}>{file.name}</span>
            </label>
            <Button type="button" size="icon-xs" variant="ghost" title={`Edit ${file.name}`} aria-label={`Edit ${file.name}`}
              disabled={saving} onclick={() => { close(); void project.openContextFile(file.path); }}><PencilIcon /></Button>
          </div>
        {:else}
          <p class="text-muted-foreground px-3 py-4 text-sm">This folder has no Markdown files.</p>
        {/each}
      </div>
      {#if error || project.contextLoadError}
        <p class="text-destructive text-xs" role="alert">{error || project.contextLoadError}</p>
      {/if}
      <Dialog.Footer class="flex-wrap">
        {#if !containingModel(project.tree,folder)}
        <Button type="button" size="sm" variant="ghost" class="sm:mr-auto" disabled={saving}
          onclick={() => { close(); project.contextCreateFolder = folder; }}><FilePlusIcon />New context…</Button>
        {/if}
        <Button type="button" size="sm" variant="outline" onclick={close} disabled={saving}>Cancel</Button>
        <Button type="submit" size="sm" disabled={saving || Boolean(project.contextLoadError)}>Save selection</Button>
      </Dialog.Footer>
    </form>
  </Dialog.Content>
</Dialog.Root>
