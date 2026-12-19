<script lang="ts">
  import { productName } from "$lib/product";
  import LikeC4Screen from "@/features/likec4/likec4-screen.svelte";
  import { isLikeC4 } from "@/features/likec4/files";
  import DrawingScreen from "@/features/drawings/drawing-screen.svelte";
  import { getDiagramDefinition } from "@/features/diagrams/diagram-types";
  import DiagramScreen from "@/features/diagrams/diagram-screen.svelte";

  let { params }: import("./$types").PageProps = $props();
  let projectName = $derived(params.project);
  let diagramPath = $derived(params.diagram);
</script>

<svelte:head>
  <title>{diagramPath} | {productName}</title>
  <meta
    name="description"
    content={`Edit ${diagramPath} in ${projectName}.`}
  />
</svelte:head>

{#key `${projectName}:${diagramPath}`}
  {#if isLikeC4(diagramPath)}
    <LikeC4Screen {projectName} path={diagramPath} />
  {:else if getDiagramDefinition(diagramPath)?.type === "excalidraw"}
    <DrawingScreen {projectName} path={diagramPath} />
  {:else}
    <DiagramScreen {projectName} {diagramPath} />
  {/if}
{/key}
