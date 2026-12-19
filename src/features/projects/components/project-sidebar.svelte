<script lang="ts">
  import { tick, untrack } from "svelte";
  import { SvelteMap } from "svelte/reactivity";
  import { resolve } from "$app/paths";
  import Check from "@lucide/svelte/icons/check";
  import ChevronsUpDown from "@lucide/svelte/icons/chevrons-up-down";
  import FileText from "@lucide/svelte/icons/file-text";
  import FoldVertical from "@lucide/svelte/icons/fold-vertical";
  import Folder from "@lucide/svelte/icons/folder";
  import FolderTree from "@lucide/svelte/icons/folder-tree";
  import Plus from "@lucide/svelte/icons/plus";
  import RefreshCw from "@lucide/svelte/icons/refresh-cw";
  import Search from "@lucide/svelte/icons/search";
  import Link from "@lucide/svelte/icons/link";
  import Settings from "@lucide/svelte/icons/settings";
  import X from "@lucide/svelte/icons/x";
  import { Button } from "$lib/components/ui/button";
  import ProductMark from "$lib/components/product-mark.svelte";
  import { productName } from "$lib/product";
  import * as ContextMenu from "$lib/components/ui/context-menu";
  import * as DropdownMenu from "$lib/components/ui/dropdown-menu";
  import * as Sidebar from "$lib/components/ui/sidebar";
  import { openContextMenuFromKeyboard } from "$lib/components/ui/context-menu/open-from-keyboard";
  import { hasModelConfig } from "@/features/likec4/files";
  import type { TreeNode } from "@/api/projects";
  import { getProjectFilesContext } from "../project-files-context";
  import FileActions from "./file-actions.svelte";
  import NewEntries from "./new-entries.svelte";
  import ProjectTreeNode from "./project-tree-node.svelte";

  let { activePath }: { activePath: string | null } = $props();
  const project = getProjectFilesContext();
  const sidebar = Sidebar.useSidebar();
  let query = $state("");
  let filter = $derived(query.trim().normalize("NFC").toLocaleLowerCase());
  let matches = $derived(filter ? matchingPaths(project.tree, filter) : undefined);
  const expanded = new SvelteMap<string, boolean>();
  const searchExpanded = new SvelteMap<string, boolean>();
  let allCollapsed = $state(false);
  let resultsCollapsed = $state(false);
  let filterInput: HTMLInputElement;
  let scrollArea: HTMLDivElement;
  let inModel = $derived(hasModelConfig(project.tree));

  function matchingPaths(tree: TreeNode[], term: string) {
    const paths = new Set<string>();
    function visit(node: TreeNode) {
      for (const child of node.children) visit(child);
      if (node.path.normalize("NFC").toLocaleLowerCase().includes(term) || node.children.some(child => paths.has(child.path))) {
        paths.add(node.path);
      }
    }
    for (const node of tree) visit(node);
    return paths;
  }

  $effect(() => {
    const path = activePath;
    if (!path) return;
    untrack(() => {
      if (sidebar.openMobile) sidebar.setOpenMobile(false);
      const parts = path.split("/");
      for (let depth = 1; depth < parts.length; depth++) expanded.set(parts.slice(0, depth).join("/"), true);
    });
  });

  $effect(() => {
    if (!activePath || project.loading) return;
    void tick().then(() => scrollArea?.querySelector("[data-active-file]")?.scrollIntoView({ block: "nearest", inline: "nearest" }));
  });

  function changeFilter(value: string) {
    query = value;
    searchExpanded.clear();
    resultsCollapsed = false;
  }

  function toggle(path: string, open: boolean) {
    (matches ? searchExpanded : expanded).set(path, open);
  }

  function collapseFolders() {
    if (matches) {
      searchExpanded.clear();
      resultsCollapsed = true;
    } else {
      expanded.clear();
      allCollapsed = true;
    }
  }

  function newContext(folder: string) {
    project.contextCreateFolder = folder;
  }
</script>

