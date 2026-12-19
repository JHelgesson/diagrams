<script lang="ts">
  import { onMount, tick, untrack } from "svelte";
  import BookOpen from "@lucide/svelte/icons/book-open";
  import Download from "@lucide/svelte/icons/download";
  import ImagePlus from "@lucide/svelte/icons/image-plus";
  import Minus from "@lucide/svelte/icons/minus";
  import Pencil from "@lucide/svelte/icons/pencil";
  import Plus from "@lucide/svelte/icons/plus";
  import RotateCcw from "@lucide/svelte/icons/rotate-ccw";
  import { errorMessage, projectsApi, type SaveStatus, type TreeNode } from "@/api/projects";
  import { Button } from "$lib/components/ui/button";
  import * as Command from "$lib/components/ui/command";
  import * as Dialog from "$lib/components/ui/dialog";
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
  const readingPaneId = $props.id();
  const project = getProjectFilesContext();
  const zoomKey = "kumi.markdown.text-zoom";
  const minimumZoom = 70;
  const maximumZoom = 200;
  let zoom = $state(100);
  let mode = $state<"view" | "edit">("view");
  let editorOpened = $state(false);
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
  let html = $derived(preview ? withSketchImages(preview, matchingAssets ?? noAssets, project.hasProjectFile) : "");
  let renderingSketches = $derived(sketchKeys !== "[]" && !matchingAssets
    || Boolean(matchingAssets && [...matchingAssets.values()].some(asset => "data" in asset)
      && (mountedViews?.assets !== matchingAssets || mountedViews.preview !== preview)));

  $effect(() => {
    if (sourceScroll && previewScroll && previewArticle) return syncMarkdownScroll(sourceScroll, previewScroll, previewArticle, 1);
  });

  $effect(() => {
    const article = previewArticle;
    if (!article) return;
    function open(event: MouseEvent) {
      if (!(event.target instanceof Element)) return;
      const button = event.target.closest<HTMLElement>("button[data-open-sketch]");
      if (!button) return;
      const sketch = preview?.sketches[Number(button.dataset.openSketch)];
      if (sketch?.path) {
        const view = button.hasAttribute("data-model-source") ? undefined : sketch.view;
        void project.openSketch({ path: sketch.path, view });
      }
    }
    article.addEventListener("click", open);
    return () => article.removeEventListener("click", open);
  });

  $effect(() => {
    const location = project.contextLocation;
    const article = previewArticle;
    if (location?.document !== path || !article || !preview || renderingSketches) return;
    const matches = preview.sketches
      .map((sketch, index) => ({ sketch, index }))
      .filter(({ sketch }) => sketch.raw === location.sketch.raw);
    const index = matches.find(match => match.index === location.index)?.index
      ?? (matches.length === 1 ? matches[0].index : undefined);
    untrack(() => setMode("view"));
    void tick().then(() => {
      if (project.contextLocation !== location) return;
      const element = index === undefined ? undefined : article.querySelector<HTMLElement>(`[data-reference-index="${index}"]`);
      if (element) {
        element.tabIndex = -1;
        element.focus({ preventScroll: true });
        element.scrollIntoView({ block: "center" });
      } else {
        article.querySelector(`[data-markdown-line="${location.sketch.line}"]`)?.scrollIntoView({ block: "center" });
      }
      project.contextLocation = undefined;
    });
  });

  function setMode(next: "view" | "edit") {
    if (next === "edit") editorOpened = true;
    mode = next;
  }

  function setZoom(percent: number) {
    zoom = Math.max(minimumZoom, Math.min(maximumZoom, percent));
    try {
      localStorage.setItem(zoomKey, String(zoom));
    } catch {
      // Text zoom remains available when the preference cannot be stored.
    }
  }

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
        project.invalidateReferences();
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

  export async function revealCode(range: SourceRange, expected: string) {
    if (!loaded || source !== expected) return;
    setMode("edit");
    await tick();
    if (source === expected) sourceEditor?.revealSource(range);
  }

  function handleKeydown(event: KeyboardEvent) {
    if (event.defaultPrevented || (!event.metaKey && !event.ctrlKey) || event.altKey) return;
    if (event.key.toLowerCase() === "s") {
      event.preventDefault();
      void save();
    }
    if (pickerOpen || !loaded) return;
    switch (event.key) {
      case "+":
      case "=":
        event.preventDefault();
        setZoom(zoom + 10);
        break;
      case "-":
        event.preventDefault();
        setZoom(zoom - 10);
        break;
      case "0":
        event.preventDefault();
        setZoom(100);
        break;
    }
  }

  onMount(() => {
    mounted = true;
    try {
      const stored = Number(localStorage.getItem(zoomKey));
      if (stored >= minimumZoom && stored <= maximumZoom) zoom = stored;
    } catch {
      // Use the default text size when preferences are unavailable.
    }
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
<section class="workspace-surface flex min-h-0 flex-1 flex-col" aria-label="Markdown workspace">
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
    <div class="surface-header flex min-h-10 shrink-0 flex-wrap items-center justify-between gap-x-3 gap-y-1 border-b px-3 py-1.5">
      <div role="group" aria-label="Markdown mode" class="bg-muted inline-flex items-center gap-0.5 rounded-lg p-0.5">
        <Button size="xs" variant="ghost" aria-pressed={mode === "view"} aria-controls={readingPaneId}
          class="rounded-md px-2.5 aria-pressed:bg-background aria-pressed:shadow-sm" onclick={() => setMode("view")}>
          <BookOpen aria-hidden="true" /> View
        </Button>
        <Button size="xs" variant="ghost" aria-pressed={mode === "edit"}
          class="rounded-md px-2.5 aria-pressed:bg-background aria-pressed:shadow-sm" onclick={() => setMode("edit")}>
          <Pencil aria-hidden="true" /> Edit
        </Button>
      </div>
      <div class="flex items-center gap-2">
        <div role="group" aria-label="Markdown text zoom" class="inline-flex items-center rounded-md border">
          <Button size="icon-xs" variant="ghost" class="rounded-md" aria-label="Decrease Markdown text size" title="Decrease text size"
            disabled={zoom <= minimumZoom} onclick={() => setZoom(zoom - 10)}><Minus aria-hidden="true" /></Button>
          <Button size="xs" variant="ghost" class="min-w-11 rounded-md px-1 tabular-nums" aria-label={`Reset Markdown text size, currently ${zoom}%`} title="Reset text size"
            onclick={() => setZoom(100)}>{zoom}%</Button>
          <Button size="icon-xs" variant="ghost" class="rounded-md" aria-label="Increase Markdown text size" title="Increase text size"
            disabled={zoom >= maximumZoom} onclick={() => setZoom(zoom + 10)}><Plus aria-hidden="true" /></Button>
        </div>
        {#if mode === "edit"}
          <Button size="xs" variant="ghost" title="Insert sketch" aria-label="Insert sketch" onclick={() => pickerOpen = true}>
            <ImagePlus aria-hidden="true" /><span class="hidden sm:inline">Insert sketch</span>
          </Button>
          <Button size="xs" variant="ghost" title="Reset source" aria-label="Reset Markdown source" onclick={() => sourceEditor?.resetSource()}>
            <RotateCcw aria-hidden="true" /><span class="hidden sm:inline">Reset</span>
          </Button>
        {:else}
          <Button size="xs" variant="ghost" class="shrink-0" title="Export PDF" aria-label="Export PDF"
            disabled={renderingSketches || exporting} onclick={exportPdf}>
            <Download aria-hidden="true" />
            <span class="hidden sm:inline">Export PDF</span>
          </Button>
        {/if}
      </div>
    </div>
    {#if exportError && mode === "view"}
      <p class="text-destructive border-b px-3 py-2 text-xs" role="alert">{exportError}</p>
    {/if}
    <!-- A hidden pane keeps its layout for scroll mapping and preserves the editor's undo history. -->
    <div class="relative min-h-0 flex-1">
      {#if editorOpened}
        <div class="absolute inset-0" class:invisible={mode !== "edit"} inert={mode !== "edit"} style:--editor-text-scale={zoom / 100}>
          <MermaidEditor bind:this={sourceEditor} bind:scrollElement={sourceScroll} bind:value={source}
            initialValue={saved} language="markdown" hideHeader />
        </div>
      {/if}
      <div id={readingPaneId} bind:this={previewScroll} class="absolute inset-0 overflow-auto px-5 py-5 [overflow-anchor:none] sm:px-8 sm:py-7"
        class:invisible={mode !== "view"} inert={mode !== "view"}>
        <article aria-label="Markdown preview" aria-busy={renderingSketches} bind:this={previewArticle}
          style:font-size={`calc(0.875rem * ${zoom / 100})`}
          class="prose dark:prose-invert prose-sm prose-pre:bg-muted prose-pre:text-foreground mx-auto max-w-[75ch] wrap-anywhere">
          {@html html}
        </article>
      </div>
    </div>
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
  :global(.markdown-open-sketch) {
    margin-block: 0.25rem 0.75rem;
    padding: 0.2rem 0.5rem;
    border: 1px solid var(--border);
    border-radius: 0.375rem;
    color: var(--primary);
    font-size: 0.75rem;
    cursor: pointer;
  }
  :global(.markdown-open-sketch:hover) {
    background: var(--muted);
  }
</style>
