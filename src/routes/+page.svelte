<script lang="ts">
  import { productName } from "$lib/product";
  import ProjectListScreen from "@/features/projects/project-list-screen.svelte";
</script>

<svelte:head>
  <title>Projects | {productName}</title>
  <meta
    name="description"
    content="Choose or create a diagram project."
  />
</svelte:head>

<ProjectListScreen />
