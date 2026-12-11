<script lang="ts">
  import NetworkIcon from "@lucide/svelte/icons/network";
  import CheckIcon from "@lucide/svelte/icons/check";
  import ChevronDownIcon from "@lucide/svelte/icons/chevron-down";
  import CircleAlertIcon from "@lucide/svelte/icons/circle-alert";
  import ClipboardIcon from "@lucide/svelte/icons/clipboard";
  import MessageSquareIcon from "@lucide/svelte/icons/message-square";
  import DownloadIcon from "@lucide/svelte/icons/download";
  import Settings2Icon from "@lucide/svelte/icons/settings-2";
  import HistoryIcon from "@lucide/svelte/icons/history";
  import ImageIcon from "@lucide/svelte/icons/image";
  import { Button, buttonVariants } from "$lib/components/ui/button";
  import * as DropdownMenu from "$lib/components/ui/dropdown-menu";
  import * as Sidebar from "$lib/components/ui/sidebar";
  import { Spinner } from "$lib/components/ui/spinner";
  import type { SaveStatus } from "@/api/projects";

  let {
    projectName,
    diagramPath,
    diagramType,
    saveStatus = "idle",
    canExport = false,
    copying = false,
    onExport,
    onCopy,
    onConfigure,
    onHistory,
    chatOpen = false,
    onChat,
  }: {
    projectName: string;
    diagramPath: string;
    diagramType: string;
    saveStatus?: SaveStatus;
    canExport?: boolean;
    copying?: boolean;
    onExport?: () => void;
    onCopy?: () => void;
    onConfigure?: () => void;
    onHistory?: () => void;
    chatOpen?: boolean;
    onChat?: () => void;
  } = $props();
</script>

<header class="@container flex min-h-16 items-center justify-between gap-3 border-b px-4 sm:px-5">
  <div class="flex min-w-0 items-center gap-3">
    <Sidebar.Trigger />
    <div
      class="bg-primary text-primary-foreground hidden size-9 shrink-0 items-center justify-center rounded-2xl shadow-sm sm:flex"
    >
      <NetworkIcon class="size-4" aria-hidden="true" />
    </div>
    <div class="min-w-0">
      <h1 class="truncate text-sm font-semibold tracking-tight">{diagramPath}</h1>
      <div class="text-muted-foreground mt-0.5 flex items-center gap-1.5 text-[0.65rem]">
        <p class="truncate">{projectName} · {diagramType}</p>
        {#if saveStatus !== "idle"}
          <span aria-hidden="true">·</span>
        {/if}
        <span class="flex shrink-0 items-center gap-1" role="status">
          {#if saveStatus === "saving"}
            <Spinner class="size-3" aria-hidden="true" /> Saving…
          {:else if saveStatus === "error"}
            <span class="text-destructive flex items-center gap-1">
              <CircleAlertIcon class="size-3" aria-hidden="true" /> Save failed
            </span>
          {:else if saveStatus === "saved"}
            <CheckIcon class="text-primary size-3" aria-hidden="true" /> Saved
          {/if}
        </span>
      </div>
    </div>
  </div>

  <div class="flex shrink-0 items-center gap-2">
    <div class="flex items-center gap-0.5 border-r pr-2">
      {#if onChat}
        <Button variant={chatOpen ? "secondary" : "ghost"} size="sm" class="rounded-lg px-2" onclick={onChat}
          aria-label="Diagram chat" aria-expanded={chatOpen} title="Diagram chat">
          <MessageSquareIcon class="size-3.5" aria-hidden="true" />
          <span class="hidden @2xl:inline">Chat</span>
        </Button>
      {/if}
      {#if onHistory}
        <Button variant="ghost" size="sm" class="rounded-lg px-2" onclick={onHistory} aria-label="Version history" title="Version history">
          <HistoryIcon class="size-3.5" aria-hidden="true" />
          <span class="hidden @2xl:inline">History</span>
        </Button>
      {/if}
      <Button variant="ghost" size="sm" class="rounded-lg px-2" onclick={onConfigure} aria-label="Diagram appearance" title="Diagram appearance">
        <Settings2Icon class="size-3.5" aria-hidden="true" />
        <span class="hidden @2xl:inline">Appearance</span>
      </Button>
    </div>

    <DropdownMenu.Root>
      <DropdownMenu.Trigger disabled={!canExport} aria-busy={copying}
        class={buttonVariants({
          variant: "outline",
          size: "sm",
          class: "bg-primary/8 hover:bg-primary/15 border-primary/20 dark:bg-primary/10 dark:hover:bg-primary/20 rounded-lg px-2.5",
        })}>
        {#if copying}
          <Spinner class="size-3.5" aria-hidden="true" />
        {:else}
          <ImageIcon class="size-3.5" aria-hidden="true" />
        {/if}
        Image
        <ChevronDownIcon class="size-3.5 opacity-65" aria-hidden="true" />
      </DropdownMenu.Trigger>
      <DropdownMenu.Content align="end" class="min-w-40 rounded-xl p-1">
        <DropdownMenu.Item class="rounded-lg px-2.5 py-1.5 text-xs" disabled={!canExport || copying} onSelect={onCopy}>
          <ClipboardIcon aria-hidden="true" /> Copy image
        </DropdownMenu.Item>
        <DropdownMenu.Item class="rounded-lg px-2.5 py-1.5 text-xs" disabled={!canExport} onSelect={onExport}>
          <DownloadIcon aria-hidden="true" /> Export PNG…
        </DropdownMenu.Item>
      </DropdownMenu.Content>
    </DropdownMenu.Root>
  </div>
</header>
