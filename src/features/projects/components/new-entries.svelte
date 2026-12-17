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
  import type { NewEntryKind } from "../entry-dialog-state.svelte";

  let { folder, inModel = false, oncreate, onnewcontext }: {
    folder: string;
    inModel?: boolean;
    oncreate: (folder: string, kind: NewEntryKind) => void;
    onnewcontext: (folder: string) => void;
  } = $props();
  const project = getProjectFilesContext();
</script>

{#if inModel}
  <DropdownMenu.Item onclick={() => oncreate(folder, "source")}><FileCode />LikeC4 source</DropdownMenu.Item>
  <DropdownMenu.Item onclick={() => project.viewFolder = folder}><Layers />New view</DropdownMenu.Item>
  <DropdownMenu.Item onclick={() => project.chatWithModel(folder)}><MessageSquare />Chat with model</DropdownMenu.Item>
{:else}
  <DropdownMenu.Item onclick={() => oncreate(folder, "file")}><Network />Mermaid diagram</DropdownMenu.Item>
  <DropdownMenu.Item onclick={() => oncreate(folder, "drawing")}><Pencil />Excalidraw drawing</DropdownMenu.Item>
  <DropdownMenu.Item onclick={() => onnewcontext(folder)}><FileText />Markdown context</DropdownMenu.Item>
  <DropdownMenu.Item onclick={() => oncreate(folder, "model")}><Boxes />LikeC4 model</DropdownMenu.Item>
{/if}
<DropdownMenu.Separator />
<DropdownMenu.Item onclick={() => oncreate(folder, "folder")}><FolderPlus />New folder</DropdownMenu.Item>
