<script lang="ts">
  import { onMount, untrack } from "svelte";
  import { MediaQuery } from "svelte/reactivity";
  import { errorMessage, projectsApi, type SaveStatus } from "@/api/projects";
  import { Button } from "$lib/components/ui/button";
  import { Handle, Pane, PaneGroup } from "$lib/components/ui/resizable";
  import MermaidEditor from "@/features/diagrams/components/mermaid-editor.svelte";
  import { renderMarkdownPreview } from "@/features/diagrams/chat-markdown";
  import type { SourceRange } from "@/features/diagrams/flowchart-source";
  import { getProjectFilesContext } from "@/features/projects/project-files-context";

  let { path, source = $bindable(""), saveStatus = $bindable("idle") }: {
    path: string;
    source?: string;
    saveStatus?: SaveStatus;
  } = $props();
  const project = getProjectFilesContext();
  const stacked = new MediaQuery("width < 44rem");
  let saved = $state("");
  let loading = $state(true);
  let loaded = $state(false);
  let error = $state("");
  let flushing = $state(false);
  let sourceEditor = $state<ReturnType<typeof MermaidEditor>>();
  let mounted = false;
  let savePromise: Promise<boolean> | undefined;
  let html = $derived(loaded ? renderMarkdownPreview(source) : "");

  async function load() {
    loading = true;
    source = "";
    saveStatus = "idle";
    error = "";
    try {
      const content = await projectsApi.readContext(project.projectName, path);
      if (!mounted) return;
      saved = content;
      source = content;
      loaded = true;
      saveStatus = "saved";
    } catch (cause) {
      if (mounted) error = errorMessage(cause);
    } finally {
      if (mounted) loading = false;
    }
  }

  function save() {
    if (savePromise) return savePromise;
    if (!loaded || source === saved) return Promise.resolve(true);
    const content = source;
    saveStatus = "saving";
    error = "";
    savePromise = projectsApi.writeContext(project.projectName, path, saved, content)
      .then(() => {
        saved = content;
        saveStatus = "saved";
        return true;
      })
      .catch((cause) => {
        error = errorMessage(cause);
        saveStatus = "error";
        return false;
      })
      .finally(() => { savePromise = undefined; });
    return savePromise;
  }

  async function flush() {
    flushing = true;
    try {
      while (loaded && (source !== saved || savePromise)) {
        if (!(await save())) return false;
      }
      return true;
    } finally {
      flushing = false;
    }
  }

  export function revealCode(range: SourceRange, expected: string) {
    if (loaded && source === expected) sourceEditor?.revealSource(range);
  }

  function handleKeydown(event: KeyboardEvent) {
    if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "s") {
      event.preventDefault();
      void save();
    }
  }

  onMount(() => {
    mounted = true;
    const unregister = project.registerContextEditor(
      flush,
      () => loaded && (source !== saved || Boolean(savePromise)),
      (content) => {
        if (!loaded || source !== saved) return;
        saved = content;
        source = content;
        sourceEditor?.replaceSource(content);
      },
    );
    void load();
    return () => {
      mounted = false;
      unregister();
    };
  });

  $effect(() => {
    if (!loaded || flushing) return;
    if (source === saved) {
      if (!savePromise) saveStatus = "saved";
      return;
    }
    untrack(() => {
      if (saveStatus !== "error") saveStatus = "saving";
    });
    const timer = window.setTimeout(() => void save(), 550);
    return () => window.clearTimeout(timer);
  });
</script>

<svelte:window onkeydown={handleKeydown} />
<section class="bg-background flex min-h-0 min-w-0 flex-1 flex-col" aria-label="Markdown workspace">
  {#if error}
    <div class="bg-destructive/5 flex flex-wrap items-center gap-2 border-b px-3 py-2">
      <p class="text-destructive flex-1 text-xs" role="alert">{error}</p>
      {#if loaded}
        <Button size="xs" variant="outline" onclick={save}>Retry save</Button>
        <Button size="xs" variant="ghost" onclick={project.discardContextFile}>Close without saving</Button>
      {:else}
        <Button size="xs" variant="outline" onclick={load}>Retry</Button>
      {/if}
    </div>
  {/if}

  {#if loaded}
    <PaneGroup class="min-h-0 flex-1" direction={stacked.current ? "vertical" : "horizontal"}
      autoSaveId={stacked.current ? "markdown-workspace-stacked" : "markdown-workspace"}>
      <Pane defaultSize={48} minSize={25} class="min-h-0 min-w-0">
        <MermaidEditor bind:this={sourceEditor} bind:value={source} initialValue={saved} language="markdown" />
      </Pane>
      <Handle withHandle aria-label="Resize Markdown editor and preview" aria-orientation={stacked.current ? "horizontal" : "vertical"}
        class="z-20 w-2 shrink-0 data-[direction=vertical]:h-2 [&>div]:bg-muted-foreground/45 hover:[&>div]:bg-primary" />
      <Pane defaultSize={52} minSize={25} class="flex min-h-0 min-w-0 flex-col">
        <div class="flex h-9 shrink-0 items-center border-b px-3 text-sm font-medium">Markdown preview</div>
        <div class="min-h-0 flex-1 overflow-auto p-4 sm:p-6">
          <article aria-label="Markdown preview"
            class="prose dark:prose-invert prose-sm prose-pre:bg-muted prose-pre:text-foreground max-w-3xl wrap-anywhere">
            {@html html}
          </article>
        </div>
      </Pane>
    </PaneGroup>
  {:else if loading}
    <div class="text-muted-foreground grid flex-1 place-content-center text-sm" role="status">Loading Markdown…</div>
  {/if}
</section>
