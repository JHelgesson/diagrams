<script lang="ts">
  import Boxes from "@lucide/svelte/icons/boxes";
  import Braces from "@lucide/svelte/icons/braces";
  import Box from "@lucide/svelte/icons/box";
  import ChevronRight from "@lucide/svelte/icons/chevron-right";
  import FileText from "@lucide/svelte/icons/file-text";
  import Folder from "@lucide/svelte/icons/folder";
  import FolderOpen from "@lucide/svelte/icons/folder-open";
  import MoreHorizontal from "@lucide/svelte/icons/more-horizontal";
  import Network from "@lucide/svelte/icons/network";
  import Pencil from "@lucide/svelte/icons/pencil";
  import * as ContextMenu from "$lib/components/ui/context-menu";
  import * as DropdownMenu from "$lib/components/ui/dropdown-menu";
  import { openContextMenuFromKeyboard } from "$lib/components/ui/context-menu/open-from-keyboard";
  import { getDiagramDefinition } from "@/features/diagrams/diagram-types";
  import { isMarkdownFile } from "@/features/context/context-scope";
  import { isConfig, isSource, isModelFolder } from "@/features/likec4/files";
  import type { TreeNode } from "@/api/projects";
  import { getProjectFilesContext } from "../project-files-context";
  import FileActions from "./file-actions.svelte";
  import ProjectTreeNode from "./project-tree-node.svelte";

  let {
    node, activePath, depth = 0, inModel = false, expanded, allCollapsed, matches, onToggle,
  }: {
    node: TreeNode;
    activePath: string | null;
    depth?: number;
    inModel?: boolean;
    expanded: ReadonlyMap<string, boolean>;
    allCollapsed: boolean;
    matches: ReadonlySet<string> | undefined;
    onToggle: (path: string, open: boolean) => void;
  } = $props();

  const project = getProjectFilesContext();
  const modelLabelId = $props.id();
  let returnFocus = false;
  let model = $derived(isModelFolder(node));
  let config = $derived(node.kind === "file" && isConfig(node.name));
  let isFolder = $derived(node.kind === "folder");
  let active = $derived(activePath === node.path);
  let ancestor = $derived(isFolder && activePath?.startsWith(node.path + "/"));
  let open = $derived(expanded.get(node.path) ?? (!allCollapsed && (!!matches || depth === 0)));
  let row: HTMLButtonElement;
  let children = $derived(matches ? node.children.filter(child => matches?.has(child.path)) : node.children);
  let type = $derived(getDiagramDefinition(node.name)?.type);
  let extensionStart = $derived(!isFolder && !config ? node.name.lastIndexOf(".") : -1);
  let Icon = $derived(
    model ? Boxes : isFolder ? (open ? FolderOpen : Folder) : config ? Braces :
    isSource(node.name) ? Box : isMarkdownFile(node.name) ? FileText : type === "excalidraw" ? Pencil : Network,
  );
  let iconTone = $derived(
    model || isSource(node.name) ? "text-sidebar-primary" : isFolder || config ? "text-muted-foreground" :
    isMarkdownFile(node.name) ? "text-blue-600 dark:text-blue-400" :
    type === "excalidraw" ? "text-violet-600 dark:text-violet-400" : "text-emerald-700 dark:text-emerald-400",
  );

  function handleKey(event: KeyboardEvent & { currentTarget: HTMLElement }) {
    openContextMenuFromKeyboard(event);
    if (!isFolder || !children.length) return;
    if (event.key === "ArrowRight" && !open) {
      event.preventDefault();
      onToggle(node.path, true);
    } else if (event.key === "ArrowLeft" && open) {
      event.preventDefault();
      onToggle(node.path, false);
    }
  }
</script>

