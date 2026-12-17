<script lang="ts">
  import { beforeNavigate } from "$app/navigation";
  import type { Snippet } from "svelte";
  import { onMount } from "svelte";
  import * as Sidebar from "$lib/components/ui/sidebar";
  import ContextDialogs from "@/features/context/context-dialogs.svelte";
  import EntryDialog from "./components/entry-dialog.svelte";
  import MoveEntryToTrashDialog from "./components/move-entry-to-trash-dialog.svelte";
  import ProjectDialog from "./components/project-dialog.svelte";
  import NewViewDialog from "@/features/likec4/new-view-dialog.svelte";
  import ProjectSidebar from "./components/project-sidebar.svelte";
  import SidebarResizer from "./components/sidebar-resizer.svelte";
  import { ProjectFilesController } from "./project-files-controller.svelte";
  import { setProjectFilesContext } from "./project-files-context";
  import { shellApi } from "@/api/shell";
  import { registerQuickAddNavigation } from "./quick-add-navigation";

  let {
    projectName,
    activePath,
    children,
  }: {
    projectName: string;
    activePath: string | null;
    children: Snippet;
  } = $props();

  // The route layout keys this shell by project name.
  // svelte-ignore state_referenced_locally
  const project = new ProjectFilesController(projectName);
  setProjectFilesContext(project);
  let sidebarWidth = $state(256);

  onMount(() => {
    void project.initialize();
    void shellApi.setCurrentProject(projectName);
    return registerQuickAddNavigation(project.prepareQuickAddNavigation);
  });

  beforeNavigate(({ willUnload, cancel }) => {
    if (!project.contextHasChanges()) return;
    cancel();
    if (!willUnload) void project.flushContext();
  });

  $effect(() => {
    project.setActivePath(activePath);
  });
</script>

<Sidebar.Provider class="h-svh max-h-svh overflow-hidden" style="--sidebar-width: {sidebarWidth}px;">
  <ProjectSidebar
    {projectName}
    tree={project.tree}
    activePath={project.contextEditor ?? project.activePath}
    loading={project.loading}
    projects={project.projects}
    loadingProjects={project.loadingProjects}
    onselect={project.openFile}
    oncontext={(folder) => (project.contextFolder = folder)}
    onnewcontext={(folder) => (project.contextCreateFolder = folder)}
    oncreate={project.openCreateDialog}
    onrename={project.openRenameDialog}
    onmovetotrash={project.openMoveToTrashDialog}
    onrefresh={project.refreshTree}
    onrefreshprojects={project.refreshProjects}
    onopenproject={project.openProject}
    onnewproject={project.openProjectDialog}
    onsettings={project.openSettings}
  />
  <SidebarResizer bind:width={sidebarWidth} />
  <Sidebar.Inset class="h-full min-h-0 min-w-0 max-h-svh overflow-hidden">
    {@render children()}
  </Sidebar.Inset>
</Sidebar.Provider>

<EntryDialog
  bind:open={project.dialog.open}
  mode={project.dialog.mode}
  kind={project.dialog.kind}
  creation={project.dialog.creation}
  folder={project.dialog.parentPath || projectName}
  initialName={project.dialog.mode === "rename"
    ? (project.dialog.target?.name ?? "")
    : ""}
  busy={project.dialog.busy}
  error={project.dialog.error}
  status={project.dialog.status}
  aiEnabled={project.aiEnabled}
  onsubmit={project.submitEntry}
/>

<MoveEntryToTrashDialog
  bind:open={project.moveToTrashDialogOpen}
  target={project.moveToTrashTarget}
  busy={project.movingToTrash}
  onconfirm={project.confirmMoveEntryToTrash}
/>

<ProjectDialog
  bind:open={project.projectDialogOpen}
  busy={project.creatingProject}
  error={project.projectDialogError}
  onsubmit={project.createProject}
/>

{#if project.viewFolder !== undefined}
  <NewViewDialog folder={project.viewFolder} />
{/if}
<ContextDialogs />
