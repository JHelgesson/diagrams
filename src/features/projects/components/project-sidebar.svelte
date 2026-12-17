<script lang="ts">
  import { resolve } from "$app/paths";
  import FilePlusIcon from "@lucide/svelte/icons/file-plus-2";
  import ChevronsUpDownIcon from "@lucide/svelte/icons/chevrons-up-down";
  import FolderIcon from "@lucide/svelte/icons/folder";
  import PlusIcon from "@lucide/svelte/icons/plus";
  import RefreshCwIcon from "@lucide/svelte/icons/refresh-cw";
  import SettingsIcon from "@lucide/svelte/icons/settings";
  import ProjectTreeNode from "./project-tree-node.svelte";
  import { Button } from "$lib/components/ui/button";
  import FileTextIcon from "@lucide/svelte/icons/file-text";
  import * as DropdownMenu from "$lib/components/ui/dropdown-menu";
  import * as Sidebar from "$lib/components/ui/sidebar";
  import { hasModelConfig } from "@/features/likec4/files";
  import NewEntries from "./new-entries.svelte";
  import type { NewEntryKind } from "../entry-dialog-state.svelte";
  import type { Project, TreeNode } from "@/api/projects";

  let {
    projectName,
    tree,
    activePath,
    loading = false,
    projects,
    loadingProjects = false,
    onselect,
    oncreate,
    oncontext,
    onnewcontext,
    onrename,
    onmovetotrash,
    onrefresh,
    onrefreshprojects,
    onopenproject,
    onnewproject,
    onsettings,
  }: {
    projectName: string;
    tree: TreeNode[];
    activePath: string | null;
    loading?: boolean;
    projects: Project[];
    loadingProjects?: boolean;
    onselect: (node: TreeNode) => void;
    oncontext: (folder: string) => void;
    onnewcontext: (folder: string) => void;
    oncreate: (parentPath: string, kind: NewEntryKind) => void;
    onrename: (node: TreeNode) => void;
    onmovetotrash: (node: TreeNode) => void;
    onrefresh: () => void;
    onrefreshprojects: () => void;
    onopenproject: (name: string) => void;
    onnewproject: () => void;
    onsettings: () => void;
  } = $props();
</script>

<Sidebar.Root collapsible="offcanvas" class="border-r">
  <Sidebar.Header class="h-11 shrink-0 justify-center border-b px-2 py-0">
    <div class="flex items-center gap-2">
      <DropdownMenu.Root>
        <DropdownMenu.Trigger
          class="hover:bg-sidebar-accent focus-visible:ring-sidebar-ring flex min-w-0 flex-1 items-center gap-2 rounded-md p-1 text-left outline-none focus-visible:ring-2"
        >
          <div class="bg-primary/10 text-primary grid size-6 shrink-0 place-items-center rounded-md">
            <FolderIcon class="size-4" />
          </div>
          <span class="min-w-0 flex-1 truncate text-sm font-semibold">{projectName}</span>
          <ChevronsUpDownIcon class="text-muted-foreground size-3.5 shrink-0" />
        </DropdownMenu.Trigger>
        <DropdownMenu.Content align="start" class="w-60">
          <DropdownMenu.Label>Switch project</DropdownMenu.Label>
          {#if loadingProjects}
            <DropdownMenu.Item disabled>Loading projects...</DropdownMenu.Item>
          {:else}
            {#each projects as project (project.name)}
              <DropdownMenu.Item
                disabled={project.name === projectName}
                onclick={() => onopenproject(project.name)}
              >
                <FolderIcon />
                <span class="truncate">{project.name}</span>
              </DropdownMenu.Item>
            {/each}
          {/if}
          <DropdownMenu.Separator />
          <DropdownMenu.Item onclick={() => oncontext("")}><FileTextIcon />Project context</DropdownMenu.Item>
          {#if !hasModelConfig(tree)}
            <DropdownMenu.Item onclick={() => onnewcontext("")}><FilePlusIcon />New context…</DropdownMenu.Item>
          {/if}
          <DropdownMenu.Separator />
          <DropdownMenu.Item onclick={onnewproject}>
            <PlusIcon />
            New project
          </DropdownMenu.Item>
          <DropdownMenu.Item onclick={onrefreshprojects}>
            <RefreshCwIcon />
            Refresh projects
          </DropdownMenu.Item>
        </DropdownMenu.Content>
      </DropdownMenu.Root>
      <Button
        variant="ghost"
        size="icon-xs"
        aria-label="Refresh project"
        disabled={loading}
        onclick={onrefresh}
      >
        <RefreshCwIcon class={loading ? "animate-spin" : ""} />
      </Button>
    </div>
  </Sidebar.Header>

  <Sidebar.Content class="gap-1 p-1.5">
    <div class="flex items-center justify-between px-2">
      <span class="text-muted-foreground text-[0.62rem] font-semibold tracking-widest uppercase">
        Files
      </span>
      <DropdownMenu.Root>
        <DropdownMenu.Trigger aria-label="New" title="New" class="hover:bg-sidebar-accent flex h-6 items-center gap-1 rounded-md px-2 text-xs font-medium">
          <PlusIcon class="size-3.5" />New
        </DropdownMenu.Trigger>
        <DropdownMenu.Content align="end">
          <NewEntries folder="" inModel={hasModelConfig(tree)} {oncreate} {onnewcontext} />
        </DropdownMenu.Content>
      </DropdownMenu.Root>
    </div>

    {#if tree.length === 0}
      <p class="text-muted-foreground px-3 py-8 text-center text-xs">
        This project has no files.
      </p>
    {:else}
      <div role="tree" aria-label="Project files" class="select-none">
        {#each tree as node (node.path)}
          <ProjectTreeNode
            inModel={hasModelConfig(tree)}
            {node}
            {activePath}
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
  </Sidebar.Content>
  <Sidebar.Footer class="border-t p-1.5">
    <Button
      href={resolve("/settings")}
      onclick={(event) => {
        if (event.metaKey || event.ctrlKey || event.altKey || event.shiftKey) return;
        event.preventDefault();
        onsettings();
      }}
      variant="ghost"
      size="sm"
      class="w-full justify-start rounded-md"
    >
      <SettingsIcon />
      Settings
    </Button>
  </Sidebar.Footer>
</Sidebar.Root>
