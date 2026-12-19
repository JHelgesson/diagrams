<script lang="ts">
  import { onNavigate } from "$app/navigation";
  import ArrowRightIcon from "@lucide/svelte/icons/arrow-right";
  import BoxesIcon from "@lucide/svelte/icons/boxes";
  import FileCodeIcon from "@lucide/svelte/icons/file-code-2";
  import FileTextIcon from "@lucide/svelte/icons/file-text";
  import FolderPlusIcon from "@lucide/svelte/icons/folder-plus";
  import LayersIcon from "@lucide/svelte/icons/layers";
  import NetworkIcon from "@lucide/svelte/icons/network";
  import PencilIcon from "@lucide/svelte/icons/pencil";
  import { onMount } from "svelte";
  import { hasModelConfig, isLikeC4 } from "@/features/likec4/files";
  import { getDiagramDefinition } from "@/features/diagrams/diagram-types";
  import { isMarkdownFile, parentFolder } from "@/features/context/context-scope";
  import { Button } from "$lib/components/ui/button";
  import { Spinner } from "$lib/components/ui/spinner";
  import * as Sheet from "$lib/components/ui/sheet";
  import { settingsApi } from "@/api/settings";
  import ContextEditor from "@/features/context/context-editor.svelte";
  import DiagramHeader from "@/features/diagrams/components/diagram-header.svelte";
  import { errorMessage, projectsApi, type SaveStatus, type TreeNode } from "@/api/projects";
  import DiagramConfigForm from "@/features/diagrams/components/diagram-config-form.svelte";
  import { ConfigAutosave } from "@/features/diagrams/config-autosave.svelte";
  import {
    resolveDiagramConfig,
    type DiagramConfigOverrides,
  } from "@/features/diagrams/diagram-config";
  import ProjectHeader from "./components/project-header.svelte";
  import { getProjectFilesContext } from "./project-files-context";

  let { projectName }: { projectName: string } = $props();
  const project = getProjectFilesContext();
  const fileLimit = 6;
  let files = $derived(overviewFiles(project.tree));
  let creationActions = $derived(hasModelConfig(project.tree) ? [
    { label: "LikeC4 source", icon: FileCodeIcon, color: "text-primary", run: () => project.openCreateDialog("", "source") },
    { label: "LikeC4 view", icon: LayersIcon, color: "text-primary", run: () => { project.viewFolder = ""; } },
  ] : [
    { label: "Mermaid diagram", icon: NetworkIcon, color: "text-emerald-700 dark:text-emerald-400", run: () => project.openCreateDialog("", "file") },
    { label: "Markdown context", icon: FileTextIcon, color: "text-blue-600 dark:text-blue-400", run: () => { project.contextCreateFolder = ""; } },
    { label: "Excalidraw drawing", icon: PencilIcon, color: "text-violet-600 dark:text-violet-400", run: () => project.openCreateDialog("", "drawing") },
    { label: "LikeC4 model", icon: BoxesIcon, color: "text-primary", run: () => project.openCreateDialog("", "model") },
  ]);
  let markdownStatus = $state<SaveStatus>("idle");
  let configOpen = $state(false);
  let configLoading = $state(true);
  let configLoaded = $state(false);
  let configLoadError = $state("");
  let globalDefaults = $state<DiagramConfigOverrides>({});
  let projectDefaults = $state<DiagramConfigOverrides>({});
  let resolvedConfig = $derived(
    resolveDiagramConfig(globalDefaults, projectDefaults),
  );
  const configAutosave = new ConfigAutosave<DiagramConfigOverrides>((value) =>
    projectsApi.saveDiagramDefaults(projectName, value),
  );

  function overviewFiles(tree: TreeNode[]) {
    const result: TreeNode[] = [];
    function collect(nodes: TreeNode[]) {
      for (const node of nodes) {
        if (result.length > fileLimit) return;
        if (node.kind === "file") result.push(node);
      }
      for (const node of nodes) {
        if (result.length > fileLimit) return;
        if (node.kind === "folder") collect(node.children);
      }
    }
    collect(tree);
    return result;
  }

  function fileIcon(name: string) {
    if (isMarkdownFile(name)) return FileTextIcon;
    if (isLikeC4(name)) return BoxesIcon;
    return getDiagramDefinition(name)?.type === "excalidraw" ? PencilIcon : NetworkIcon;
  }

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
      projectDefaults = manifest.defaults;
      configAutosave.markSaved(projectDefaults);
      configLoaded = true;
    } catch (cause) {
      configLoadError = errorMessage(cause);
    } finally {
      configLoading = false;
    }
  }

  onMount(loadConfiguration);

  onNavigate(async () => {
    await configAutosave.flush();
  });

  $effect(() => {
    if (configLoaded) configAutosave.schedule(projectDefaults);
  });
