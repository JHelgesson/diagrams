<script lang="ts">
  import { getProjectFilesContext } from "@/features/projects/project-files-context";

  let { html, paths = [], class: className }: { html: string; paths?: string[]; class?: string } = $props();
  const project = getProjectFilesContext();
  let host = $state<HTMLDivElement>();

  $effect(() => {
    const element = host;
    if (!element) return;
    async function open(event: MouseEvent) {
      if (!(event.target instanceof Element)) return;
      const citation = event.target.closest<HTMLElement>("button[data-chat-reference]");
      if (!citation) return;
      const path = paths[Number(citation.dataset.chatReference) - 1];
      if (!path) return;
      await project.openContextFile(path);
    }
    element.addEventListener("click", open);
    return () => element.removeEventListener("click", open);
  });
</script>

<div class={className} bind:this={host}>
  {@html html}
</div>

<style>
  div :global(button[data-chat-reference]) {
    color: var(--primary);
    cursor: pointer;
    font-weight: 600;
    text-decoration: underline;
    text-underline-offset: 0.15em;
  }
</style>
