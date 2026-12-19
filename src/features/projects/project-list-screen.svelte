<script lang="ts">
  import { goto } from "$app/navigation";
  import { resolve } from "$app/paths";
  import { onMount } from "svelte";
  import { errorMessage, projectsApi, type Project } from "@/api/projects";
  import { shellApi } from "@/api/shell";
  import ProjectChooser from "./components/project-chooser.svelte";
  import ProjectDialog from "./components/project-dialog.svelte";
  import { readRecentProject } from "./recent-project";

  let projects = $state<Project[]>([]);
  let error = $state("");
  let loading = $state(true);
  let creating = $state(false);
  let createOpen = $state(false);
  let createError = $state("");
  let currentProject = $state<string | null>(null);

  onMount(loadProjects);

  async function loadProjects() {
    loading = true;
    error = "";

    try {
      const [available, selected] = await Promise.all([
        projectsApi.listProjects(),
        shellApi.getCurrentProject().catch(() => null),
      ]);
      projects = available;
      currentProject = selected ?? readRecentProject();
    } catch (cause) {
      error = errorMessage(cause);
    } finally {
      loading = false;
    }
  }

  async function createProject(name: string) {
    creating = true;
    createError = "";

    try {
      const project = await projectsApi.createProject(name);
      createOpen = false;
      await goto(resolve("/projects/[project]", { project: project.name }));
    } catch (cause) {
      createError = errorMessage(cause);
    } finally {
      creating = false;
    }
  }

  function openCreate() {
    createError = "";
    createOpen = true;
  }
</script>

<ProjectChooser
  {projects}
  {currentProject}
  {loading}
  {error}
  onnew={openCreate}
  onrefresh={loadProjects}
/>
<ProjectDialog bind:open={createOpen} busy={creating} error={createError} onsubmit={createProject} />
