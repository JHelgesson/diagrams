<script lang="ts">
  import { productName } from "$lib/product";
  import ProjectFilesScreen from "@/features/projects/project-files-screen.svelte";

  let { params }: import("./$types").PageProps = $props();
  let projectName = $derived(params.project);
</script>

<svelte:head>
  <title>{projectName} | {productName}</title>
  <meta
    name="description"
    content={`Manage diagram files in ${projectName}.`}
  />
</svelte:head>

{#key projectName}
  <ProjectFilesScreen {projectName} />
{/key}
