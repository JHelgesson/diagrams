<script lang="ts">
  import { onNavigate } from "$app/navigation";
  import { onMount, tick } from "svelte";
  import { MediaQuery } from "svelte/reactivity";
  import { Button } from "$lib/components/ui/button";
  import { Pane, PaneGroup } from "$lib/components/ui/resizable";
  import * as Sheet from "$lib/components/ui/sheet";
  import { toast } from "svelte-sonner";
  import ContextEditor from "@/features/context/context-editor.svelte";
  import DiagramEditor from "./components/diagram-editor.svelte";
  import DiagramChat from "./components/diagram-chat.svelte";
  import WorkspaceFind from "./components/workspace-find.svelte";
  import type { FlowchartSource } from "./flowchart-source";
  import DiagramHeader from "./components/diagram-header.svelte";
  import DiagramVersions from "./components/diagram-versions.svelte";
  import PngExportDialog from "./components/png-export-dialog.svelte";
  import { DiagramDocument } from "./diagram-document.svelte";
  import { getDiagramDefinition } from "./diagram-types";
  import { getProjectFilesContext } from "@/features/projects/project-files-context";
  import { errorMessage, exportApi, projectsApi, type SaveStatus, type VersionReason } from "@/api/projects";
  import { aiGenerationEnabled, settingsApi } from "@/api/settings";
  import DiagramConfigForm from "./components/diagram-config-form.svelte";
  import { ConfigAutosave } from "./config-autosave.svelte";
  import {
    resolveDiagramConfig,
    toPngOptions,
    type DiagramConfigOverrides,
  } from "./diagram-config";

  let {
    projectName,
    diagramPath,
  }: {
    projectName: string;
    diagramPath: string;
  } = $props();

  let error = $state("");
  let definition = $derived(getDiagramDefinition(diagramPath));
  let exportOpen = $state(false);
  let copying = $state(false);
  let configOpen = $state(false);
  let versionsOpen = $state(false);
  let chatEnabled = $state(false);
  let chatOpen = $state(false);
  let findOpen = $state(false);
  let flowchartIndex = $state.raw<{ source: string; index: FlowchartSource }>();
  let chat = $state<ReturnType<typeof DiagramChat>>();
  const stackedChat = new MediaQuery("width < 64rem");
  let diagramEditor = $state<ReturnType<typeof DiagramEditor>>();
  let configLoading = $state(true);
  let configLoaded = $state(false);
  let configLoadError = $state("");
  let globalDefaults = $state<DiagramConfigOverrides>({});
  let projectDefaults = $state<DiagramConfigOverrides>({});
  let diagramOverrides = $state<DiagramConfigOverrides>({});
  let resolvedConfig = $derived(
    resolveDiagramConfig(globalDefaults, projectDefaults, diagramOverrides),
  );
  let pngOptions = $derived(toPngOptions(resolvedConfig));
  const project = getProjectFilesContext();
  let markdownPath = $derived(project.contextEditor);
  let markdownEditor = $state<ReturnType<typeof ContextEditor>>();
  let markdownSource = $state("");
  let markdownStatus = $state<SaveStatus>("idle");
  // The route keys this component by project and path, so the document is
  // recreated whenever a different diagram is opened.
  // svelte-ignore state_referenced_locally
  const document = new DiagramDocument(
    projectName,
    (message) => (error = message),
  );
  let canExport = $derived(!document.isRendering && !document.renderError && Boolean(document.renderedSvg));
  let canChat = $derived(chatEnabled && document.loadedPath === diagramPath);
  let openHistory = $derived(document.loadedPath === diagramPath ? () => (versionsOpen = true) : undefined);
  const configAutosave = new ConfigAutosave<DiagramConfigOverrides>((value) =>
    projectsApi.saveDiagramOverrides(projectName, diagramPath, value),
  );

  async function loadConfiguration() {
    configLoading = true;
    configLoaded = false;
    configLoadError = "";
    try {
      const [settings, manifest] = await Promise.all([
        settingsApi.get(),
        projectsApi.getDiagramConfig(projectName),
      ]);
      globalDefaults = settings.diagramDefaults;
      chatEnabled = aiGenerationEnabled(settings);
      projectDefaults = manifest.defaults;
      diagramOverrides = manifest.diagrams[diagramPath] ?? {};
      configAutosave.markSaved(diagramOverrides);
      configLoaded = true;
    } catch (cause) {
      configLoadError = errorMessage(cause);
      error = configLoadError;
    } finally {
      configLoading = false;
    }
  }

  async function flushDiagram() {
    const [documentSaved, configSaved] = await Promise.all([
      document.flushSave(),
      configAutosave.flush(),
    ]);
    return documentSaved && configSaved;
  }

  async function replaceWithCheckpoint(expected: string, replacement: string, reason: VersionReason) {
    if (document.source !== expected) throw new Error("The diagram has changed. Open the comparison again.");
    await projectsApi.saveVersion(projectName, diagramPath, expected, reason);
    if (document.source !== expected) throw new Error("The diagram has changed. Open the comparison again.");
    if (!diagramEditor?.replaceSource(replacement)) throw new Error("The diagram editor is unavailable.");
    if (!(await document.flushSave())) throw new Error("The new source is in the editor. Retry saving it from the workspace.");
  }

  onMount(() => {
    const unregisterFlush = project.registerDiagramFlush(flushDiagram);

    if (!definition) {
      error = `The diagram type for "${diagramPath}" is not supported.`;
      return unregisterFlush;
    }

    void document.load(diagramPath, () => true);
    void loadConfiguration();
    return unregisterFlush;
  });

  onNavigate(async () => {
    await flushDiagram();
  });

  $effect(() => {
    return document.scheduleSave();
  });

  $effect(() => {
    if (configLoaded) configAutosave.schedule(diagramOverrides);
  });

  async function askAboutNode(id: string, label?: string) {
    chatOpen = true;
    await tick();
    await chat?.askAboutNode(id, label);
  }

  async function reviewProposal() {
    if (await chat?.reviewLatestProposal()) return;
    toast.info("No applicable AI proposal. Ask Chat to propose a change.");
    chatOpen = true;
  }

  function handleFindShortcut(event: KeyboardEvent) {
    if (!(event.metaKey || event.ctrlKey) || event.altKey || event.shiftKey || event.key.toLowerCase() !== "k") return;
    if (!findOpen && window.document.querySelector('[data-slot="dialog-content"][data-state="open"]')) return;
    event.preventDefault();
    findOpen = true;
  }

  async function copyImage() {
    if (!canExport || copying) return;

    copying = true;
    try {
      const result = await exportApi.copyPng(document.renderedSvg, pngOptions);
      toast.success(`Copied PNG (${result.width} x ${result.height})`);
    } catch (cause) {
      toast.error(errorMessage(cause));
    } finally {
      copying = false;
    }
  }
