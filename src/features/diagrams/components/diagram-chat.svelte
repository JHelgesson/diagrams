<script lang="ts">
  import MessageSquareIcon from "@lucide/svelte/icons/message-square";
  import PencilLineIcon from "@lucide/svelte/icons/pencil-line";
  import SendIcon from "@lucide/svelte/icons/send";
  import XIcon from "@lucide/svelte/icons/x";
  import { tick, untrack } from "svelte";
  import mermaid from "mermaid";
  import { aiApi, type DiagramChatExchange, type DiagramChatMode } from "@/api/settings";
  import { errorMessage } from "@/api/projects";
  import { Button } from "$lib/components/ui/button";
  import * as Card from "$lib/components/ui/card";
  import * as Dialog from "$lib/components/ui/dialog";
  import { Label } from "$lib/components/ui/label";
  import { Handle, Pane } from "$lib/components/ui/resizable";
  import { Spinner } from "$lib/components/ui/spinner";
  import { Textarea } from "$lib/components/ui/textarea";
  import { parseChatMarkdown, type ChatPart, type ProposalIssue } from "../chat-markdown";
  import type { ResolvedDiagramConfig } from "../diagram-config";
  import DiagramComparison from "./diagram-comparison.svelte";

  type Proposal = { code: string; source: string; applied?: boolean };
  type AssistantPart = Extract<ChatPart, { kind: "markdown" }> | { kind: "proposal" | "example"; proposal: Proposal };
  type Turn = { role: "user"; content: string } | { role: "assistant"; parts: AssistantPart[]; issue?: ProposalIssue };

  const chatModes = [
    { id: "ask", label: "Ask", icon: MessageSquareIcon },
    { id: "propose", label: "Propose change", icon: PencilLineIcon },
  ] as const;

  const proposalMessages: Record<ProposalIssue, string> = {
    excerpt: "This is a code excerpt. Ask for the complete diagram to apply the change.",
    interrupted: "The provider cut this reply short. Ask for the complete diagram to apply the change.",
    invalid: "The suggested code has Mermaid syntax errors. Ask for a corrected complete diagram.",
    ambiguous: "The reply contains multiple diagrams. Ask for one complete proposal.",
  };

  let { open, stacked, projectName, diagramPath, source, config, onClose, onApply }: {
    open: boolean;
    stacked: boolean;
    projectName: string;
    diagramPath: string;
    source: string;
    config: ResolvedDiagramConfig;
    onClose: () => void;
    onApply: (expected: string, code: string) => Promise<void>;
  } = $props();

  let turns = $state<Turn[]>([]);
  let draft = $state("");
  let mode = $state<DiagramChatMode>("ask");
  let pending = $state(false);
  let loading = $state(true);
  let historyError = $state("");
  let applying = $state(false);
  let checkingExample = $state(false);
  let error = $state("");
  let applied = $state("");
  let reviewing = $state<Proposal>();
  let reviewError = $state("");
  let transcript = $state<HTMLDivElement>();
  const chatSizes = new Map<string, number>();

  function readChatSize(key: string, defaultSize: number) {
    const remembered = chatSizes.get(key);
    if (remembered !== undefined) return remembered;
    try {
      const saved = Number(localStorage.getItem(key));
      return saved > 0 && saved < 100 ? saved : defaultSize;
    } catch {
      return defaultSize;
    }
  }

  function saveChatSize(key: string, size: number) {
    chatSizes.set(key, size);
    try {
      localStorage.setItem(key, String(size));
    } catch {
      // The current workspace still remembers the size when storage is unavailable.
    }
  }

  async function validateReplacement(code: string) {
    try {
      return Boolean(await mermaid.parse(code, { suppressErrors: true }));
    } catch {
      return false;
    }
  }

  async function assistantTurn({ reply, source: snapshot, interrupted, mode }: DiagramChatExchange): Promise<Turn> {
    let markdown = reply;
    if (!/^[ \t]*(?:`{3,}|~{3,})/m.test(reply)) {
      try {
        if (mermaid.detectType(reply)) markdown = `\`\`\`mermaid\n${reply}\n\`\`\``;
      } catch {
        // A conversational reply has no Mermaid declaration.
      }
    }
    const { parts, issue } = await parseChatMarkdown(markdown, { interrupted, mode, validateReplacement });
    return {
      role: "assistant",
      parts: parts.map((part) => part.kind === "markdown" ? part : {
        kind: part.kind,
        proposal: { code: part.code, source: snapshot },
      }),
      issue,
    };
  }

  async function scrollToLatest() {
    await tick();
    if (transcript) transcript.scrollTop = transcript.scrollHeight;
  }

  async function showHistory(history: DiagramChatExchange[]) {
    const exchanges = await Promise.all(history.map(async (exchange): Promise<Turn[]> => [
      { role: "user", content: exchange.question },
      await assistantTurn(exchange),
    ]));
    turns = exchanges.flat();
  }

  async function loadHistory() {
    if (pending || applying) return;
    loading = true;
    historyError = "";
    try {
      await showHistory(await aiApi.getDiagramChatHistory(projectName, diagramPath));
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

  function handleMessageKeydown(event: KeyboardEvent & { currentTarget: HTMLTextAreaElement }) {
    // Some input methods report 229 when Enter commits composed text.
    const composing = event.isComposing || event.keyCode === 229;
    if (event.key !== "Enter" || event.shiftKey || event.altKey || event.ctrlKey || event.metaKey || composing) return;

    event.preventDefault();
    if (!event.repeat) event.currentTarget.form?.requestSubmit();
  }

  async function send(event: SubmitEvent) {
    event.preventDefault();
    const content = draft.trim();
    if (!content || loading || historyError || pending || applying || checkingExample) return;

    const snapshot = source;
    const previousTurns = turns;
    turns = [...turns, { role: "user", content }];
    draft = "";
    error = "";
    applied = "";
    pending = true;
    void scrollToLatest();
    try {
      await showHistory(await aiApi.chatAboutDiagram(projectName, diagramPath, snapshot, content, mode));
    } catch (cause) {
      turns = previousTurns;
      draft = content;
      error = errorMessage(cause);
    } finally {
      pending = false;
      void scrollToLatest();
    }
  }

  async function openReview(proposal: Proposal, example: boolean) {
    reviewError = "";
    if (!example) {
      reviewing = proposal;
      return;
    }

    const snapshot = source;
    checkingExample = true;
    error = "";
    try {
      if (!(await validateReplacement(proposal.code))) throw new Error(proposalMessages.invalid);
      if (snapshot !== source) throw new Error("The diagram has changed. Open the comparison again.");
      if (open) reviewing = { code: proposal.code, source: snapshot };
    } catch (cause) {
      error = errorMessage(cause);
    } finally {
      checkingExample = false;
    }
  }

  async function apply(proposal: Proposal) {
    if (applying || pending || proposal.applied || proposal.source !== source) return;
    applying = true;
    reviewError = "";
    applied = "";
    try {
      if (!(await validateReplacement(proposal.code))) throw new Error(proposalMessages.invalid);
      if (proposal.source !== source) throw new Error("The diagram has changed. Ask the AI for a new suggestion.");
      await onApply(proposal.source, proposal.code);
      proposal.applied = true;
      reviewing = undefined;
      applied = "Suggestion applied.";
    } catch (cause) {
      reviewError = errorMessage(cause);
    } finally {
      applying = false;
    }
  }
</script>

{#snippet chatPanel()}
  <aside class="flex min-h-0 min-w-0 flex-1" aria-label="Diagram chat">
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
              {#each turn.parts as part}
                {#if part.kind === "markdown"}
                  <div class="prose prose-sm dark:prose-invert prose-ol:ps-5 prose-ul:ps-5 prose-li:my-1 prose-h1:text-base prose-h2:text-sm prose-h3:text-sm prose-pre:bg-background prose-pre:text-foreground prose-pre:border prose-pre:p-2 prose-pre:max-h-56 prose-pre:overflow-auto wrap-anywhere max-w-none overflow-x-auto text-xs leading-relaxed">
                    {@html part.html}
                  </div>
                {:else}
                  {@const proposal = part.proposal}
                  {@const example = part.kind === "example"}
                  {@const stale = !example && proposal.source !== source}
                  {@const alreadyApplied = proposal.applied || proposal.code === source.trim()}
                  <div class="my-2">
                    <pre class="bg-background mb-2 max-h-56 overflow-auto rounded-lg border p-2 text-[0.7rem]"><code>{proposal.code}</code></pre>
                    <Button size="sm" variant="outline" onclick={() => openReview(proposal, example)}
                      disabled={loading || pending || applying || checkingExample || alreadyApplied || stale}>
                      {alreadyApplied ? (example ? "Matches current diagram" : "Applied") : example ? "Review as change" : "Review changes"}
                    </Button>
                    {#if !alreadyApplied && stale}
                      <p class="text-muted-foreground mt-2 text-[0.65rem]">The source has changed since this suggestion.</p>
                    {/if}
                  </div>
                {/if}
              {/each}
              {#if turn.issue}
                <p class="text-muted-foreground mt-2 text-[0.65rem]">{proposalMessages[turn.issue]}</p>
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
        <Textarea
          id="diagram-chat-message"
          bind:value={draft}
          onkeydown={handleMessageKeydown}
          rows={2}
          placeholder={mode === "propose" ? "Describe the change you want…" : "Ask about the diagram…"}
          readonly={pending}
        />
        <div class="flex flex-wrap items-center justify-between gap-2">
          <div class="border-border/70 bg-muted/75 inline-flex min-w-0 max-w-full items-center gap-0.5 rounded-xl border p-0.5"
            role="group" aria-label="Chat mode">
            {#each chatModes as { id, label, icon: Icon } (id)}
              <Button type="button" variant="ghost" size="sm" aria-pressed={mode === id} title={label}
                onclick={() => (mode = id)}
                class="text-muted-foreground hover:bg-background/65 aria-pressed:border-border/80 aria-pressed:bg-background aria-pressed:text-foreground dark:aria-pressed:bg-card group/mode h-7 min-w-0 shrink gap-1.5 rounded-lg px-2.5 text-xs font-semibold aria-pressed:shadow-xs">
                <Icon class="group-aria-pressed/mode:text-primary dark:group-aria-pressed/mode:text-primary-foreground size-3.5" aria-hidden="true" />
                <span class="truncate">{label}</span>
              </Button>
            {/each}
          </div>
          <Button type="submit" size="sm" class="ml-auto" disabled={loading || Boolean(historyError) || pending || applying || checkingExample || !draft.trim()}>
            <SendIcon />Send
          </Button>
        </div>
      </form>
    </Card.Root>
  </aside>
{/snippet}

{#if open}
  {@const sizeKey = stacked ? "diagram-chat-height" : "diagram-chat-width"}
  {@const initialSize = readChatSize(sizeKey, stacked ? 50 : 34)}
  <Handle
    withHandle
    aria-label="Resize diagram chat"
    aria-orientation={stacked ? "horizontal" : "vertical"}
    title="Drag to resize diagram chat"
    class="w-3 shrink-0 bg-transparent data-[direction=vertical]:h-3 [&>div]:bg-muted-foreground/50 hover:[&>div]:bg-foreground data-[active=pointer]:[&>div]:bg-foreground"
  />
  <Pane
    order={2}
    defaultSize={initialSize}
    minSize={stacked ? 40 : 25}
    maxSize={stacked ? 70 : 55}
    onResize={(size) => saveChatSize(sizeKey, size)}
    class="flex min-h-0 min-w-0 p-px"
  >
    {@render chatPanel()}
  </Pane>
{/if}

<Dialog.Root open={Boolean(reviewing)} onOpenChange={(open) => { if (!open && !applying) reviewing = undefined; }}>
  {#if reviewing}
    {@const proposal = reviewing}
    <Dialog.Content class="bg-background text-foreground inset-0 flex max-w-none translate-x-0 translate-y-0 flex-col gap-0 overflow-hidden rounded-none p-0 shadow-none ring-0 sm:max-w-none dark:ring-0 data-open:animate-none data-closed:animate-none"
      escapeKeydownBehavior={applying ? "ignore" : "close"} interactOutsideBehavior={applying ? "ignore" : "close"} showCloseButton={!applying}>
      <Dialog.Header class="shrink-0 border-b px-3 py-3 pr-14 sm:px-5 sm:pr-14">
        <Dialog.Title>Review AI changes</Dialog.Title>
        <Dialog.Description>Applying this proposal replaces the whole source and saves a snapshot of the current diagram.</Dialog.Description>
      </Dialog.Header>
      <div class="min-h-0 flex-1 overflow-y-auto p-3 sm:px-5">
        <DiagramComparison before={source} after={proposal.code} {config} afterTitle="Proposed diagram" fillHeight />
      </div>
      <div class="bg-muted/25 shrink-0 border-t px-3 py-3 sm:px-5">
        {#if reviewError}
          <p class="text-destructive mb-2 text-xs" role="alert">{reviewError}</p>
        {:else if proposal.source !== source && !applying}
          <p class="text-destructive mb-2 text-xs" role="alert">The source has changed since this suggestion.</p>
        {/if}
        <Dialog.Footer class="flex-row flex-wrap justify-end">
          <Button variant="outline" onclick={() => (reviewing = undefined)} disabled={applying}>Cancel</Button>
          <Button onclick={() => apply(proposal)} disabled={applying || proposal.source !== source}>
            {#if applying}<Spinner class="size-3.5" />{/if}Apply full diagram
          </Button>
        </Dialog.Footer>
      </div>
    </Dialog.Content>
  {/if}
</Dialog.Root>
