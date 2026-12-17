<script lang="ts">
  import { invoke } from "@tauri-apps/api/core";
  import { toast } from "svelte-sonner";
  import ExternalLink from "@lucide/svelte/icons/external-link";
  import Copy from "@lucide/svelte/icons/copy";
  import FileText from "@lucide/svelte/icons/file-text";
  import Pencil from "@lucide/svelte/icons/pencil";
  import RefreshCw from "@lucide/svelte/icons/refresh-cw";
  import Trash2 from "@lucide/svelte/icons/trash-2";
  import * as ContextMenu from "$lib/components/ui/context-menu";
  import * as DropdownMenu from "$lib/components/ui/dropdown-menu";
  import { errorMessage, type TreeNode } from "@/api/projects";
  import { isConfig } from "@/features/likec4/files";
  import { getProjectFilesContext } from "../project-files-context";
  import NewEntries from "./new-entries.svelte";

  let { node, inModel, contextual = false }: {
    node?: TreeNode;
    inModel: boolean;
    contextual?: boolean;
  } = $props();
  const project = getProjectFilesContext();
  const Item = $derived(contextual ? ContextMenu.Item : DropdownMenu.Item);
  const Separator = $derived(contextual ? ContextMenu.Separator : DropdownMenu.Separator);
  const Label = $derived(contextual ? ContextMenu.Label : DropdownMenu.Label);

  async function copyPath(path: string) {
    try {
      await invoke("plugin:clipboard-manager|write_text", { text: path });
      toast.success("Relative path copied");
    } catch (cause) {
      toast.error(errorMessage(cause));
    }
  }
</script>

<Label class="truncate" title={node?.path ?? project.projectName}>{node?.name ?? project.projectName}</Label>
{#if !node || node.kind === "folder"}
  <NewEntries folder={node?.path ?? ""} {inModel} {contextual}
    oncreate={project.openCreateDialog} onnewcontext={folder => project.contextCreateFolder = folder} />
  <Separator />
  {#if !inModel || !node}
    <Item onSelect={() => project.contextFolder = node?.path ?? ""}>
      <FileText />{node ? "Folder context" : "Project context"}
    </Item>
  {/if}
{/if}
{#if node}
  {@const target = node}
  {@const config = target.kind === "file" && isConfig(target.name)}
  {#if target.kind === "file"}
    <Item onSelect={() => project.openFile(target)}><ExternalLink />Open file</Item>
  {/if}
  <Item onSelect={() => copyPath(target.path)}><Copy />Copy relative path</Item>
  {#if !config}
    <Separator />
    <Item onSelect={() => project.openRenameDialog(target)}><Pencil />Rename…</Item>
    <Item variant="destructive" onSelect={() => project.openMoveToTrashDialog(target)}>
      <Trash2 />Move to trash…
    </Item>
  {/if}
{:else}
  <Item disabled={project.loading} onSelect={project.refreshTree}><RefreshCw />Refresh files</Item>
{/if}
