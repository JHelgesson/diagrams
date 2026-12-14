<script lang="ts">
  import MessageSquareIcon from "@lucide/svelte/icons/message-square";
  import PencilLineIcon from "@lucide/svelte/icons/pencil-line";
  import SendIcon from "@lucide/svelte/icons/send";
  import XIcon from "@lucide/svelte/icons/x";
  import { tick, untrack } from "svelte";
  import mermaid from "mermaid";
  import { aiApi, type DiagramChatExchange, type DiagramChatMode } from "@/api/settings";
  import { errorMessage, type ContextDocument } from "@/api/projects";
  import { Button } from "$lib/components/ui/button";
  import * as Card from "$lib/components/ui/card";
  import * as Dialog from "$lib/components/ui/dialog";
  import { Label } from "$lib/components/ui/label";
  import { Handle, Pane } from "$lib/components/ui/resizable";
  import { Spinner } from "$lib/components/ui/spinner";
  import { Textarea } from "$lib/components/ui/textarea";
  import { parseChatMarkdown, parseContextResponse, type ChatPart, type ProposalIssue } from "../chat-markdown";
  import type { ResolvedDiagramConfig } from "../diagram-config";
  import ChatContextPicker from "@/features/context/chat-context-picker.svelte";
  import ContextChangeReview from "@/features/context/context-change-review.svelte";
  import { contextFolders } from "@/features/context/context-scope";
  import { getProjectFilesContext } from "@/features/projects/project-files-context";
  import DiagramComparison from "./diagram-comparison.svelte";
  import DiagramComparisonDialog from "./diagram-comparison-dialog.svelte";

  type Proposal = { code: string; source: string; applied?: boolean };
  type ContextProposal = { original: ContextDocument; replacement: string; applied?: boolean };
  type AssistantPart = Extract<ChatPart, { kind: "markdown" }>
    | { kind: "proposal" | "example"; proposal: Proposal }
    | { kind: "contextProposal"; proposal: ContextProposal };
  type Turn = { role: "user"; content: string; contextPaths?: string[]; target?: string }
    | { role: "assistant"; parts: AssistantPart[]; issue?: ProposalIssue; contextIssue?: boolean };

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

  const project = getProjectFilesContext();
  let folders = $derived(contextFolders(project.tree, diagramPath, project.contextRules));
  let contextOverrides = $state<Record<string, boolean>>({});
  let contextPaths = $derived(folders.flatMap(({ files }) =>
    files.filter((file) => contextOverrides[file.path] ?? file.included).map((file) => file.path),
  ));
  let contextTarget = $state<string>();
  let contextReview = $state<ContextProposal>();

  function toggleContext(path: string, included: boolean) {
    contextOverrides = { ...contextOverrides, [path]: included };
    if (!included && contextTarget === path) contextTarget = undefined;
  }

  async function proposeContext(path: string) {
    toggleContext(path, true);
    mode = "ask";
    contextTarget = path;
    await tick();
    messageInput?.focus();
  }

  let turns = $state<Turn[]>([]);
  let draft = $state("");
  let nodeContext = $state<{ id: string; label?: string }>();
  let messageInput = $state<HTMLTextAreaElement | null>(null);
  let historyLoad: Promise<void> | undefined;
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

  async function assistantTurn({ reply, source: snapshot, interrupted, mode, contextTarget }: DiagramChatExchange): Promise<Turn> {
    if (contextTarget) {
      const { html, replacement } = parseContextResponse(reply, interrupted);
      const parts: AssistantPart[] = html ? [{ kind: "markdown", html }] : [];
      if (replacement !== undefined) {
        const content = contextTarget.source.endsWith("\n") ? replacement + "\n" : replacement;
        parts.push({ kind: "contextProposal", proposal: { original: contextTarget, replacement: content } });
      }
      return { role: "assistant", parts, contextIssue: replacement === undefined };
    }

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
      { role: "user", content: exchange.question, contextPaths: exchange.contextPaths, target: exchange.contextTarget?.path },
      await assistantTurn(exchange),
    ]));
    turns = exchanges.flat();
  }

  function loadHistory() {
    if (pending || applying) return;
    if (historyLoad) return historyLoad;
    loading = true;
    historyError = "";
    historyLoad = aiApi.getDiagramChatHistory(projectName, diagramPath)
      .then(showHistory)
      .catch((cause) => { historyError = errorMessage(cause); })
      .finally(() => {
        historyLoad = undefined;
        loading = false;
        void scrollToLatest();
      });
    return historyLoad;
  }

  export async function askAboutNode(id: string, label?: string) {
    nodeContext = { id, label };
    mode = "ask";
    await tick();
    messageInput?.focus();
  }

  export async function reviewLatestProposal() {
    if (pending || applying || reviewing || checkingExample) return false;
    await loadHistory();
    if (historyError || pending || applying || reviewing || checkingExample) return false;
    for (const turn of [...turns].reverse()) {
      if (turn.role !== "assistant") continue;
      for (const part of [...turn.parts].reverse()) {
        if (part.kind !== "proposal") continue;
        const { proposal } = part;
        if (!proposal.applied && proposal.source === source && proposal.code !== source.trim()) {
          await openReview(proposal, false);
          return true;
        }
      }
    }
    return false;
  }

  $effect(() => {
    if (open) untrack(() => {
      void loadHistory();
      void project.refreshTree();
    });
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
    const question = draft.trim();
    if (!question || loading || project.loading || historyError || pending || applying || checkingExample) return;
    if (contextTarget && !contextPaths.includes(contextTarget)) {
      error = "The selected Markdown target is unavailable. Choose a context file again.";
      return;
    }

    const context = nodeContext;
    const content = context
      ? `Node: ${context.id}${context.label && context.label !== context.id ? ` (${context.label})` : ""}\n\n${question}`
      : question;
    const snapshot = source;
    const attachedPaths = contextPaths;
    const target = contextTarget;
    const editedPath = project.contextEditor;
    const previousTurns = turns;
    turns = [...turns, { role: "user", content, contextPaths: attachedPaths, target }];
    draft = "";
    nodeContext = undefined;
    error = "";
    applied = "";
    pending = true;
    void scrollToLatest();
    try {
      if (editedPath && attachedPaths.includes(editedPath) && !(await project.flushContext())) {
        throw new Error("Save the open Markdown file before including it in your message.");
      }
      await showHistory(await aiApi.chatAboutDiagram(projectName, diagramPath, snapshot, content, mode, attachedPaths, target));
      contextOverrides = {};
      contextTarget = undefined;
    } catch (cause) {
      turns = previousTurns;
      draft = question;
      nodeContext ??= context;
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
    <Card.Root class="flex min-h-0 min-w-0 flex-1 gap-0 rounded-none py-0 shadow-none ring-0">
      <Card.Header class="flex h-9 shrink-0 items-center justify-between border-b px-3 py-0 pb-0!">
        <Card.Title class="flex items-center gap-2 text-sm"><MessageSquareIcon class="size-4" />Diagram chat</Card.Title>
        <Button size="icon-xs" variant="ghost" onclick={onClose} aria-label="Close diagram chat"><XIcon /></Button>
      </Card.Header>

      <div bind:this={transcript} class="min-h-0 flex-1 space-y-3 overflow-y-auto p-3" role="log" aria-label="Conversation">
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
              {#if turn.contextPaths?.length}
                <p class="text-muted-foreground mt-1 truncate text-[0.65rem]" title={turn.contextPaths.join("\n")}>
                  {turn.target ? `Context change · ${turn.target}` : `Context · ${turn.contextPaths.length} ${turn.contextPaths.length === 1 ? "file" : "files"}`}
                </p>
              {/if}
            {:else}
              {#each turn.parts as part}
                {#if part.kind === "markdown"}
                  <div class="prose prose-sm dark:prose-invert prose-ol:ps-5 prose-ul:ps-5 prose-li:my-1 prose-h1:text-base prose-h2:text-sm prose-h3:text-sm prose-pre:bg-background prose-pre:text-foreground prose-pre:border prose-pre:p-2 prose-pre:max-h-56 prose-pre:overflow-auto wrap-anywhere max-w-none overflow-x-auto text-xs leading-relaxed">
                    {@html part.html}
                  </div>
                {:else if part.kind === "contextProposal"}
                  {@const proposal = part.proposal}
                  <div class="bg-background my-2 grid gap-2 rounded-lg border p-2">
                    <p class="truncate font-mono text-xs" title={proposal.original.path}>{proposal.original.path}</p>
                    <Button size="sm" variant="outline" class="justify-self-start" disabled={pending || proposal.applied || proposal.original.source === proposal.replacement}
                      onclick={() => { contextReview = proposal; }}>
                      {proposal.applied ? "Applied" : proposal.original.source === proposal.replacement ? "No changes" : "Review context change"}
                    </Button>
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
              {#if turn.contextIssue}
                <p class="text-muted-foreground mt-2 text-[0.65rem]">Ask for a complete Markdown replacement to review the change.</p>
              {/if}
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
        {#if nodeContext}
          <div class="bg-primary/8 text-primary flex w-fit max-w-full items-center gap-1 rounded-md py-0.5 pl-2 text-xs">
            <span class="truncate">Node <strong>{nodeContext.id}</strong>{nodeContext.label && nodeContext.label !== nodeContext.id ? ` · ${nodeContext.label}` : ""}</span>
            <Button type="button" size="icon-xs" variant="ghost" aria-label="Remove node from message"
              onclick={() => (nodeContext = undefined)}><XIcon /></Button>
          </div>
        {/if}
        <div class="flex min-w-0 flex-wrap items-center gap-1.5">
          <ChatContextPicker {folders} selected={contextPaths} disabled={pending || applying}
            onToggle={toggleContext} onPropose={proposeContext} />
          {#if contextTarget}
            <div class="bg-primary/8 text-primary flex max-w-full items-center gap-1 rounded-md pl-2 text-xs">
              <span class="truncate" title={contextTarget}>Editing context · {contextTarget}</span>
              <Button size="icon-xs" variant="ghost" type="button" aria-label="Cancel context proposal" disabled={pending}
                onclick={() => (contextTarget = undefined)}><XIcon /></Button>
            </div>
          {/if}
        </div>
        <Label for="diagram-chat-message" class="sr-only">Message</Label>
        <Textarea
          id="diagram-chat-message"
          bind:ref={messageInput}
          bind:value={draft}
          onkeydown={handleMessageKeydown}
          rows={2}
          placeholder={contextTarget ? "Describe the context change…" : mode === "propose" ? "Describe the change you want…" : "Ask about the diagram…"}
          readonly={pending}
        />
        <div class="flex flex-wrap items-center justify-between gap-2">
          <div class="border-border/70 bg-muted/75 inline-flex min-w-0 max-w-full items-center gap-0.5 rounded-xl border p-0.5"
            role="group" aria-label="Chat mode">
            {#each chatModes as { id, label, icon: Icon } (id)}
              <Button type="button" variant="ghost" size="sm" aria-pressed={!contextTarget && mode === id} title={label} disabled={pending}
                onclick={() => { mode = id; contextTarget = undefined; }}
                class="text-muted-foreground hover:bg-background/65 aria-pressed:border-border/80 aria-pressed:bg-background aria-pressed:text-foreground dark:aria-pressed:bg-card group/mode h-7 min-w-0 shrink gap-1.5 rounded-lg px-2.5 text-xs font-semibold aria-pressed:shadow-xs">
                <Icon class="group-aria-pressed/mode:text-primary dark:group-aria-pressed/mode:text-primary-foreground size-3.5" aria-hidden="true" />
                <span class="truncate">{label}</span>
              </Button>
            {/each}
          </div>
          <Button type="submit" size="sm" class="ml-auto" disabled={loading || project.loading || Boolean(historyError) || pending || applying || checkingExample || !draft.trim()}>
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
    class="z-20 w-2 shrink-0 data-[direction=vertical]:h-2 [&>div]:bg-muted-foreground/45 hover:[&>div]:bg-primary data-[active=pointer]:[&>div]:bg-primary"
  />
  <Pane
    order={2}
    defaultSize={initialSize}
    minSize={stacked ? 40 : 25}
    maxSize={stacked ? 70 : 55}
    onResize={(size) => saveChatSize(sizeKey, size)}
    class="flex min-h-0 min-w-0"
  >
    {@render chatPanel()}
  </Pane>
{/if}

<Dialog.Root open={Boolean(reviewing)} onOpenChange={(open) => { if (!open && !applying) reviewing = undefined; }}>
  {#if reviewing}
    {@const proposal = reviewing}
    {@const stale = proposal.source !== source}
    <DiagramComparisonDialog
      title="Review AI changes"
      description="Applying this proposal replaces the whole source and saves a snapshot of the current diagram."
      busy={applying}
      error={reviewError || (stale && !applying ? "The source has changed since this suggestion." : "")}
    >
      <DiagramComparison before={source} after={proposal.code} {config} afterTitle="Proposed diagram" />
      {#snippet actions()}
        <Button variant="outline" onclick={() => (reviewing = undefined)} disabled={applying}>Cancel</Button>
        <Button onclick={() => apply(proposal)} disabled={applying || stale}>
          {#if applying}<Spinner class="size-3.5" />{/if}Apply full diagram
        </Button>
      {/snippet}
    </DiagramComparisonDialog>
  {/if}
</Dialog.Root>


{#if contextReview}
  <ContextChangeReview original={contextReview.original} replacement={contextReview.replacement}
    onClose={() => (contextReview = undefined)}
    onApplied={() => {
      if (contextReview) contextReview.applied = true;
      contextReview = undefined;
      applied = "Context updated.";
    }} />
{/if}