<Sidebar.Root collapsible="offcanvas" class="border-sidebar-border border-r">
  <Sidebar.Header class="h-12 shrink-0 justify-center border-b px-2 py-0">
    <ContextMenu.Root>
      <ContextMenu.Trigger>
        <DropdownMenu.Root>
          <DropdownMenu.Trigger
            aria-label={`Switch project · ${project.projectName}`}
            title={project.projectName}
            onkeydown={openContextMenuFromKeyboard}
            class="hover:bg-sidebar-accent focus-visible:ring-sidebar-ring flex h-8 w-full min-w-0 items-center gap-2 rounded-md p-1 text-left outline-none focus-visible:ring-2"
          >
            <span class="bg-sidebar-primary/12 text-sidebar-primary grid size-6 shrink-0 place-items-center rounded-md">
              <FolderTree class="size-3.5" aria-hidden="true" />
            </span>
            <span class="min-w-0 flex-1 truncate text-sm font-semibold tracking-tight">{project.projectName}</span>
            <ChevronsUpDown class="text-muted-foreground mr-1 size-3.5 shrink-0" aria-hidden="true" />
          </DropdownMenu.Trigger>
          <DropdownMenu.Content align="start" class="workspace-menu">
            <DropdownMenu.Label>Switch project</DropdownMenu.Label>
            {#if project.loadingProjects}
              <DropdownMenu.Item disabled>Loading projects…</DropdownMenu.Item>
            {:else}
              {#each project.projects as item (item.name)}
                <DropdownMenu.Item disabled={item.name === project.projectName} onSelect={() => project.openProject(item.name)}>
                  {#if item.name === project.projectName}<Check />{:else}<Folder />{/if}
                  <span class="truncate">{item.name}</span>
                </DropdownMenu.Item>
              {/each}
            {/if}
            <DropdownMenu.Separator />
            <DropdownMenu.Item onSelect={() => project.contextFolder = ""}><FileText />Project context</DropdownMenu.Item>
            <DropdownMenu.Separator />
            <DropdownMenu.Item onSelect={project.openProjectDialog}><Plus />New project</DropdownMenu.Item>
            <DropdownMenu.Item onSelect={project.refreshProjects}><RefreshCw />Refresh projects</DropdownMenu.Item>
          </DropdownMenu.Content>
        </DropdownMenu.Root>
      </ContextMenu.Trigger>
      <ContextMenu.Content class="workspace-menu"><FileActions {inModel} contextual /></ContextMenu.Content>
    </ContextMenu.Root>
  </Sidebar.Header>

  <Sidebar.Content class="gap-0 overflow-hidden p-0">
    <div class="grid shrink-0 gap-1.5 px-2 pt-2 pb-1.5">
      <div class="flex items-center justify-between gap-1">
        <h2 class="truncate pl-1 text-xs font-semibold">Files</h2>
        <div class="flex shrink-0 items-center gap-0.5">
          <Button size="icon-xs" variant="ghost" title="Check project links" aria-label="Check project links"
            disabled={project.loading} onclick={() => project.referenceDialog = "check"} class="rounded-md">
            <Link />
          </Button>
          <Button size="icon-xs" variant="ghost" title="Collapse folders" aria-label="Collapse folders"
            disabled={!project.tree.some(node => node.kind === "folder")} onclick={collapseFolders} class="rounded-md">
            <FoldVertical />
          </Button>
          <Button size="icon-xs" variant="ghost" title="Refresh files" aria-label="Refresh files"
            disabled={project.loading} onclick={project.refreshTree} class="rounded-md">
            <RefreshCw class={project.loading ? "animate-spin" : undefined} />
          </Button>
          <DropdownMenu.Root>
            <DropdownMenu.Trigger aria-label="New" title="New at project root"
              class="bg-sidebar-primary/12 text-sidebar-foreground hover:bg-sidebar-primary/20 focus-visible:ring-sidebar-ring ml-0.5 flex h-6 items-center gap-1 rounded-md px-2 text-xs font-semibold outline-none focus-visible:ring-2">
              <Plus class="text-sidebar-primary size-3.5" aria-hidden="true" />New
            </DropdownMenu.Trigger>
            <DropdownMenu.Content align="end" class="workspace-menu">
              <DropdownMenu.Label>New in {project.projectName}</DropdownMenu.Label>
              <NewEntries folder="" {inModel} oncreate={project.openCreateDialog} onnewcontext={newContext} />
            </DropdownMenu.Content>
          </DropdownMenu.Root>
        </div>
      </div>
      <div class="bg-background border-sidebar-border focus-within:ring-sidebar-ring flex h-7 min-w-0 items-center gap-1.5 rounded-md border px-2 focus-within:ring-1">
        <Search class="text-muted-foreground size-3.5 shrink-0" aria-hidden="true" />
        <input bind:this={filterInput} aria-label="Filter files" placeholder="Filter files…" value={query}
          oninput={event => changeFilter(event.currentTarget.value)}
          onkeydown={event => { if (event.key === "Escape" && query) { event.stopPropagation(); changeFilter(""); } }}
          class="placeholder:text-muted-foreground min-w-0 flex-1 border-0 bg-transparent p-0 text-xs outline-none focus:ring-0" />
        {#if query}
          <Button size="icon-xs" variant="ghost" title="Clear filter" aria-label="Clear filter" class="-mr-1 rounded-md"
            onclick={() => { changeFilter(""); filterInput.focus(); }}><X /></Button>
        {/if}
      </div>
    </div>

    <div class="min-h-0 flex-1 overflow-y-auto overscroll-contain px-1.5 pb-1.5" bind:this={scrollArea}>
      <div class="flex min-h-full flex-col select-none" aria-busy={project.loading}>
        {#if project.tree.length && (!matches || matches.size)}
          <div role="tree" aria-label="Project files" class="@container">
            {#each project.tree as node (node.path)}
              {#if !matches || matches.has(node.path)}
                <ProjectTreeNode {node} {activePath} {inModel} {matches} expanded={matches ? searchExpanded : expanded}
                  allCollapsed={matches ? resultsCollapsed : allCollapsed} onToggle={toggle} />
              {/if}
            {/each}
          </div>
        {/if}
        <ContextMenu.Root>
          <ContextMenu.Trigger class="flex min-h-10 flex-1 items-start justify-center" data-file-background>
            {#if project.error}
              <p class="text-destructive px-3 py-5 text-xs" role="alert">{project.error}</p>
            {:else if matches && !matches.size}
              <p class="text-muted-foreground px-3 py-5 text-center text-xs">No matching files</p>
            {:else if !project.tree.length}
              <p class="text-muted-foreground px-3 py-5 text-center text-xs">
                {project.loading ? "Loading files…" : "This project has no files."}
              </p>
            {/if}
          </ContextMenu.Trigger>
          <ContextMenu.Content class="workspace-menu"><FileActions {inModel} contextual /></ContextMenu.Content>
        </ContextMenu.Root>
      </div>
    </div>
  </Sidebar.Content>

  <Sidebar.Footer class="border-sidebar-border flex-row items-center justify-between gap-1 border-t px-2 py-1.5">
    <Button
      href={resolve("/")}
      onclick={event => {
        if (event.metaKey || event.ctrlKey || event.altKey || event.shiftKey) return;
        event.preventDefault();
        void project.switchProject();
      }}
      variant="ghost" size="sm" class="min-w-0 justify-start gap-1.5 px-1.5 text-xs"
      aria-label={`${productName} projects`} title="All projects"
    >
      <ProductMark class="size-6" />
      <span class="truncate font-semibold">{productName}</span>
    </Button>
    <Button
      href={project.settingsHref()}
      onclick={event => {
        if (event.metaKey || event.ctrlKey || event.altKey || event.shiftKey) return;
        event.preventDefault();
        void project.openSettings();
      }}
      variant="ghost"
      size="icon-sm"
      aria-label="Settings"
      title="Settings"
    >
      <Settings class="text-muted-foreground" aria-hidden="true" />
    </Button>
  </Sidebar.Footer>
</Sidebar.Root>
