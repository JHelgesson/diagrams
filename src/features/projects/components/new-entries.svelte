<script lang="ts">
  import Layers from "@lucide/svelte/icons/layers";
  import MessageSquare from "@lucide/svelte/icons/message-square";
  import { getProjectFilesContext } from "../project-files-context";
  import Boxes from "@lucide/svelte/icons/boxes";
  import FileCode from "@lucide/svelte/icons/file-code-2";
  import Network from "@lucide/svelte/icons/network";
  import Pencil from "@lucide/svelte/icons/pencil";
  import FileText from "@lucide/svelte/icons/file-text";
  import FolderPlus from "@lucide/svelte/icons/folder-plus";
  import * as DropdownMenu from "$lib/components/ui/dropdown-menu";
  import * as ContextMenu from "$lib/components/ui/context-menu";
  import type { NewEntryKind } from "../entry-dialog-state.svelte";

  let { folder, inModel = false, contextual = false, oncreate, onnewcontext }: {
    folder: string;
    inModel?: boolean;
    contextual?: boolean;
    oncreate: (folder: string, kind: NewEntryKind) => void;
    onnewcontext: (folder: string) => void;
  } = $props();
  const project = getProjectFilesContext();
  const Item = $derived(contextual ? ContextMenu.Item : DropdownMenu.Item);
  const Separator = $derived(contextual ? ContextMenu.Separator : DropdownMenu.Separator);
</script>

{#if inModel}
  <Item onSelect={() => oncreate(folder, "source")}><FileCode />LikeC4 source</Item>
  <Item onSelect={() => project.viewFolder = folder}><Layers />New view</Item>
{:else}
  <Item onSelect={() => oncreate(folder, "file")}><Network />Mermaid diagram</Item>
  <Item onSelect={() => oncreate(folder, "drawing")}><Pencil />Excalidraw drawing</Item>
  <Item onSelect={() => onnewcontext(folder)}><FileText />Markdown context</Item>
  <Item onSelect={() => oncreate(folder, "model")}><Boxes />LikeC4 model</Item>
{/if}
<Separator />
<Item onSelect={() => oncreate(folder, "folder")}><FolderPlus />New folder</Item>
{#if inModel}
  <Separator />
  <Item onSelect={() => project.chatWithModel(folder)}><MessageSquare />Chat with model</Item>
{/if}