</script>

{#if project.contextEditor}
  <DiagramHeader filePath={project.contextEditor} saveStatus={markdownStatus} onCloseFile={project.closeContextFile} />
  {#key project.contextEditor}
    <div class="workbench flex min-h-0 min-w-0 flex-1">
      <ContextEditor path={project.contextEditor} bind:saveStatus={markdownStatus} />
    </div>
  {/key}
{:else}
  <ProjectHeader
    {projectName}
    onswitchproject={project.switchProject}
    onsettings={() => (configOpen = true)}
  />

  <Sheet.Root bind:open={configOpen}>
    <Sheet.Content class="gap-0 overflow-y-auto sm:max-w-xl">
      <Sheet.Header class="border-b p-5 pr-14">
        <Sheet.Title>Project diagram defaults</Sheet.Title>
        <Sheet.Description>
          Apply to diagrams in {projectName}. Changes save automatically.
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
            bind:value={projectDefaults}
            resolved={resolvedConfig}
            saveStatus={configAutosave.status}
            saveError={configAutosave.error}
            onretry={configAutosave.retry}
            showPreview
            scope="project"
          />
        {/if}
      </div>
    </Sheet.Content>
  </Sheet.Root>
  <div class="@container bg-sidebar min-h-0 flex-1 overflow-y-auto">
    <div class="mx-auto max-w-4xl px-4 py-6 sm:px-7 sm:py-8">
      {#if project.error && !files.length}
        <div class="bg-card flex flex-wrap items-center justify-between gap-3 rounded-lg border p-4">
          <p class="text-destructive text-sm" role="alert">{project.error}</p>
          <Button variant="outline" size="sm" class="rounded-md" onclick={project.refreshTree}>Try again</Button>
        </div>
      {:else if project.loading && !files.length}
        <p class="text-muted-foreground flex items-center gap-2 text-sm" role="status"><Spinner /> Loading project files…</p>
      {:else}
        <div class={["grid items-start gap-5", files.length && "@3xl:grid-cols-[minmax(0,1.55fr)_minmax(0,1fr)]"]}>
          {#if files.length}
            <section aria-labelledby="open-project-file" class="min-w-0">
              <h2 id="open-project-file" class="mb-2.5 text-base font-semibold tracking-tight">Open a file</h2>
              <ul class="bg-card divide-border overflow-hidden rounded-lg border divide-y">
                {#each files.slice(0, fileLimit) as file (file.path)}
                  {@const Icon = fileIcon(file.name)}
                  {@const folder = parentFolder(file.path)}
                  <li>
                    <button type="button" class="group hover:bg-muted/50 focus-visible:ring-ring flex min-h-10 w-full min-w-0 items-center gap-2.5 px-3 py-1.5 text-left text-sm outline-none focus-visible:ring-2 focus-visible:ring-inset"
                      title={file.path} onclick={() => project.openFile(file)}>
                      <Icon class="text-muted-foreground size-4 shrink-0" aria-hidden="true" />
                      <span class="min-w-0 flex-1">
                        <span class="block truncate font-medium">{file.name}</span>
                        {#if folder}<span class="text-muted-foreground block truncate text-xs">{folder}</span>{/if}
                      </span>
                      <ArrowRightIcon class="text-muted-foreground group-hover:text-foreground size-3.5 shrink-0" aria-hidden="true" />
                    </button>
                  </li>
                {/each}
              </ul>
              {#if files.length > fileLimit}
                <p class="text-muted-foreground mt-2 text-xs">More files are available in the Files sidebar.</p>
              {/if}
            </section>
          {/if}
          <section aria-labelledby="create-project-file">
            <h2 id="create-project-file" class="mb-2.5 text-base font-semibold tracking-tight">{files.length ? "Create" : "Get started"}</h2>
            <div class={["bg-card grid gap-1 rounded-lg border p-1.5", !files.length && "@sm:grid-cols-2"]}>
              {#each creationActions as action (action.label)}
                <Button variant="ghost" class="h-9 justify-start gap-2.5 rounded-md px-2.5" onclick={action.run}>
                  <action.icon class={action.color} aria-hidden="true" />{action.label}
                </Button>
              {/each}
              <Button variant="ghost" class="h-9 justify-start gap-2.5 rounded-md px-2.5"
                onclick={() => project.openCreateDialog("", "folder")}>
                <FolderPlusIcon class="text-muted-foreground" aria-hidden="true" /> New folder
              </Button>
            </div>
          </section>
        </div>
        {#if project.error}
          <p class="text-destructive mt-4 text-sm" role="alert">{project.error}</p>
        {/if}
      {/if}
    </div>
  </div>
{/if}
