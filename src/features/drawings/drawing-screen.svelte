<script lang="ts">
  import { beforeNavigate } from "$app/navigation";
  import { save } from "@tauri-apps/plugin-dialog";
  import { onMount } from "svelte";
  import { toast } from "svelte-sonner";
  import { Button } from "$lib/components/ui/button";
  import { errorMessage, exportApi, projectsApi, type SaveStatus } from "@/api/projects";
  import ContextEditor from "@/features/context/context-editor.svelte";
  import DiagramHeader from "@/features/diagrams/components/diagram-header.svelte";
  import DiagramVersions from "@/features/diagrams/components/diagram-versions.svelte";
  import { getProjectFilesContext } from "@/features/projects/project-files-context";
  import DrawingCanvas from "./drawing-canvas.svelte";
  import { DrawingDocument } from "./drawing-document.svelte";

  let { projectName, path }: { projectName: string; path: string } = $props();
  const project = getProjectFilesContext();
  // The route keys this screen by project and file path.
  // svelte-ignore state_referenced_locally
  const drawing = new DrawingDocument(projectName, path);
  let canvas = $state<ReturnType<typeof DrawingCanvas>>();
  let ready = $state(false);
  let loadError = $state("");
  let revision = $state(0);
  let versionsOpen = $state(false);
  let exporting = $state(false);
  let markdownStatus = $state<SaveStatus>("idle");

  async function load() {
    loadError = "";
    try {
      await drawing.load();
      ready = false;
      revision++;
    } catch (cause) {
      loadError = errorMessage(cause);
    }
  }

  onMount(() => {
    void load();
    return project.registerDiagramFlush(drawing.flush);
  });

  beforeNavigate(({ cancel }) => {
    if (drawing.status === "saving" || drawing.status === "error") {
      cancel();
      void drawing.flush();
    }
  });

  function shortcut(event: KeyboardEvent) {
    if (ready && !project.contextEditor && (event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "s") {
      event.preventDefault();
      event.stopPropagation();
      void drawing.flush();
    }
  }

  async function history() {
    await drawing.flush();
    drawing.capture();
    versionsOpen = true;
  }

  async function restore(expected: string, replacement: string) {
    await (await import("./drawing-sdk")).readScene(replacement);
    await drawing.restore(expected, replacement);
    ready = false;
    revision++;
  }

  async function recover() {
    try {
      const current = drawing.capture();
      await projectsApi.saveVersion(projectName, path, current, "manual");
      if (current === drawing.capture()) await load();
    } catch (cause) {
      toast.error(errorMessage(cause));
    }
  }

  async function exportImage(format: "png" | "svg" | "copy") {
    if (!canvas || exporting) return;
    exporting = true;
    try {
      let target: string | null = null;
      if (format !== "copy") {
        target = await save({
          defaultPath: path.split("/").at(-1)?.replace(/\.excalidraw$/i, "." + format),
          filters: [{ name: format.toUpperCase(), extensions: [format] }],
        });
        if (!target) return;
        if (!target.toLowerCase().endsWith("." + format)) target += "." + format;
      }
      await exportApi.drawing(target, await canvas.image(format === "svg" ? "svg" : "png"));
      toast.success(format === "copy" ? "Image copied" : "Image saved");
    } catch (cause) {
      toast.error(errorMessage(cause));
    } finally {
      exporting = false;
    }
  }
</script>

<svelte:window onkeydowncapture={shortcut} onblur={() => { if (drawing.status === "saving") void drawing.flush(); }} />

{#if project.contextEditor}
  <DiagramHeader filePath={project.contextEditor} saveStatus={markdownStatus} onCloseFile={project.closeContextFile} />
  {#key project.contextEditor}
    <div class="workbench flex min-h-0 min-w-0 flex-1">
      <ContextEditor path={project.contextEditor} bind:saveStatus={markdownStatus} />
    </div>
  {/key}
{:else}
  <DiagramHeader filePath={path} saveStatus={ready ? drawing.status : "idle"}
    onReferences={() => project.showReferences({ path })}
    onHistory={ready ? history : undefined} canExport={ready && !exporting} copying={exporting}
    onCopy={() => exportImage("copy")} onExport={() => exportImage("png")} onExportSvg={() => exportImage("svg")} />
{/if}

<div class={project.contextEditor ? "hidden" : "workbench flex min-h-0 flex-1 flex-col gap-2"}>
  {#if loadError || drawing.error}
    <div role="alert" class="bg-destructive/5 flex flex-wrap items-center gap-2 border-b px-3 py-2 text-xs">
      <span class="text-destructive flex-1">{loadError || drawing.error}</span>
      {#if loadError}
        <Button size="xs" variant="outline" onclick={load}>Reload</Button>
      {:else}
        <Button size="xs" variant="outline" onclick={recover}>Save snapshot and reload</Button>
        <Button size="xs" onclick={drawing.flush}>Retry save</Button>
      {/if}
    </div>
  {/if}
  {#if revision}
    {#key revision}
      <div class="workspace-surface flex min-h-0 flex-1 flex-col">
        <DrawingCanvas source={drawing.source} onchange={drawing.change} bind:this={canvas} bind:ready />
      </div>
    {/key}
  {/if}
</div>

<DiagramVersions bind:open={versionsOpen} project={projectName} {path} source={drawing.source} onRestore={restore}>
  {#snippet comparison(current, saved)}
    <div class="grid h-full min-h-0 grid-rows-2 gap-3 md:grid-cols-2 md:grid-rows-1">
      {#each [current, saved] as source, index}
        <section class="flex min-h-0 min-w-0 flex-col overflow-hidden rounded-lg border">
          <h3 class="border-b px-3 py-2 text-xs font-semibold">{index ? "Saved drawing" : "Current drawing"}</h3>
          <DrawingCanvas {source} />
        </section>
      {/each}
    </div>
  {/snippet}
</DiagramVersions>
