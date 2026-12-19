<script lang="ts">
  import ArrowLeftIcon from "@lucide/svelte/icons/arrow-left";
  import SearchIcon from "@lucide/svelte/icons/search";
  import GitCompareArrowsIcon from "@lucide/svelte/icons/git-compare-arrows";
  import SparklesIcon from "@lucide/svelte/icons/sparkles";
  import CheckIcon from "@lucide/svelte/icons/check";
  import ChevronDownIcon from "@lucide/svelte/icons/chevron-down";
  import CircleAlertIcon from "@lucide/svelte/icons/circle-alert";
  import ClipboardIcon from "@lucide/svelte/icons/clipboard";
  import MessageSquareIcon from "@lucide/svelte/icons/message-square";
  import DownloadIcon from "@lucide/svelte/icons/download";
  import Settings2Icon from "@lucide/svelte/icons/settings-2";
  import HistoryIcon from "@lucide/svelte/icons/history";
  import ImageIcon from "@lucide/svelte/icons/image";
  import LinkIcon from "@lucide/svelte/icons/link";
  import { Button, buttonVariants } from "$lib/components/ui/button";
  import * as DropdownMenu from "$lib/components/ui/dropdown-menu";
  import * as Sidebar from "$lib/components/ui/sidebar";
  import { Spinner } from "$lib/components/ui/spinner";
  import type { SaveStatus } from "@/api/projects";

  let {
    filePath,
    saveStatus = "idle",
    canExport = false,
    copying = false,
    onExport,
    onExportSvg,
    onCopy,
    onConfigure,
    onHistory,
    onReview,
    onFind,
    onReferences,
    onCloseFile,
    closeLabel = "Close Markdown editor",
    chatOpen = false,
    onChat,
    chatLabel = "Diagram chat",
  }: {
    filePath: string;
    saveStatus?: SaveStatus;
    canExport?: boolean;
    copying?: boolean;
    onExport?: () => void;
    onExportSvg?: () => void;
    onCopy?: () => void;
    onConfigure?: () => void;
    onHistory?: () => void;
    onReview?: () => void;
    onFind?: () => void;
    onReferences?: () => void;
    onCloseFile?: () => void;
    closeLabel?: string;
    chatOpen?: boolean;
    chatLabel?: string;
    onChat?: () => void;
  } = $props();
</script>

