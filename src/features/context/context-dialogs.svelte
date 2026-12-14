<script lang="ts">
  import FilePlusIcon from "@lucide/svelte/icons/file-plus-2";
  import { errorMessage } from "@/api/projects";
  import { Button } from "$lib/components/ui/button";
  import * as Dialog from "$lib/components/ui/dialog";
  import { Input } from "$lib/components/ui/input";
  import { Label } from "$lib/components/ui/label";
  import { getProjectFilesContext } from "@/features/projects/project-files-context";
  import ContextFolderDialog from "./context-folder-dialog.svelte";
  import { isMarkdownFile } from "./context-scope";

  const project = getProjectFilesContext();
  let name = $state("");
  let busy = $state(false);
  let error = $state("");

  $effect(() => {
    if (project.contextCreateFolder !== undefined) {
      name = "";
      error = "";
    }
  });

  async function create(event: SubmitEvent) {
    event.preventDefault();
    const folder = project.contextCreateFolder;
    const value = name.trim();
    if (busy || folder === undefined || !value) return;
    busy = true;
    error = "";
    try {
      await project.createContextFile(folder, isMarkdownFile(value) ? value : value + ".md");
    } catch (cause) {
      error = errorMessage(cause);
    } finally {
      busy = false;
    }
  }
</script>

<Dialog.Root open={project.contextCreateFolder !== undefined}
  onOpenChange={(open) => { if (!open && !busy) project.contextCreateFolder = undefined; }}>
  {#if project.contextCreateFolder !== undefined}
    <Dialog.Content showCloseButton={!busy} escapeKeydownBehavior={busy ? "ignore" : "close"}
      interactOutsideBehavior={busy ? "ignore" : "close"}>
      <Dialog.Header>
        <Dialog.Title>New context</Dialog.Title>
        <Dialog.Description>
          Create a Markdown file in <strong>{project.contextCreateFolder || project.projectName}</strong> and include it in this folder’s chat context.
        </Dialog.Description>
      </Dialog.Header>
      <form class="grid gap-3" onsubmit={create}>
        <div class="grid gap-2">
          <Label for="new-context-name">Filename</Label>
          <Input id="new-context-name" bind:value={name} placeholder="decisions.md" disabled={busy} />
        </div>
        {#if error}<p class="text-destructive text-xs" role="alert">{error}</p>{/if}
        <Dialog.Footer>
          <Button type="button" variant="outline" onclick={() => (project.contextCreateFolder = undefined)} disabled={busy}>Cancel</Button>
          <Button type="submit" disabled={busy || !name.trim()}><FilePlusIcon />Create</Button>
        </Dialog.Footer>
      </form>
    </Dialog.Content>
  {/if}
</Dialog.Root>

{#if project.contextFolder !== undefined}
  {#key project.contextFolder}
    <ContextFolderDialog folder={project.contextFolder} />
  {/key}
{/if}

