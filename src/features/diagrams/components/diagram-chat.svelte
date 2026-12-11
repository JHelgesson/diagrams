<script lang="ts">
  import MessageSquareIcon from "@lucide/svelte/icons/message-square";
  import SendIcon from "@lucide/svelte/icons/send";
  import XIcon from "@lucide/svelte/icons/x";
  import { tick, untrack } from "svelte";
  import mermaid from "mermaid";
  import { aiApi, type DiagramChatExchange } from "@/api/settings";
  import { errorMessage } from "@/api/projects";
  import { Button } from "$lib/components/ui/button";
  import * as Card from "$lib/components/ui/card";
  import { Label } from "$lib/components/ui/label";
  import { Spinner } from "$lib/components/ui/spinner";
  import { Textarea } from "$lib/components/ui/textarea";
  import { parseChatMarkdown } from "../chat-markdown";

  type Proposal = { code: string; source: string; applied?: boolean };
  type Turn = { role: "user"; content: string } | { role: "assistant"; html: string; proposal?: Proposal };

  let { open, projectName, diagramPath, source, onClose, onApply }: {
    open: boolean;
    projectName: string;
    diagramPath: string;
    source: string;
    onClose: () => void;
    onApply: (code: string) => boolean;
  } = $props();

  let turns = $state<Turn[]>([]);
  let draft = $state("");
  let pending = $state(false);
  let loading = $state(true);
  let historyError = $state("");
  let applying = $state(false);
  let error = $state("");
  let applied = $state("");
  let transcript = $state<HTMLDivElement>();

  function assistantTurn(content: string, snapshot: string): Turn {
    if (!/^[ \t]*(?:`{3,}|~{3,})/m.test(content)) {
      try {
        if (mermaid.detectType(content)) {
          return { role: "assistant", html: "", proposal: { code: content.trim(), source: snapshot } };
        }
      } catch {
        // A conversational reply has no Mermaid declaration.
      }
    }
    const { html, proposedCode } = parseChatMarkdown(content);
    return { role: "assistant", html, proposal: proposedCode ? { code: proposedCode, source: snapshot } : undefined };
  }

  async function scrollToLatest() {
    await tick();
    if (transcript) transcript.scrollTop = transcript.scrollHeight;
  }

  function showHistory(history: DiagramChatExchange[]) {
    turns = history.flatMap(({ question, reply, source: snapshot }): Turn[] => [
      { role: "user", content: question },
      assistantTurn(reply, snapshot),
    ]);
  }

  async function loadHistory() {
    if (pending || applying) return;
    loading = true;
    historyError = "";
    try {
      showHistory(await aiApi.getDiagramChatHistory(projectName, diagramPath));
    } catch (cause) {
      historyError = errorMessage(cause);
    } finally {
      loading = false;
      void scrollToLatest();
    }
  }

  $effect(() => {
    if (open) untrack(() => void loadHistory());
  });

  async function send(event: SubmitEvent) {
    event.preventDefault();
    const content = draft.trim();
    if (!content || loading || historyError || pending || applying) return;

    const snapshot = source;
    const previousTurns = turns;
    turns = [...turns, { role: "user", content }];
    draft = "";
    error = "";
    applied = "";
    pending = true;
    void scrollToLatest();
    try {
      showHistory(await aiApi.chatAboutDiagram(projectName, diagramPath, snapshot, content));
    } catch (cause) {
      turns = previousTurns;
      draft = content;
      error = errorMessage(cause);
    } finally {
      pending = false;
      void scrollToLatest();
    }
  }

  async function apply(proposal: Proposal) {
    if (applying || pending || proposal.applied || proposal.source !== source) return;
    applying = true;
    error = "";
    applied = "";
    try {
      const parsed = await mermaid.parse(proposal.code, { suppressErrors: true });
      if (!parsed) throw new Error("The suggested Mermaid code could not be parsed.");
      if (proposal.source !== source) throw new Error("The diagram has changed. Ask the AI for a new suggestion.");
      if (!onApply(proposal.code)) throw new Error("The diagram editor is unavailable.");
      proposal.applied = true;
      applied = "Suggestion applied.";
    } catch (cause) {
      error = errorMessage(cause);
    } finally {
      applying = false;
    }
  }
</script>

{#if open}
  <aside class="flex min-h-0 min-w-0 max-h-[50%] flex-1 lg:max-h-none lg:w-[21rem] lg:shrink-0 lg:flex-none" aria-label="Diagram chat">
    <Card.Root class="flex min-h-0 min-w-0 flex-1 gap-0 rounded-2xl py-0 shadow-sm">
      <Card.Header class="border-b px-4 py-4">
        <Card.Title class="flex items-center gap-2 text-sm"><MessageSquareIcon class="size-4" />Diagram chat</Card.Title>
        <Card.Action>
          <Button size="icon-sm" variant="ghost" onclick={onClose} aria-label="Close diagram chat"><XIcon /></Button>
        </Card.Action>
      </Card.Header>

      <div bind:this={transcript} class="min-h-0 flex-1 space-y-3 overflow-y-auto p-4" role="log" aria-label="Conversation">
        {#if historyError}
          <div class="grid gap-2">
            <p class="text-destructive text-xs" role="alert">{historyError}</p>
            <Button class="justify-self-start" variant="outline" size="sm" onclick={loadHistory}>Retry</Button>
          </div>
        {:else if loading}
          <p class="text-muted-foreground flex items-center gap-2 text-xs" role="status"><Spinner class="size-3.5" />Loading conversation</p>
        {:else if turns.length === 0}
          <p class="text-muted-foreground text-xs leading-relaxed">Ask about the diagram or describe a change. The conversation is saved on this computer. When you send a message, the current Mermaid source and conversation are shared with your selected AI provider.</p>
        {/if}
        {#each turns as turn}
          <div class={[
            "w-fit min-w-0 rounded-2xl border px-3 py-2.5",
            turn.role === "user"
              ? "border-primary/20 bg-primary/12 ml-auto max-w-[86%] rounded-br-sm"
              : "border-border/65 bg-muted/75 mr-auto max-w-[94%] rounded-bl-sm",
          ]}>
            <p class="text-muted-foreground mb-1 text-[0.65rem] font-semibold">{turn.role === "user" ? "You" : "AI"}</p>
            {#if turn.role === "user"}
              <p class="whitespace-pre-wrap wrap-anywhere text-xs leading-relaxed">{turn.content}</p>
            {:else}
              {#if turn.html}
                <div class="prose prose-sm dark:prose-invert prose-ol:ps-5 prose-ul:ps-5 prose-li:my-1 prose-h1:text-base prose-h2:text-sm prose-h3:text-sm prose-pre:bg-background prose-pre:text-foreground prose-pre:border prose-pre:p-2 prose-pre:max-h-56 prose-pre:overflow-auto wrap-anywhere max-w-none overflow-x-auto text-xs leading-relaxed">
                  {@html turn.html}
                </div>
              {/if}
              {#if turn.proposal}
                {@const proposal = turn.proposal}
                {@const alreadyApplied = proposal.applied || proposal.code === source.trim()}
                <pre class="bg-background my-2 max-h-56 overflow-auto rounded-lg border p-2 text-[0.7rem]"><code>{proposal.code}</code></pre>
                <Button size="sm" variant="outline" onclick={() => apply(proposal)}
                  disabled={loading || pending || applying || alreadyApplied || proposal.source !== source}>
                  {alreadyApplied ? "Applied" : "Apply to diagram"}
                </Button>
                {#if !alreadyApplied && proposal.source !== source}
                  <p class="text-muted-foreground mt-2 text-[0.65rem]">The source has changed since this suggestion.</p>
                {/if}
              {/if}
            {/if}
          </div>
        {/each}
        {#if pending}
          <p class="text-muted-foreground flex items-center gap-2 text-xs" role="status"><Spinner class="size-3.5" />Waiting for a reply</p>
        {/if}
      </div>

      <form class="grid gap-2 border-t p-3" onsubmit={send}>
        {#if error}<p class="text-destructive text-xs" role="alert">{error}</p>{/if}
        {#if applied}<p class="text-muted-foreground text-xs" role="status">{applied}</p>{/if}
        <Label for="diagram-chat-message" class="sr-only">Message</Label>
        <Textarea id="diagram-chat-message" bind:value={draft} rows={2} placeholder="Ask a question or describe a change…" disabled={pending} />
        <Button type="submit" size="sm" class="justify-self-end" disabled={loading || Boolean(historyError) || pending || applying || !draft.trim()}>
          <SendIcon />Send
        </Button>
      </form>
    </Card.Root>
  </aside>
{/if}
