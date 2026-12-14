<script lang="ts">
  import FilesIcon from "@lucide/svelte/icons/files";
  import PencilIcon from "@lucide/svelte/icons/pencil";
  import SparklesIcon from "@lucide/svelte/icons/sparkles";
  import SlidersIcon from "@lucide/svelte/icons/sliders-horizontal";
  import { Button, buttonVariants } from "$lib/components/ui/button";
  import * as Popover from "$lib/components/ui/popover";
  import { getProjectFilesContext } from "@/features/projects/project-files-context";
  import type { contextFolders } from "./context-scope";

  let { folders, selected, editTarget, disabled, onToggle, onPropose }: {
    folders: ReturnType<typeof contextFolders>;
    selected: string[];
    editTarget: string;
    disabled: boolean;
    onToggle: (path: string, included: boolean) => void;
    onPropose: (path: string) => void;
  } = $props();
  const project = getProjectFilesContext();
  let open = $state(false);
</script>

<Popover.Root bind:open onOpenChange={(value) => { if (value) void project.refreshTree(); }}>
  <Popover.Trigger
    {disabled}
    class={buttonVariants({ variant: selected.length ? "outline" : "ghost", size: "xs", class: "w-fit shrink-0 rounded-md" })}>
    <FilesIcon aria-hidden="true" />
    Context{selected.length ? ` · ${selected.length} ${selected.length === 1 ? "file" : "files"}` : ""}
  </Popover.Trigger>
  <Popover.Content side="top" align="start" class="w-[min(26rem,calc(100vw-2rem))] gap-0 overflow-hidden rounded-xl p-0">
    <Popover.Header class="gap-1 border-b p-3">
      <Popover.Title>Context for this message</Popover.Title>
      <Popover.Description class="text-xs">Checked files are sent with your message to the selected AI provider.</Popover.Description>
    </Popover.Header>
    <div class="max-h-[48dvh] divide-y overflow-auto">
      {#each folders as folder (folder.path)}
        <section class="grid gap-1 p-2" aria-label={folder.path || "Project root"}>
          <div class="flex items-center justify-between gap-2 pl-1">
            <h4 class="truncate text-xs font-semibold" title={folder.path}>{folder.path || "Project root"}</h4>
            <Button type="button" size="icon-xs" variant="ghost" title="Folder context settings"
              aria-label={`Manage context for ${folder.path || "project root"}`}
              onclick={() => { open = false; project.contextFolder = folder.path; }}><SlidersIcon /></Button>
          </div>
          {#each folder.files as file (file.path)}
            <div class="flex min-w-0 items-center gap-0.5">
              <label class="hover:bg-muted/70 flex min-w-0 flex-1 items-center gap-2 rounded-md p-1 text-xs">
                <input type="checkbox" class="accent-primary size-4 shrink-0 rounded"
                  checked={selected.includes(file.path)}
                  disabled={file.path === editTarget}
                  onchange={(event) => onToggle(file.path, event.currentTarget.checked)} />
                <span class="truncate font-mono" title={file.path}>{file.name}</span>
              </label>
              <Button type="button" size="icon-xs" variant="ghost" title={`Edit ${file.name}`}
                aria-label={`Edit ${file.name}`}
                onclick={() => { open = false; void project.openContextFile(file.path); }}><PencilIcon /></Button>
              <Button type="button" size="icon-xs" variant="ghost" title={`Propose a change to ${file.name}`}
                aria-label={`Propose a change to ${file.name}`}
                onclick={() => { open = false; onPropose(file.path); }}><SparklesIcon /></Button>
            </div>
          {:else}
            <p class="text-muted-foreground px-1 pb-1 text-xs">No Markdown files here.</p>
          {/each}
        </section>
      {/each}
    </div>
    {#if project.contextLoadError}
      <p class="text-destructive border-t p-2 text-xs" role="alert">{project.contextLoadError}</p>
    {/if}
  </Popover.Content>
</Popover.Root>