<div role="treeitem" aria-expanded={isFolder && children.length ? open : undefined} aria-selected={active}>
  <ContextMenu.Root>
    <ContextMenu.Trigger
      class={[
        "group/file relative flex h-7 min-w-0 items-center rounded-md pr-0.5",
        active ? "bg-sidebar-primary/12 text-sidebar-foreground" : "hover:bg-sidebar-accent",
        "data-[state=open]:bg-sidebar-accent",
      ]}
      style={`padding-left: calc(${Math.min(depth, 7)} * var(--file-indent-step))`}
    >
      {#if active}
        <span class="bg-sidebar-primary absolute top-1.5 bottom-1.5 left-0 w-0.5 rounded-full" aria-hidden="true"></span>
      {/if}
      <button
        bind:this={row}
        type="button"
        class="focus-visible:ring-sidebar-ring flex h-full min-w-0 flex-1 items-center gap-1.5 rounded-md px-1 text-left text-xs outline-none focus-visible:ring-2 focus-visible:ring-inset"
        class:font-semibold={active || ancestor || model}
        class:font-medium={isFolder && !ancestor && !model}
        title={node.path}
        data-active-file={active ? "" : undefined}
        aria-current={active ? "true" : undefined}
        aria-label={node.name}
        aria-describedby={model ? modelLabelId : undefined}
        aria-keyshortcuts="Shift+F10"
        onclick={() => isFolder ? onToggle(node.path, !open) : project.openFile(node)}
        onkeydown={handleKey}
      >
        <span class="text-muted-foreground grid size-3 shrink-0 place-items-center" aria-hidden="true">
          {#if isFolder && children.length}
            <ChevronRight class={["size-3 transition-transform", open && "rotate-90"]} />
          {/if}
        </span>
        <Icon class={["size-3.5 shrink-0", iconTone]} aria-hidden="true" />
        {#if extensionStart > 0}
          <span class="flex min-w-0 items-baseline">
            <span class="truncate">{node.name.slice(0, extensionStart)}</span>
            <span class="text-muted-foreground shrink-0 whitespace-nowrap">{node.name.slice(extensionStart)}</span>
          </span>
        {:else if model}
          <span class="flex min-w-0 items-baseline gap-1.5">
            <span class="truncate">{node.name}</span>
            <span id={modelLabelId} class="text-muted-foreground shrink-0 text-[0.65rem] font-normal">LikeC4</span>
          </span>
        {:else}
          <span class="truncate">{node.name}</span>
        {/if}
      </button>

      <DropdownMenu.Root>
        <DropdownMenu.Trigger
          aria-label={`Actions for ${node.name}`}
          class={[
            "hover:bg-background focus-visible:ring-sidebar-ring text-muted-foreground flex size-6 shrink-0 items-center justify-center rounded-md outline-none focus-visible:ring-2",
            "opacity-100 pointer-fine:opacity-0 group-hover/file:opacity-100 group-focus-within/file:opacity-100 data-[state=open]:opacity-100",
            active && "pointer-fine:opacity-100",
          ]}
        >
          <MoreHorizontal class="size-3.5" aria-hidden="true" />
        </DropdownMenu.Trigger>
        <DropdownMenu.Content align="end" class="workspace-menu">
          <FileActions {node} inModel={model || inModel} />
        </DropdownMenu.Content>
      </DropdownMenu.Root>
    </ContextMenu.Trigger>
    <ContextMenu.Content class="workspace-menu"
      onEscapeKeydown={() => { returnFocus = true; }}
      onCloseAutoFocus={event => {
        if (!returnFocus) return;
        returnFocus = false;
        event.preventDefault();
        row?.focus({ preventScroll: true });
      }}>
      <FileActions {node} inModel={model || inModel} contextual />
    </ContextMenu.Content>
  </ContextMenu.Root>

  {#if isFolder && open && children.length}
    <div role="group" class="relative">
      {#if depth < 7}
        <span class="border-sidebar-border pointer-events-none absolute inset-y-0 z-10 border-l"
          style:left={`calc(${depth} * var(--file-indent-step) + 0.625rem)`} aria-hidden="true"></span>
      {/if}
      {#each children as child (child.path)}
        <ProjectTreeNode node={child} {activePath} depth={depth + 1} inModel={model || inModel}
          {expanded} {allCollapsed} {matches} {onToggle} />
      {/each}
    </div>
  {/if}
</div>

<style>
  [role="treeitem"] {
    /* Leave room for the filename suffix and row actions in a narrow panel. */
    --file-indent-step: clamp(0px, calc((100cqw - 9rem) / 7), 0.75rem);
  }
</style>
