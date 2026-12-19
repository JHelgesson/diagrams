<script lang="ts">
  import { beforeNavigate } from "$app/navigation";
  import { onMount, tick, untrack } from "svelte";
  import { MediaQuery } from "svelte/reactivity";
  import Boxes from "@lucide/svelte/icons/boxes";
  import MessageSquare from "@lucide/svelte/icons/message-square";
  import Scan from "@lucide/svelte/icons/scan";
  import { Button } from "$lib/components/ui/button";
  import * as ContextMenu from "$lib/components/ui/context-menu";
  import { openContextMenuFromKeyboard } from "$lib/components/ui/context-menu/open-from-keyboard";
  import { Handle, Pane, PaneGroup } from "$lib/components/ui/resizable";
  import { errorMessage, projectsApi, type ContextDocument, type SaveStatus } from "@/api/projects";
  import ContextEditor from "@/features/context/context-editor.svelte";
  import DiagramHeader from "@/features/diagrams/components/diagram-header.svelte";
  import SourceEditor from "@/features/diagrams/components/mermaid-editor.svelte";
  import { getProjectFilesContext } from "@/features/projects/project-files-context";
  import ModelChat from "./model-chat.svelte";
  import type { Sources } from "./analysis";
  import { isConfig, diagnosticMessage, diagnosticPath, modelRoot, modelSources } from "./files";
  import type { Camera, ModelData, present } from "./preview";

  let { projectName, path }: { projectName: string; path: string } = $props();
  const project = getProjectFilesContext();
  const stacked = new MediaQuery("width < 44rem");
  let markdownStatus = $state<SaveStatus>("idle");
  let files = $state.raw<ContextDocument[]>([]);
  let folder = $derived(modelRoot(files));
  let source = $state("");
  let config = $derived(files.find(file => isConfig(file.path)));
  let session = $derived(config ? project.modelSession(config.path) : undefined);
  let sources = $derived(modelSources(files, path, source));
  let activeFile = $derived(folder && config ? path.slice(folder.length + 1) : path);
  let chat = $state<ReturnType<typeof ModelChat>>();
  let saved = $state("");
  let status = $state<SaveStatus>("idle");
  let saveError = $state("");
  let loadError = $state("");
  let previewError = $state("");
  let diagnostics = $state("");
  let issue = $state<{ path: string; label: string; line: number }>();
  let editor = $state<ReturnType<typeof SourceEditor>>();
  let revision = $state(0);
  let busy = $state(true);
  let host = $state<HTMLDivElement>();
  let views = $state.raw<{id: string; label: string}[]>([]);
  let selected = $state("");
  let preview: ReturnType<typeof present> | undefined;
  let camera = $state.raw<Camera>();
  let worker: Worker;
  let sequence = 0;
  let request = 0;
  let writing: Promise<boolean> | undefined;

  async function load() {
    const current = ++request;
    try {
      const result = await projectsApi.readLikeC4Model(projectName, path);
      if (request !== current) return;
      const active = result.find(file => file.path === path);
      if (!active) throw new Error("The current file is missing from this model.");
      if (!writing && source === saved) {
        if (saved !== active.source) revision++;
        source = saved = active.source;
        status = "saved";
        saveError = "";
      }
      files = result;
      loadError = "";
      if (project.pendingModelLine?.path === path) {
        const { line } = project.pendingModelLine;
        project.pendingModelLine = undefined;
        await tick();
        goToLine(line);
      }
    } catch (cause) {
      if (request === current) loadError = errorMessage(cause);
    }
  }

  async function persist() {
    try {
      while (saved !== source) {
        const content = source;
        status = "saving";
        await projectsApi.writeLikeC4File(projectName, path, saved, content);
        saved = content;
      }
      status = "saved";
      saveError = "";
      return true;
    } catch (cause) {
      saveError = errorMessage(cause);
      status = "error";
      return false;
    }
  }

  function flush() {
    if (!writing) writing = persist().finally(() => { writing = undefined; });
    return writing;
  }

  async function applied(next: Sources) {
    if (!config) return;
    if (!Object.hasOwn(next,activeFile)) {
      // A restore can remove the file that is currently open.
      await project.openFile({name:config.path.split("/").at(-1)!, path:config.path, kind:"file", children:[]});
    } else {
      await load();
    }
    await project.refreshTree();
  }

  function choose(id: string) {
    if (selected !== id) camera = undefined;
    selected = id;
    project.selectedModelViews.set(folder, id);
    preview?.render(id);
  }

  $effect(() => {
    const requested = project.referenceView;
    if (requested?.path !== path || !requested.view || project.contextEditor || !views.some(view => view.id === requested.view)) return;
    untrack(() => choose(requested.view!));
    project.referenceView = undefined;
  });

  function goToLine(line: number) {
    const lines = source.split("\n");
    const from = lines.slice(0, Math.min(line - 1, lines.length - 1)).reduce((n, text) => n + text.length + 1, 0);
    editor?.goToSource({ from, to: from });
  }

  async function showIssue() {
    if (!issue) return;
    if (issue.path === path) return goToLine(issue.line);
    const target = { path: issue.path, line: issue.line };
    project.pendingModelLine = target;
    await project.openFile({ name: issue.label, path: target.path, kind: "file", children: [] });
    if (project.activePath !== target.path) project.pendingModelLine = undefined;
  }

  type Result = { id: number; data?: ModelData; error?: string; file?: string; line?: number; diagnostics?: string };

  async function display(result: Result) {
    if (result.id !== sequence) return;
    try {
      issue = undefined;
      diagnostics = result.diagnostics ?? "";
      if (!result.data) {
        const file = result.file && diagnosticPath(files, result.file);
        if (file && result.file && result.line) issue = { path: file, label: result.file, line: result.line };
        previewError = diagnosticMessage(result.error || "Cannot build model.");
        return;
      }
      const { present } = await import("./preview");
      if (result.id !== sequence || !host) return;
      preview?.destroy();
      camera = undefined;
      preview = present(host, result.data, choose, value => camera = value);
      views = preview.views;
      const preferred = project.selectedModelViews.get(folder) ?? "index";
      choose(views.find(v => v.id === preferred)?.id ?? views[0]?.id ?? "");
      previewError = views.length ? "" : "Define a view to preview this model.";
    } catch (cause) {
      previewError = errorMessage(cause);
    } finally {
      if (result.id === sequence) busy = false;
    }
  }

  onMount(() => {
    const unregister = project.registerDiagramFlush(flush);
    worker = new Worker(new URL("./model.worker.ts", import.meta.url), { type: "module" });
    worker.onmessage = (event: MessageEvent<Result>) => void display(event.data);
    worker.onerror = event => {
      busy = false;
      previewError = event.message || "Cannot start the LikeC4 engine.";
    };
    return () => {
      ++sequence;
      ++request;
      unregister();
      worker.terminate();
      preview?.destroy();
    };
  });

  // Refresh related files after adding, removing or renaming model sources.
  $effect(() => {
    if (!project.loading) void load();
  });

  $effect(() => {
    if (!files.length) return;
    const snapshot = sources;
    const id = ++sequence;
    busy = true;
    const timer = setTimeout(() => worker.postMessage({id, sources:snapshot}), 350);
    return () => clearTimeout(timer);
  });

  $effect(() => {
    if (!files.length || source === saved) {
      if (!writing && files.length) status = "saved";
      return;
    }
    untrack(() => { if (!saveError) status = "saving"; });
    const timer = setTimeout(flush, 550);
    return () => clearTimeout(timer);
  });

  beforeNavigate(({cancel}) => {
    if (source !== saved || writing) {
      cancel();
      void flush();
    }
  });
