<script lang="ts">
  import Boxes from "@lucide/svelte/icons/boxes";
  import Braces from "@lucide/svelte/icons/braces";
  import Box from "@lucide/svelte/icons/box";
  import { isConfig, isSource, isModelFolder } from "@/features/likec4/files";
  import ChevronRightIcon from "@lucide/svelte/icons/chevron-right";
  import PencilIcon from "@lucide/svelte/icons/pencil";
  import { getDiagramDefinition } from "@/features/diagrams/diagram-types";
  import FileCodeIcon from "@lucide/svelte/icons/file-code-2";
  import FolderIcon from "@lucide/svelte/icons/folder";
  import FolderOpenIcon from "@lucide/svelte/icons/folder-open";
  import MoreHorizontalIcon from "@lucide/svelte/icons/more-horizontal";
  import FileTextIcon from "@lucide/svelte/icons/file-text";
  import * as DropdownMenu from "$lib/components/ui/dropdown-menu";
  import NewEntries from "./new-entries.svelte";
  import type { NewEntryKind } from "../entry-dialog-state.svelte";
  import type { TreeNode } from "@/api/projects";
  import { isMarkdownFile } from "@/features/context/context-scope";
  import ProjectTreeNode from "./project-tree-node.svelte";

  let {
    node,
    activePath,
    depth = 0,
    inModel = false,
    onselect,
    oncreate,
    oncontext,
    onnewcontext,
    onrename,
    onmovetotrash,
  }: {
    node: TreeNode;
    activePath: string | null;
    depth?: number;
    inModel?: boolean;
    onselect: (node: TreeNode) => void;
    oncontext: (folder: string) => void;
    onnewcontext: (folder: string) => void;
    oncreate: (parentPath: string, kind: NewEntryKind) => void;
    onrename: (node: TreeNode) => void;
    onmovetotrash: (node: TreeNode) => void;
  } = $props();

  let actionsOpen = $state(false);
  let open = $state(true);
  let model = $derived(isModelFolder(node));
  let config = $derived(node.kind === "file" && isConfig(node.name));
  let isFolder = $derived(node.kind === "folder");
</script>

<div
  role="treeitem"
  aria-expanded={isFolder ? open : undefined}
  aria-selected={activePath === node.path}
>
  <div
    class:bg-sidebar-accent={activePath === node.path}
    class="group/tree-node hover:bg-sidebar-accent/70 flex h-7 items-center rounded-xl pr-1"
    style:padding-left={`${depth * 0.8 + 0.25}rem`}
  >
    <button
      type="button"
      class="focus-visible:ring-sidebar-ring flex min-w-0 flex-1 items-center gap-1.5 rounded-lg px-1.5 py-1 text-left text-xs outline-none focus-visible:ring-2"
      oncontextmenu={(event) => { event.preventDefault(); actionsOpen = true; }}
      onclick={() => (isFolder ? (open = !open) : onselect(node))}
    >
      {#if isFolder}
        <ChevronRightIcon
          class={`size-3 shrink-0 transition-transform ${open ? "rotate-90" : ""}`}
        />
        {#if model}
          <Boxes aria-label="LikeC4 model" class="text-primary size-4 shrink-0" />
        {:else if open}
          <FolderOpenIcon class="text-primary size-3.5 shrink-0" />
        {:else}
          <FolderIcon class="text-primary size-3.5 shrink-0" />
        {/if}
      {:else}
        <span class="w-3 shrink-0"></span>
        {#if config}
          <Braces class="text-muted-foreground size-3.5 shrink-0" />
        {:else if isSource(node.name)}
          <Box class="text-primary size-3.5 shrink-0" />
        {:else if isMarkdownFile(node.name)}
          <FileTextIcon class="text-muted-foreground size-3.5 shrink-0" />
        {:else if getDiagramDefinition(node.name)?.type === "excalidraw"}
          <PencilIcon class="text-primary size-3.5 shrink-0" />
        {:else}
          <FileCodeIcon class="text-muted-foreground size-3.5 shrink-0" />
        {/if}
      {/if}
      <span class="truncate font-mono">{node.name}</span>
    </button>

    {#if !config}
    <DropdownMenu.Root bind:open={actionsOpen}>
      <DropdownMenu.Trigger
        aria-label={`Actions for ${node.name}`}
        class="hover:bg-background focus-visible:ring-ring flex size-6 shrink-0 items-center justify-center rounded-lg opacity-0 outline-none group-hover/tree-node:opacity-100 focus:opacity-100 focus-visible:ring-2"
      >
        <MoreHorizontalIcon class="size-3.5" />
      </DropdownMenu.Trigger>
      <DropdownMenu.Content align="start">
        {#if isFolder}
          <NewEntries folder={node.path} inModel={model || inModel} {oncreate} {onnewcontext} />
          <DropdownMenu.Separator />
          {#if !model && !inModel}
            <DropdownMenu.Item onclick={() => oncontext(node.path)}>Folder context</DropdownMenu.Item>
            <DropdownMenu.Separator />
          {/if}
        {/if}
        <DropdownMenu.Item onclick={() => onrename(node)}>Rename</DropdownMenu.Item>
        <DropdownMenu.Item class="text-destructive" onclick={() => onmovetotrash(node)}>
          Move to trash
        </DropdownMenu.Item>
      </DropdownMenu.Content>
    </DropdownMenu.Root>
    {/if}
  </div>

  {#if isFolder && open}
    <div role="group">
      {#each node.children as child (child.path)}
        <ProjectTreeNode
          node={child}
          {activePath}
          depth={depth + 1}
          inModel={model || inModel}
          {onselect}
          {oncreate}
          {oncontext}
          {onnewcontext}
          {onrename}
          {onmovetotrash}
        />
      {/each}
    </div>
  {/if}
</div>