</script>

<svelte:window onkeydown={handleFindShortcut} />

<DiagramHeader
  filePath={markdownPath ?? diagramPath}
  saveStatus={markdownPath ? markdownStatus : document.saveStatus}
  onCloseFile={markdownPath ? project.closeContextFile : undefined}
  closeLabel="Back to diagram"
  {canExport}
  {copying}
  onExport={markdownPath ? undefined : () => (exportOpen = true)}
  onCopy={copyImage}
  onConfigure={markdownPath ? undefined : () => (configOpen = true)}
  onHistory={markdownPath ? undefined : openHistory}
  onReview={!markdownPath && canChat ? reviewProposal : undefined}
  onFind={() => (findOpen = true)}
  onReferences={markdownPath ? undefined : () => project.showReferences({ path: diagramPath })}
  {chatOpen}
  onChat={canChat ? () => (chatOpen = !chatOpen) : undefined}
/>

<WorkspaceFind bind:open={findOpen} tree={project.tree} source={markdownPath ? markdownSource : document.source}
  index={!markdownPath && flowchartIndex?.source === document.source ? flowchartIndex.index : undefined}
  actions={markdownPath ? [{ label: "Back to diagram", run: project.closeContextFile }] : [
    { label: "Diagram appearance", run: () => (configOpen = true) },
    ...(openHistory ? [{ label: "Version history", run: openHistory }] : []),
    ...(canChat ? [
      { label: "Open diagram chat", run: () => (chatOpen = true) },
      { label: "Review latest AI proposal", run: reviewProposal },
    ] : []),
  ]}
  onFile={project.openFile}
  onNode={(id) => diagramEditor?.revealNode(id)}
  onCode={(range, source) => {
    if (markdownPath) markdownEditor?.revealCode(range, source);
    else void diagramEditor?.revealCode(range, source);
  }} />