</script>

<svelte:window onkeydown={(event) => {
  if (!project.contextEditor && (event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "s") {
    event.preventDefault();
    void flush();
  }
}} onblur={() => { if (status === "saving") void flush(); }} />

{#if project.contextEditor}
  <DiagramHeader filePath={project.contextEditor} saveStatus={markdownStatus} onCloseFile={project.closeContextFile} />
  {#key project.contextEditor}
    <div class="workbench flex min-h-0 min-w-0 flex-1">
      <ContextEditor path={project.contextEditor} bind:saveStatus={markdownStatus} />
    </div>
  {/key}
{:else}
  <DiagramHeader filePath={path} saveStatus={status} chatLabel="Model chat" chatOpen={session?.open}
    onReferences={selected ? () => project.showReferences({ path: config?.path ?? path, view: selected }) : undefined}
    onChat={session ? () => { if (session) session.open = !session.open; } : undefined}
    onHistory={session ? () => chat?.history() : undefined} />
{/if}
<section class={project.contextEditor ? "hidden" : "workbench flex min-h-0 min-w-0 flex-1 flex-col gap-2"} aria-label="LikeC4 workspace">
  {#if loadError || saveError}
    <div role="alert" class="bg-destructive/5 flex items-center gap-2 border-b px-3 py-2 text-xs">
      <span class="text-destructive flex-1">{loadError || saveError}</span>
      {#if saveError}
        <Button size="xs" variant="outline" onclick={flush}>Retry save</Button>
        <Button size="xs" variant="ghost" onclick={() => {
          if (window.confirm("Discard your unsaved changes and read the file from disk?")) {
            source = saved;
            files = [];
            void load();
          }
        }}>Discard and reload</Button>
      {:else}
        <Button size="xs" variant="outline" onclick={load}>Reload</Button>
      {/if}
    </div>
  {/if}
  {#if files.length}
    <PaneGroup class="min-h-0 flex-1" direction={stacked.current ? "vertical" : "horizontal"}
      autoSaveId={stacked.current ? "model-chat-stacked" : "model-chat"}>
      <Pane order={1} minSize={40} class="min-h-0 min-w-0">
        <PaneGroup class="min-h-0 flex-1" direction={stacked.current ? "vertical" : "horizontal"}
          autoSaveId={stacked.current ? "likec4-stacked" : "likec4-workspace"}>
          <Pane defaultSize={40} minSize={20} class="min-h-0 min-w-0">
            {#key revision}
              <SourceEditor bind:this={editor} bind:value={source} initialValue={saved} language="likec4" />
            {/key}
          </Pane>
          <Handle withHandle aria-label="Resize LikeC4 editor and preview" aria-orientation={stacked.current ? "horizontal" : "vertical"}
            class="z-20 w-2 shrink-0 data-[direction=vertical]:h-2 [&>div]:bg-muted-foreground/45 hover:[&>div]:bg-primary" />
          <Pane defaultSize={60} minSize={25} class="workspace-surface flex min-h-0 flex-col">
            <div class="surface-header flex h-10 shrink-0 items-center gap-2 border-b px-3 text-xs">
              <Boxes class="text-primary size-4 shrink-0" />
              <span class="min-w-0 truncate font-semibold" title={folder}>{folder.split("/").at(-1) || projectName}</span>
              {#if busy}<span class="text-muted-foreground" role="status">Updating…</span>{/if}
              {#if views.length}
                <select aria-label="LikeC4 view" class="bg-background ml-auto h-7 max-w-[60%] rounded-md border py-0 pl-2 pr-7 text-xs"
                  value={selected} onchange={event => choose(event.currentTarget.value)}>
                  {#each views as view (view.id)}
                    <option value={view.id}>{view.label}</option>
                  {/each}
                </select>
              {/if}
            </div>
            {#if previewError}
              <div class="text-destructive bg-destructive/5 max-h-32 shrink-0 overflow-auto border-b px-3 py-2 text-xs break-words" role="alert">
                {#if issue}
                  <button class="mr-1 cursor-pointer font-semibold underline underline-offset-2" onclick={showIssue}>{issue.label}:{issue.line}</button>
                {/if}
                {previewError}
                {#if views.length}<span class="text-muted-foreground block">Showing the last valid model.</span>{/if}
              </div>
            {/if}
            <ContextMenu.Root>
              <ContextMenu.Trigger disabled={!camera} class="relative isolate min-h-0 min-w-0 flex-1 overflow-hidden"
                onkeydown={camera ? openContextMenuFromKeyboard : undefined}>
                <div class="h-full w-full" bind:this={host}></div>
              </ContextMenu.Trigger>
              {#if camera}
                <ContextMenu.Content class="workspace-menu">
                  <ContextMenu.Label class="truncate">{views.find(view => view.id === selected)?.label ?? "LikeC4 preview"}</ContextMenu.Label>
                  <ContextMenu.Item onSelect={() => camera?.fitView()}><Scan />Fit to view</ContextMenu.Item>
                  {#if session}
                    {@const current = session}
                    <ContextMenu.Item onSelect={() => current.open = true}><MessageSquare />Chat with model</ContextMenu.Item>
                  {/if}
                </ContextMenu.Content>
              {/if}
            </ContextMenu.Root>
          </Pane>
        </PaneGroup>
      </Pane>
      {#if session}
        <ModelChat bind:this={chat} {session} {sources} {activeFile} view={selected} stacked={stacked.current}
          diagnostics={busy ? "" : diagnostics || previewError}
          {flush} onApplied={applied} />
      {/if}
    </PaneGroup>
  {/if}
</section>
