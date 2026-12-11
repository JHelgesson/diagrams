<script lang="ts">
  import type { Snippet } from "svelte";
  import * as Dialog from "$lib/components/ui/dialog";

  let { title, description, busy, error, toolbar, children, actions }: {
    title: string;
    description: string;
    busy: boolean;
    error?: string;
    toolbar?: Snippet;
    children: Snippet;
    actions: Snippet;
  } = $props();
</script>

<Dialog.Content class="bg-background text-foreground inset-0 flex max-w-none translate-x-0 translate-y-0 flex-col gap-0 overflow-hidden rounded-none p-0 shadow-none ring-0 sm:max-w-none dark:ring-0 data-open:animate-none data-closed:animate-none"
  escapeKeydownBehavior={busy ? "ignore" : "close"} interactOutsideBehavior={busy ? "ignore" : "close"} showCloseButton={!busy}>
  <Dialog.Header class="shrink-0 flex-row flex-wrap items-center justify-between gap-x-4 gap-y-2 border-b px-3 py-3 pr-14 sm:px-5 sm:pr-14">
    <div class="flex min-w-0 flex-col gap-1.5">
      <Dialog.Title>{title}</Dialog.Title>
      <Dialog.Description>{description}</Dialog.Description>
    </div>
    {@render toolbar?.()}
  </Dialog.Header>

  <div class="min-h-0 flex-1 overflow-y-auto p-3 sm:px-5">
    {@render children()}
  </div>

  <div class="bg-muted/25 shrink-0 border-t px-3 py-3 sm:px-5">
    {#if error}<p class="text-destructive mb-2 text-xs" role="alert">{error}</p>{/if}
    <Dialog.Footer class="flex-row flex-wrap justify-end">
      {@render actions()}
    </Dialog.Footer>
  </div>
</Dialog.Content>