<DiagramVersions bind:open={versionsOpen} project={projectName} path={diagramPath} source={document.source}
  config={resolvedConfig} onRestore={(expected, replacement) => replaceWithCheckpoint(expected, replacement, "beforeRestore")} />

<PngExportDialog
  bind:open={exportOpen}
  svg={document.renderedSvg}
  {diagramPath}
  defaultBackground={resolvedConfig.common.background}
/>

<Sheet.Root bind:open={configOpen}>
  <Sheet.Content class="overflow-y-auto sm:max-w-xl">
    <Sheet.Header class="border-b p-5 pr-14">
      <Sheet.Title>Diagram configuration</Sheet.Title>
      <Sheet.Description>
        Overrides for {diagramPath}. Changes are previewed and saved automatically.
      </Sheet.Description>
    </Sheet.Header>
    <div class="p-5">
      {#if configLoading}
        <p class="text-muted-foreground text-sm">Loading configuration...</p>
      {:else if !configLoaded}
        <div class="border-destructive/30 bg-destructive/5 grid gap-3 rounded-2xl border p-4">
          <p class="text-destructive text-xs">{configLoadError}</p>
          <Button variant="outline" size="sm" onclick={loadConfiguration}>Retry</Button>
        </div>
      {:else}
        <DiagramConfigForm
          bind:value={diagramOverrides}
          resolved={resolvedConfig}
          saveStatus={configAutosave.status}
          saveError={configAutosave.error}
          onretry={configAutosave.retry}
        />
      {/if}
    </div>
  </Sheet.Content>
</Sheet.Root>

<div class="bg-muted/30 flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden">
  {#if error && !markdownPath}
    <div
      class="border-destructive/30 bg-destructive/5 text-destructive m-2 flex items-center justify-between gap-3 rounded-md border px-3 py-2 text-xs"
      role="alert"
    >
      <span>{error}</span>
      {#if document.saveStatus === "error"}
        <Button variant="destructive" size="xs" onclick={document.flushSave}>
          Retry save
        </Button>
      {/if}
    </div>
  {/if}

  {#if markdownPath || (definition && document.loadedPath === diagramPath)}
    <PaneGroup
      direction={stackedChat.current ? "vertical" : "horizontal"}
      keyboardResizeBy={4}
      class="min-h-0 min-w-0 flex-1"
    >
      <Pane order={1} minSize={30} class="flex min-h-0 min-w-0">
        {#if definition && document.loadedPath === diagramPath}
          <div class={markdownPath ? "hidden" : "flex min-h-0 min-w-0 flex-1"}>
            <DiagramEditor bind:this={diagramEditor} bind:flowchartIndex type={definition.type} {document}
              config={resolvedConfig} onAskNode={canChat ? askAboutNode : undefined}
              onCopyImage={canExport && !copying ? copyImage : undefined}
              onExportImage={canExport ? () => exportOpen = true : undefined} />
          </div>
        {/if}
        {#if markdownPath}
          {#key markdownPath}
            <ContextEditor path={markdownPath} bind:this={markdownEditor} bind:source={markdownSource} bind:saveStatus={markdownStatus} />
          {/key}
        {/if}
      </Pane>
      <DiagramChat bind:this={chat} open={chatOpen} stacked={stackedChat.current} {projectName} {diagramPath}
        source={document.source} config={resolvedConfig} onClose={() => (chatOpen = false)}
        onApply={(expected, replacement) => replaceWithCheckpoint(expected, replacement, "beforeAi")} />
    </PaneGroup>
  {:else if document.loading}
    <section class="grid flex-1 place-items-center">
      <p class="text-muted-foreground text-sm">Loading diagram...</p>
    </section>
  {:else}
    <section class="grid flex-1 place-items-center">
      <p class="text-muted-foreground text-sm">
        This diagram cannot be opened.
      </p>
    </section>
  {/if}
</div>
