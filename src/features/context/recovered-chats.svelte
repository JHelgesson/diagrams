<script lang="ts">
  import Archive from "@lucide/svelte/icons/archive";
  import { Button } from "$lib/components/ui/button";
  import * as Dialog from "$lib/components/ui/dialog";
  import type { DiagramChatExchange } from "@/api/settings";
  import { renderMarkdownPreview } from "@/features/diagrams/chat-markdown";
  import ChatAnswer from "./chat-answer.svelte";

  let { threads }: { threads: DiagramChatExchange[][] } = $props();
  let open = $state(false);
  let selected = $state(0);
  let thread = $derived(threads[selected] ?? threads[0] ?? []);
</script>

{#if threads.length}
  <Dialog.Root bind:open>
    <div class="shrink-0 border-b px-3 py-1.5">
      <Button variant="ghost" size="sm" onclick={() => open = true}>
        <Archive class="size-3.5" />
        Recovered chats ({threads.length})
      </Button>
    </div>
    <Dialog.Content class="flex max-h-[85dvh] flex-col overflow-hidden sm:max-w-2xl">
      <Dialog.Header>
        <Dialog.Title>Recovered chats</Dialog.Title>
        <Dialog.Description>Read-only conversations restored from local history.</Dialog.Description>
      </Dialog.Header>
      {#if threads.length > 1}
        <label class="flex items-center gap-2 text-sm">
          Conversation
          <select class="bg-background rounded-md border px-2 py-1" bind:value={selected}>
            {#each threads as archive, index (index)}
              <option value={index}>{index + 1} · {archive.length} {archive.length === 1 ? "exchange" : "exchanges"}</option>
            {/each}
          </select>
        </label>
      {/if}
      <div class="min-h-0 space-y-3 overflow-auto text-xs">
        {#each thread as exchange}
          <div class="border-primary/20 bg-primary/10 ml-auto w-fit max-w-[86%] rounded-2xl rounded-br-sm border px-3 py-2.5">
            <p class="text-muted-foreground mb-1 font-semibold">You</p>
            <p class="whitespace-pre-wrap wrap-anywhere">{exchange.question}</p>
          </div>
          <div class="bg-muted/55 max-w-[95%] space-y-1 rounded-2xl rounded-bl-sm border px-3 py-2.5">
            <p class="text-muted-foreground font-semibold">AI</p>
            <ChatAnswer html={renderMarkdownPreview(exchange.reply, exchange.contextPaths?.length ?? 0)}
              paths={exchange.contextPaths}
              class="prose prose-sm dark:prose-invert prose-pre:max-h-64 prose-pre:overflow-auto max-w-none overflow-x-auto text-xs wrap-anywhere" />
          </div>
        {/each}
      </div>
    </Dialog.Content>
  </Dialog.Root>
{/if}
