<script lang="ts">
  import { resolve } from "$app/paths";
  import ArrowRightIcon from "@lucide/svelte/icons/arrow-right";
  import FolderIcon from "@lucide/svelte/icons/folder";
  import FolderPlusIcon from "@lucide/svelte/icons/folder-plus";
  import SearchIcon from "@lucide/svelte/icons/search";
  import RefreshCwIcon from "@lucide/svelte/icons/refresh-cw";
  import SettingsIcon from "@lucide/svelte/icons/settings";
  import XIcon from "@lucide/svelte/icons/x";
  import { Button } from "$lib/components/ui/button";
  import { Input } from "$lib/components/ui/input";
  import ProductMark from "$lib/components/product-mark.svelte";
  import { productName } from "$lib/product";
  import { Spinner } from "$lib/components/ui/spinner";
  import type { Project } from "@/api/projects";

  let {
    projects, currentProject, loading, error, onnew, onrefresh,
  }: {
    projects: Project[];
    currentProject: string | null;
    loading: boolean;
    error: string;
    onnew: () => void;
    onrefresh: () => void;
  } = $props();

  let query = $state("");
  let search = $state<HTMLInputElement | null>(null);
  let term = $derived(query.trim().normalize("NFC").toLocaleLowerCase());
  let matches = $derived(projects
    .filter(project => project.name.normalize("NFC").toLocaleLowerCase().includes(term))
    .sort((a, b) => Number(b.name === currentProject) - Number(a.name === currentProject)));

  function clearSearch() {
    query = "";
    search?.focus();
  }
</script>

<main class="min-h-svh bg-[var(--workspace)]">
  <header class="surface-header border-b">
    <div class="mx-auto flex h-13 max-w-4xl items-center justify-between gap-3 px-4 sm:px-7">
      <div class="flex items-center gap-2">
        <ProductMark class="size-8" />
        <span class="text-base font-semibold tracking-tight">{productName}</span>
      </div>
      <Button href={resolve("/settings")} variant="ghost" size="sm" aria-label="Settings" title="Settings">
        <SettingsIcon aria-hidden="true" />
        <span class="hidden sm:inline">Settings</span>
      </Button>
    </div>
  </header>
  <div class="mx-auto max-w-4xl px-4 py-6 sm:px-7 sm:py-8">
    <div class="flex flex-wrap items-center justify-between gap-3">
      <h1 class="text-2xl font-semibold tracking-tight sm:text-3xl">Projects</h1>
      <Button size="sm" onclick={onnew}>
        <FolderPlusIcon aria-hidden="true" /> New project
      </Button>
    </div>

    <section aria-label="Local projects" class="workspace-surface mt-5" aria-busy={loading}>
      {#if projects.length || error}
        <div class="surface-header flex items-center justify-between gap-3 border-b px-3 py-2 sm:px-4">
          {#if projects.length}
            <div class="relative w-full max-w-sm">
              <SearchIcon class="text-muted-foreground pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2" aria-hidden="true" />
              <Input type="search" bind:ref={search} bind:value={query} aria-label="Find a project" placeholder="Find a project…"
                class="h-8 rounded-md pr-8 pl-8 [&::-webkit-search-cancel-button]:hidden" />
              {#if query}
                <Button aria-label="Clear project search" title="Clear search" variant="ghost" size="icon-xs"
                  class="absolute top-1/2 right-1 -translate-y-1/2 rounded-md" onclick={clearSearch}>
                  <XIcon aria-hidden="true" />
                </Button>
              {/if}
            </div>
          {:else}
            <span class="text-muted-foreground text-xs">Local projects</span>
          {/if}
          <Button aria-label="Refresh projects" title="Refresh projects" variant="ghost" size="icon-sm"
            class="rounded-md" onclick={onrefresh} disabled={loading}>
            <RefreshCwIcon class={loading ? "animate-spin" : ""} aria-hidden="true" />
          </Button>
        </div>
      {/if}

      {#if error}
        <div class="border-destructive/20 bg-destructive/5 border-b px-4 py-3" role="alert">
          <p class="text-destructive text-sm">{error}</p>
        </div>
      {/if}

      {#if loading && !projects.length}
        <p class="text-muted-foreground flex min-h-32 items-center justify-center gap-2 text-sm" role="status">
          <Spinner /> Loading projects…
        </p>
      {:else if matches.length}
        <ul class="divide-border divide-y">
          {#each matches as project (project.name)}
            <li>
              <a href={resolve("/projects/[project]", { project: project.name })}
                title={project.name} class="group hover:bg-muted/50 focus-visible:ring-ring flex min-h-13 items-center gap-3 px-3 py-2 transition-colors outline-none focus-visible:ring-2 focus-visible:ring-inset sm:px-4">
                <span class="bg-primary/10 text-primary grid size-8 shrink-0 place-items-center rounded-md">
                  <FolderIcon class="size-4" aria-hidden="true" />
                </span>
                <span class="min-w-0 flex-1 truncate text-sm font-medium">{project.name}</span>
                {#if project.name === currentProject}
                  <span class="text-muted-foreground shrink-0 text-xs">Last opened</span>
                {/if}
                <ArrowRightIcon class="text-muted-foreground group-hover:text-foreground size-4 shrink-0" aria-hidden="true" />
              </a>
            </li>
          {/each}
        </ul>
      {:else if term}
        <div class="grid min-h-32 content-center justify-items-center gap-2 p-4 text-center">
          <p class="text-sm font-medium" role="status">No projects match your search.</p>
          <Button variant="outline" size="sm" class="rounded-md" onclick={clearSearch}>Clear search</Button>
        </div>
      {:else if !error}
        <div class="grid min-h-34 content-center justify-items-start gap-1 px-4 py-5 sm:px-5">
          <p class="text-sm font-medium">No projects yet</p>
          <p class="text-muted-foreground text-sm">Create a project to keep related diagrams and documents together.</p>
        </div>
      {/if}
    </section>
    <p class="text-muted-foreground mt-3 text-xs">Project folders are stored in <code>~/.kumi-diagrams</code>.</p>
  </div>
</main>
