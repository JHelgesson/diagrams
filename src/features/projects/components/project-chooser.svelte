<script lang="ts">
  import { resolve } from "$app/paths";
  import ArrowRightIcon from "@lucide/svelte/icons/arrow-right";
  import BoxesIcon from "@lucide/svelte/icons/boxes";
  import FileTextIcon from "@lucide/svelte/icons/file-text";
  import FolderIcon from "@lucide/svelte/icons/folder";
  import FolderPlusIcon from "@lucide/svelte/icons/folder-plus";
  import HistoryIcon from "@lucide/svelte/icons/history";
  import NetworkIcon from "@lucide/svelte/icons/network";
  import RefreshCwIcon from "@lucide/svelte/icons/refresh-cw";
  import SearchIcon from "@lucide/svelte/icons/search";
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
  let recent = $derived(projects.find(project => project.name === currentProject));
  let matches = $derived(projects
    .filter(project => project.name.normalize("NFC").toLocaleLowerCase().includes(term))
    .sort((a, b) => Number(b.name === recent?.name) - Number(a.name === recent?.name)));

  function clearSearch() {
    query = "";
    search?.focus();
  }

  function projectHref(project: Project) {
    return resolve("/projects/[project]", { project: project.name });
  }
</script>

<main class="min-h-svh bg-[var(--workspace)]">
  <header class="border-b bg-card">
    <div class="mx-auto flex h-14 max-w-[70rem] items-center justify-between gap-3 px-5 sm:px-8">
      <div class="flex items-center gap-2">
        <ProductMark class="size-9" />
        <span class="text-base font-semibold tracking-tight">{productName}</span>
      </div>
      <Button href={resolve("/settings")} variant="outline" size="sm" class="rounded-lg bg-card">
        <SettingsIcon aria-hidden="true" />
        Settings
      </Button>
    </div>
  </header>

  <div class="mx-auto max-w-[70rem] px-5 py-5 sm:px-8 sm:py-8">
    <section aria-labelledby="projects-title" class="welcome relative isolate overflow-hidden rounded-[1.4rem] border">
      <div class="relative z-10 min-w-0 px-6 py-7 sm:px-10 sm:py-9 md:w-3/5">
        <h1 id="projects-title" class="text-4xl font-semibold tracking-[-0.055em] sm:text-5xl">Your projects</h1>

        {#if recent}
          <a href={projectHref(recent)}
            class="group mt-5 flex min-h-15 w-full max-w-sm items-center gap-3 rounded-xl border border-primary/14 bg-card/80 px-3 py-2.5 text-left shadow-xs outline-none transition-colors hover:border-primary/35 hover:bg-card focus-visible:ring-2 focus-visible:ring-ring"
            title={recent.name}>
            <span class="grid size-9 shrink-0 place-items-center rounded-lg bg-primary/10 text-primary">
              <HistoryIcon class="size-4.5" aria-hidden="true" />
            </span>
            <span class="min-w-0 flex-1">
              <span class="block text-xs font-medium text-muted-foreground">Continue working</span>
              <span class="block truncate text-sm font-semibold">{recent.name}</span>
            </span>
            <ArrowRightIcon class="size-4 shrink-0 text-muted-foreground group-hover:text-primary" aria-hidden="true" />
          </a>
        {:else if !loading && !error && !projects.length}
          <p class="mt-4 max-w-xs text-sm leading-relaxed text-muted-foreground">
            Create a project to keep related diagrams, drawings, models and notes together.
          </p>
        {/if}

        <Button size="default" class="mt-5 h-10 gap-2 rounded-lg px-3.5"
          variant={recent ? "outline" : "default"} onclick={onnew}>
          <FolderPlusIcon aria-hidden="true" /> New project
        </Button>
      </div>

      <div class="welcome-art" aria-hidden="true">
        <div class="art-link art-link-top"></div>
        <div class="art-link art-link-bottom"></div>
        <div class="art-card art-note"><FileTextIcon class="size-6" /></div>
        <div class="art-card art-model"><BoxesIcon class="size-6" /></div>
        <div class="art-card art-diagram"><NetworkIcon class="size-9" /></div>
      </div>
    </section>

    <section aria-labelledby="local-projects" class="mt-7 sm:mt-8" aria-busy={loading}>
      <div class="flex flex-wrap items-center justify-between gap-3">
        <h2 id="local-projects" class="text-lg font-semibold tracking-tight">Local projects</h2>
        <div class="flex min-w-0 items-center gap-2">
          {#if projects.length}
            <div class="relative min-w-0">
              <SearchIcon class="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
              <Input type="search" bind:ref={search} bind:value={query} aria-label="Find a project" placeholder="Find a project…"
                class="h-9 w-full rounded-lg bg-card pr-8 pl-9 sm:w-56 [&::-webkit-search-cancel-button]:hidden" />
              {#if query}
                <Button aria-label="Clear project search" title="Clear search" variant="ghost" size="icon-xs"
                  class="absolute top-1/2 right-1.5 -translate-y-1/2" onclick={clearSearch}>
                  <XIcon aria-hidden="true" />
                </Button>
              {/if}
            </div>
          {/if}
          <Button aria-label="Refresh projects" title="Refresh projects" variant="outline" size="icon"
            class="rounded-lg bg-card" onclick={onrefresh} disabled={loading}>
            <RefreshCwIcon class={loading ? "animate-spin" : ""} aria-hidden="true" />
          </Button>
        </div>
      </div>

      {#if error}
        <p class="mt-3 rounded-xl border border-destructive/20 bg-destructive/5 px-4 py-3 text-sm text-destructive" role="alert">{error}</p>
      {/if}

      {#if loading && !projects.length}
        <p class="project-feedback" role="status"><Spinner /> Loading projects…</p>
      {:else if matches.length}
        <ul class="mt-3 grid gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
          {#each matches as project (project.name)}
            <li class="min-w-0">
              <a href={projectHref(project)} title={project.name}
                class="group flex min-h-17 h-full items-center gap-3 rounded-xl border bg-card px-3.5 py-3 shadow-xs outline-none transition-[border-color,background-color,box-shadow] hover:border-primary/30 hover:bg-accent/35 hover:shadow-sm focus-visible:ring-2 focus-visible:ring-ring">
                <span class="grid size-9 shrink-0 place-items-center rounded-lg bg-muted text-muted-foreground group-hover:bg-primary/10 group-hover:text-primary">
                  <FolderIcon class="size-4.5" aria-hidden="true" />
                </span>
                <span class="min-w-0 flex-1 truncate text-sm font-medium">{project.name}</span>
                <ArrowRightIcon class="size-4 shrink-0 text-muted-foreground group-hover:text-primary" aria-hidden="true" />
              </a>
            </li>
          {/each}
        </ul>
      {:else if term}
        <div class="project-feedback">
          <p role="status">No projects match your search.</p>
          <Button variant="outline" size="sm" onclick={clearSearch}>Clear search</Button>
        </div>
      {:else if !error}
        <p class="project-feedback">No projects yet</p>
      {/if}
    </section>

    <p class="mt-5 text-xs text-muted-foreground">Project folders are stored in <code>~/.kumi-diagrams</code>.</p>
  </div>
</main>

<style>
  .welcome {
    background: linear-gradient(112deg, var(--card) 12%, var(--secondary) 100%);
    border-color: color-mix(in srgb, var(--primary) 15%, var(--border));
  }

  .welcome-art {
    position: absolute;
    top: 0;
    right: 0;
    bottom: 0;
    width: 49%;
    pointer-events: none;
    background-image:
      radial-gradient(circle, color-mix(in srgb, var(--primary) 22%, transparent) 1px, transparent 1.15px);
    background-size: 17px 17px;
    mask-image: linear-gradient(to right, transparent, black 22%);
  }

  .art-card {
    position: absolute;
    display: grid;
    place-items: center;
    width: 3.65rem;
    aspect-ratio: 1;
    border: 1px solid color-mix(in srgb, var(--primary) 19%, var(--border));
    border-radius: 0.9rem;
    color: var(--sidebar-accent-foreground);
    background: color-mix(in srgb, var(--card) 88%, var(--accent));
    box-shadow: 0 7px 16px -10px color-mix(in srgb, var(--primary) 45%, transparent);
    transform: translate(-50%, -50%);
  }

  .art-diagram {
    top: 49%;
    left: 47%;
    width: 5.2rem;
    border-radius: 1.15rem;
    background: var(--secondary);
    color: var(--secondary-foreground);
  }

  .art-note {
    top: 29%;
    left: 76%;
  }

  .art-model {
    top: 71%;
    left: 76%;
  }

  .art-link {
    position: absolute;
    left: 47%;
    width: 29%;
    border: 1px solid color-mix(in srgb, var(--primary) 34%, var(--border));
    border-right: 0;
    border-bottom: 0;
    border-radius: 0.75rem 0 0;
  }

  .art-link-top {
    top: 29%;
    height: 20%;
  }

  .art-link-bottom {
    top: 50%;
    height: 21%;
    border-top: 0;
    border-bottom: 1px solid color-mix(in srgb, var(--primary) 34%, var(--border));
    border-radius: 0 0 0 0.75rem;
  }

  .project-feedback {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: center;
    gap: 0.75rem;
    min-height: 6rem;
    margin-top: 0.75rem;
    padding-inline: 1rem;
    border: 1px solid var(--border);
    border-radius: var(--radius-xl);
    background: var(--card);
    color: var(--muted-foreground);
    font-size: 0.875rem;
    text-align: center;
  }

  @media (max-width: 47.99rem) {
    .welcome-art {
      display: none;
    }
  }
</style>
