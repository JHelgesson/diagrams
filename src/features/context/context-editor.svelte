<script lang="ts">
  import { onMount, untrack } from "svelte";
  import Download from "@lucide/svelte/icons/download";
  import ImagePlus from "@lucide/svelte/icons/image-plus";
  import { MediaQuery } from "svelte/reactivity";
  import { errorMessage, projectsApi, type SaveStatus, type TreeNode } from "@/api/projects";
  import { Button } from "$lib/components/ui/button";
  import * as Command from "$lib/components/ui/command";
  import * as Dialog from "$lib/components/ui/dialog";
  import { Handle, Pane, PaneGroup } from "$lib/components/ui/resizable";
  import MermaidEditor from "@/features/diagrams/components/mermaid-editor.svelte";
  import type { SourceRange } from "@/features/diagrams/flowchart-source";
  import { isLikeC4 } from "@/features/likec4/files";
  import { getProjectFilesContext } from "@/features/projects/project-files-context";
  import { loadProjectSketches, mountLikeC4Sketches, parseMarkdownDocument, projectSketches,
    readSketchModel, sketchReference, sketchTargets, withSketchImages, type SketchAssets } from "./markdown-sketches";
  import { printMarkdown } from "./markdown-print";
  import { syncMarkdownScroll } from "./markdown-scroll";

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
  let pickerOpen = $state(false);
  let viewPicker = $state.raw<{ file: TreeNode; views?: { id: string; label: string }[]; error?: string }>();
  let viewRequest: AbortController | undefined;
  let previewArticle = $state<HTMLElement>();
  let sourceScroll = $state<HTMLDivElement | null>(null);
  let previewScroll = $state<HTMLDivElement>();
  let exportError = $state("");
  let exporting = $state(false);
  let printSession: AbortController | undefined;
  const noAssets: SketchAssets = new Map();
  let files = $derived(pickerOpen ? projectSketches(project.tree) : []);
  let preview = $derived(loaded ? parseMarkdownDocument(source, path) : undefined);
  let sketchKeys = $derived(JSON.stringify(sketchTargets(preview)));
  let renderedSketches = $state.raw<{ paths: string; tree: TreeNode[]; assets: SketchAssets }>();
  let mountedViews = $state.raw<{ preview: typeof preview; assets: SketchAssets }>();
  let matchingAssets = $derived(renderedSketches?.paths === sketchKeys && renderedSketches.tree === project.tree
    ? renderedSketches.assets : undefined);
  let html = $derived(preview ? withSketchImages(preview, matchingAssets ?? noAssets) : "");
  let renderingSketches = $derived(sketchKeys !== "[]" && !matchingAssets
    || Boolean(matchingAssets && [...matchingAssets.values()].some(asset => "data" in asset)
      && (mountedViews?.assets !== matchingAssets || mountedViews.preview !== preview)));

  $effect(() => {
    if (sourceScroll && previewScroll && previewArticle) return syncMarkdownScroll(sourceScroll, previewScroll, previewArticle);
  });

  $effect(() => {
    const paths = sketchKeys;
    const tree = project.tree;
    if (paths === "[]") return;
    const session = new AbortController();
    const timer = window.setTimeout(async () => {
      const assets = await loadProjectSketches(project.projectName, JSON.parse(paths), session.signal);
      if (!session.signal.aborted) renderedSketches = { paths, tree, assets };
    }, 160);
    return () => {
      session.abort();
      window.clearTimeout(timer);
    };
  });

  $effect(() => {
    const article = previewArticle;
    const documentPreview = preview;
    const assets = matchingAssets;
    if (!article || !documentPreview || !assets || ![...assets.values()].some(asset => "data" in asset)) return;
    const session = new AbortController();
    void mountLikeC4Sketches(article, documentPreview, assets, session.signal)
      .catch(cause => {
        if (session.signal.aborted) return;
        for (const element of article.querySelectorAll("[data-likec4-sketch]")) {
          element.className = "markdown-sketch-status";
          element.textContent = errorMessage(cause);
        }
      })
      .then(() => {
        if (!session.signal.aborted) mountedViews = { preview: documentPreview, assets };
      });
    return () => session.abort();
  });

  function resetViewPicker() {
    viewRequest?.abort();
    viewRequest = undefined;
    viewPicker = undefined;
  }

  $effect(() => {
    if (!pickerOpen) resetViewPicker();
  });

  function insertSketch(file: TreeNode, view?: { id: string; label: string }) {
    sourceEditor?.insertSourceBlock(sketchReference(path, file, view));
    pickerOpen = false;
  }

  async function chooseSketch(file: TreeNode) {
    if (!isLikeC4(file.path)) {
      insertSketch(file);
      return;
    }
    resetViewPicker();
    const request = new AbortController();
    viewRequest = request;
    viewPicker = { file };
    try {
      const { views } = await readSketchModel(project.projectName, file.path, request.signal);
      if (!request.signal.aborted) viewPicker = { file, views };
    } catch (cause) {
      if (!request.signal.aborted) viewPicker = { file, error: errorMessage(cause) };
    }
  }

  async function exportPdf() {
    if (!previewArticle || renderingSketches || exporting) return;
    exporting = true;
    exportError = "";
    printSession?.abort();
    const session = new AbortController();
    printSession = session;
    try {
      await printMarkdown(previewArticle, path.split("/").at(-1)!, session.signal);
    } catch (cause) {
      if (!session.signal.aborted) exportError = errorMessage(cause);
    } finally {
      exporting = false;
    }
  }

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
      viewRequest?.abort();
      printSession?.abort();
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
        <MermaidEditor bind:this={sourceEditor} bind:scrollElement={sourceScroll} bind:value={source} initialValue={saved} language="markdown">
          {#snippet sourceActions()}
            <Button size="xs" variant="ghost" title="Insert sketch" aria-label="Insert sketch" onclick={() => pickerOpen = true}>
              <ImagePlus aria-hidden="true" />
              <span class="hidden sm:inline">Insert sketch</span>
            </Button>
          {/snippet}
        </MermaidEditor>
      </Pane>
      <Handle withHandle aria-label="Resize Markdown editor and preview" aria-orientation={stacked.current ? "horizontal" : "vertical"}
        class="z-20 w-2 shrink-0 data-[direction=vertical]:h-2 [&>div]:bg-muted-foreground/45 hover:[&>div]:bg-primary" />
      <Pane defaultSize={52} minSize={25} class="flex min-h-0 min-w-0 flex-col">
        <div class="flex h-9 shrink-0 items-center justify-between gap-2 border-b px-3 text-sm font-medium">
          <span class="truncate">Markdown preview</span>
          <Button size="xs" variant="ghost" class="shrink-0" title="Export PDF" aria-label="Export PDF"
            disabled={renderingSketches || exporting} onclick={exportPdf}>
            <Download aria-hidden="true" />
            <span class="hidden sm:inline">Export PDF</span>
          </Button>
        </div>
        {#if exportError}
          <p class="text-destructive border-b px-3 py-2 text-xs" role="alert">{exportError}</p>
        {/if}
        <div bind:this={previewScroll} class="min-h-0 flex-1 overflow-auto p-4 [overflow-anchor:none] sm:p-6">
          <article aria-label="Markdown preview" aria-busy={renderingSketches} bind:this={previewArticle}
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

<Dialog.Root bind:open={pickerOpen}>
  <Dialog.Content class="gap-0 overflow-hidden rounded-xl p-0 sm:max-w-lg" showCloseButton={false}>
    <Dialog.Header class="sr-only">
      <Dialog.Title>Insert sketch</Dialog.Title>
      <Dialog.Description>Choose an Excalidraw drawing, Mermaid diagram or LikeC4 view from this project.</Dialog.Description>
    </Dialog.Header>
    {#if viewPicker}
      {@const { file, views, error } = viewPicker}
      <div class="flex items-center gap-2 border-b px-3 py-2">
        <Button size="xs" variant="ghost" onclick={resetViewPicker}>Back</Button>
        <span class="truncate text-xs" title={file.path}>{file.path}</span>
      </div>
      {#if views?.length}
        <Command.Root loop>
          <Command.Input aria-label="Find a LikeC4 view" placeholder="Find a LikeC4 view…" />
          <Command.List class="max-h-[55dvh]">
            <Command.Empty>No matching views.</Command.Empty>
            {#each views as view (view.id)}
              <Command.Item value={view.id + " " + view.label} onSelect={() => insertSketch(file, view)}>
                <span class="truncate text-xs" title={view.id}>{view.label}</span>
                <span class="text-muted-foreground truncate text-xs">{view.id}</span>
              </Command.Item>
            {/each}
          </Command.List>
        </Command.Root>
      {:else if views}
        <p class="text-muted-foreground px-3 py-4 text-xs">No views in this model.</p>
      {:else if error}
        <p class="text-destructive px-3 py-4 text-xs" role="alert">{error}</p>
      {:else}
        <p class="text-muted-foreground px-3 py-4 text-xs" role="status">Loading LikeC4 views…</p>
      {/if}
    {:else}
      <Command.Root loop>
        <Command.Input aria-label="Find a sketch" placeholder="Find a sketch…" />
        <Command.List class="max-h-[55dvh]">
          <Command.Empty>No matching sketches in this project.</Command.Empty>
          {#each files as file (file.path)}
            <Command.Item value={file.path} onSelect={() => void chooseSketch(file)}>
              <ImagePlus aria-hidden="true" />
              <span class="truncate text-xs" title={file.path}>{file.path}</span>
            </Command.Item>
          {/each}
        </Command.List>
      </Command.Root>
    {/if}
  </Dialog.Content>
</Dialog.Root>

<style>
  :global([data-markdown-line]) {
    display: block;
    height: 0;
  }
</style>
