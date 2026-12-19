<script lang="ts">
  import LayoutGridIcon from "@lucide/svelte/icons/layout-grid";
  import Settings2Icon from "@lucide/svelte/icons/settings-2";
  import { Button } from "$lib/components/ui/button";
  import * as Sidebar from "$lib/components/ui/sidebar";

  let {
    projectName = "",
    onswitchproject,
    onsettings,
  }: {
    projectName?: string;
    onswitchproject: () => void;
    onsettings: () => void;
  } = $props();
</script>

<header class="surface-header flex h-12 shrink-0 items-center justify-between gap-3 border-b px-2.5 sm:px-3">
  <div class="flex min-w-0 items-center gap-2">
    <Sidebar.Trigger />
    <h1 class="truncate text-sm font-semibold tracking-tight" title={projectName}>{projectName}</h1>
  </div>

  <div class="flex shrink-0 items-center gap-1">
    <Button variant="ghost" size="sm" class="rounded-md" onclick={onsettings} aria-label="Project diagram defaults" title="Project diagram defaults">
      <Settings2Icon aria-hidden="true" />
      <span class="hidden sm:inline">Diagram defaults</span>
    </Button>
    <Button variant="ghost" size="sm" class="rounded-md" onclick={onswitchproject} aria-label="All projects" title="All projects">
      <LayoutGridIcon aria-hidden="true" />
      <span class="hidden sm:inline">All projects</span>
    </Button>
  </div>
</header>