<header class="@container surface-header flex h-12 shrink-0 items-center justify-between gap-2 border-b px-2.5 sm:px-3">
  <div class="flex min-w-0 items-center gap-2">
    <Sidebar.Trigger title="Project files" aria-label="Project files" class="rounded-md" />
    <h1 class="min-w-0 truncate text-sm font-semibold tracking-tight" title={filePath}>{filePath.split("/").at(-1)}</h1>
    <span class="text-muted-foreground flex shrink-0 items-center gap-1 text-[0.7rem]" role="status">
      {#if saveStatus === "saving"}
        <Spinner class="size-3" aria-hidden="true" /> Saving…
      {:else if saveStatus === "error"}
        <span class="text-destructive flex items-center gap-1">
          <CircleAlertIcon class="size-3" aria-hidden="true" /> Save failed
        </span>
      {:else if saveStatus === "saved"}
        <CheckIcon class="text-primary size-3" aria-hidden="true" /> <span class="hidden @lg:inline">Saved</span><span class="sr-only @lg:hidden">Saved</span>
      {/if}
    </span>
  </div>

  <div class="flex shrink-0 items-center gap-1">
    <div class={["flex items-center gap-0.5", onExport && "border-r pr-1"]}>
      {#if onReferences}
        <Button variant="ghost" size="sm" class="rounded-md px-2" onclick={onReferences} aria-label="Used in" title="Used in">
          <LinkIcon class="size-3.5" aria-hidden="true" />
          <span class="hidden @3xl:inline">Used in</span>
        </Button>
      {/if}
      {#if onFind}
        <Button variant="ghost" size="sm" class="rounded-md px-2" onclick={onFind}
          aria-label="Find in workspace" aria-keyshortcuts="Meta+K Control+K" title="Find in workspace (⌘/Ctrl+K)">
          <SearchIcon class="size-3.5" aria-hidden="true" />
          <span class="hidden @3xl:inline">Find</span>
        </Button>
      {/if}
      {#if onChat}
        <Button variant={chatOpen ? "secondary" : "ghost"} size="sm" class={["px-2", chatOpen && "border-primary/15"]} onclick={onChat}
          aria-label={chatLabel} aria-expanded={chatOpen} title={chatLabel}>
          <MessageSquareIcon class="size-3.5" aria-hidden="true" />
          <span class="hidden @2xl:inline">Chat</span>
        </Button>
      {/if}
      {#if onHistory}
        <DropdownMenu.Root>
          <DropdownMenu.Trigger aria-label="Changes" title="Changes"
            class={buttonVariants({ variant: "ghost", size: "sm", class: "rounded-md px-2" })}>
            <GitCompareArrowsIcon class="size-3.5" aria-hidden="true" />
            <span class="hidden @3xl:inline">Changes</span>
            <ChevronDownIcon class="hidden size-3.5 opacity-65 @3xl:block" aria-hidden="true" />
          </DropdownMenu.Trigger>
          <DropdownMenu.Content align="end" class="workspace-menu">
            <DropdownMenu.Item onSelect={onHistory}><HistoryIcon aria-hidden="true" />Version history</DropdownMenu.Item>
            {#if onReview}
              <DropdownMenu.Item onSelect={onReview}><SparklesIcon aria-hidden="true" />Latest AI proposal</DropdownMenu.Item>
            {/if}
          </DropdownMenu.Content>
        </DropdownMenu.Root>
      {/if}
      {#if onConfigure}
        <Button variant="ghost" size="sm" class="rounded-md px-2" onclick={onConfigure} aria-label="Diagram appearance" title="Diagram appearance">
          <Settings2Icon class="size-3.5" aria-hidden="true" />
          <span class="hidden @3xl:inline">Appearance</span>
        </Button>
      {/if}
      {#if onCloseFile}
        <Button variant="ghost" size="sm" class="rounded-md px-2" onclick={onCloseFile} aria-label={closeLabel} title={closeLabel}>
          <ArrowLeftIcon class="size-3.5" aria-hidden="true" />
          <span class="hidden @3xl:inline">{closeLabel}</span>
        </Button>
      {/if}
    </div>

    {#if onExport}
      <DropdownMenu.Root>
        <DropdownMenu.Trigger disabled={!canExport} aria-busy={copying} aria-label="Image" title="Image"
          class={buttonVariants({
            variant: "outline",
            size: "sm",
            class: "bg-primary/8 hover:bg-primary/15 border-primary/20 dark:bg-primary/10 dark:hover:bg-primary/20 rounded-md px-2",
          })}>
          {#if copying}
            <Spinner class="size-3.5" aria-hidden="true" />
          {:else}
            <ImageIcon class="size-3.5" aria-hidden="true" />
          {/if}
          <span class="hidden @lg:inline">Image</span>
          <ChevronDownIcon class="hidden size-3.5 opacity-65 @lg:block" aria-hidden="true" />
        </DropdownMenu.Trigger>
        <DropdownMenu.Content align="end" class="workspace-menu">
          <DropdownMenu.Item class="rounded-lg px-2.5 py-1.5 text-xs" disabled={!canExport || copying} onSelect={onCopy}>
            <ClipboardIcon aria-hidden="true" /> Copy image
          </DropdownMenu.Item>
          <DropdownMenu.Item class="rounded-lg px-2.5 py-1.5 text-xs" disabled={!canExport} onSelect={onExport}>
            <DownloadIcon aria-hidden="true" /> Export PNG…
          </DropdownMenu.Item>
          {#if onExportSvg}
            <DropdownMenu.Item class="rounded-lg px-2.5 py-1.5 text-xs" disabled={!canExport} onSelect={onExportSvg}>
              <DownloadIcon aria-hidden="true" /> Export SVG…
            </DropdownMenu.Item>
          {/if}
        </DropdownMenu.Content>
      </DropdownMenu.Root>
    {/if}
  </div>
</header>
