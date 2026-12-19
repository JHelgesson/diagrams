<script lang="ts">
  import MessageSquareIcon from "@lucide/svelte/icons/message-square";
  import PencilLineIcon from "@lucide/svelte/icons/pencil-line";
  import FileTextIcon from "@lucide/svelte/icons/file-text";
  import SendIcon from "@lucide/svelte/icons/send";
  import XIcon from "@lucide/svelte/icons/x";
  import { tick, untrack } from "svelte";
  import mermaid from "mermaid";
  import { aiApi, type DiagramChatExchange, type DiagramChatMode } from "@/api/settings";
  import { errorMessage, projectsApi, type ContextDocument } from "@/api/projects";
  import { Button } from "$lib/components/ui/button";
  import * as Card from "$lib/components/ui/card";
  import * as Dialog from "$lib/components/ui/dialog";
  import * as NativeSelect from "$lib/components/ui/native-select";
  import { Label } from "$lib/components/ui/label";
  import { Handle, Pane } from "$lib/components/ui/resizable";
  import { Spinner } from "$lib/components/ui/spinner";
  import { Textarea } from "$lib/components/ui/textarea";
  import { parseChatMarkdown, parseContextResponse, type ChatPart, type ProposalIssue } from "../chat-markdown";
  import type { ResolvedDiagramConfig } from "../diagram-config";
  import ChatContextPicker from "@/features/context/chat-context-picker.svelte";
  import RecoveredChats from "@/features/context/recovered-chats.svelte";
  import ChatAnswer from "@/features/context/chat-answer.svelte";
  import ContextChangeReview from "@/features/context/context-change-review.svelte";
  import { contextFolders } from "@/features/context/context-scope";
  import { getProjectFilesContext } from "@/features/projects/project-files-context";
  import DiagramComparison from "./diagram-comparison.svelte";
  import DiagramComparisonDialog from "./diagram-comparison-dialog.svelte";

  type Proposal = { code: string; source: string; applied?: boolean };
  type ChatMode = DiagramChatMode | "context";
  type ContextBlock = { code: string; original?: ContextDocument; applied?: boolean };
  type ContextProposal = { original: ContextDocument; replacement: string; applied?: boolean };
  type AssistantPart = Extract<ChatPart, { kind: "markdown" }>
    | { kind: "proposal" | "example"; proposal: Proposal }
    | { kind: "contextBlock"; block: ContextBlock }
    | { kind: "contextProposal"; proposal: ContextProposal };
  type Turn = { role: "user"; content: string; contextPaths?: string[]; target?: string }
    | { role: "assistant"; parts: AssistantPart[]; contextPaths?: string[]; issue?: ProposalIssue; contextIssue?: "wrongTarget" | "incomplete" };

  const chatModes = [
    { id: "ask", label: "Ask", icon: MessageSquareIcon },
    { id: "propose", label: "Edit diagram", icon: PencilLineIcon },
    { id: "context", label: "Edit context", icon: FileTextIcon },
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
  let contextFiles = $derived(folders.flatMap(({ files }) => files));
  let contextOverrides = $state<Record<string, boolean>>({});
  let contextTarget = $state("");
  let mode = $state<ChatMode>("ask");
  let editTarget = $derived(mode === "context" ? contextTarget : "");
  let contextPaths = $derived(contextFiles
    .filter((file) => file.path === editTarget || (contextOverrides[file.path] ?? file.included))
    .map((file) => file.path),
  );
  let linked = $derived(project.linkedContext({ path: diagramPath }));
  let referencePaths = $derived([...new Set(linked.map(reference => reference.document))]
    .filter(path => contextOverrides[path] && !contextFiles.some(file => file.path === path)));
  let contextReview = $state<{ proposal: ContextProposal; fromBlock?: ContextBlock }>();
  let contextBlock = $state<ContextBlock>();
  let blockTarget = $state("");
  let blockLoading = $state(false);
  let blockError = $state("");

  function toggleContext(path: string, included: boolean) {
    contextOverrides = { ...contextOverrides, [path]: included };
  }

  function selectMode(nextMode: ChatMode) {
    if (nextMode === mode) return;
    if (nextMode === "context") {
      const currentFile = contextFiles.find(({ path }) => path === project.contextEditor);
      const previousFile = contextFiles.find(({ path }) => path === contextTarget);
      contextTarget = currentFile?.path ?? previousFile?.path ?? (contextFiles.length === 1 ? contextFiles[0].path : "");
    }
    error = "";
    mode = nextMode;
  }

  async function proposeContext(path: string) {
    selectMode("context");
    contextTarget = path;
    await tick();
    messageInput?.focus();
  }

  let turns = $state<Turn[]>([]);
  let draft = $state("");
  let nodeContext = $state<{ id: string; label?: string }>();
  let messageInput = $state<HTMLTextAreaElement | null>(null);
  let historyLoad: Promise<void> | undefined;
  let pending = $state(false);
  let loading = $state(true);
  let historyError = $state("");
  let recovered = $state.raw<DiagramChatExchange[][]>([]);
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

  function contextReplacement(original: ContextDocument, code: string) {
    return original.source.endsWith("\n") ? code + "\n" : code;
  }

  function reviewContextBlock(block: ContextBlock) {
    if (block.original) {
      contextReview = {
        proposal: { original: block.original, replacement: contextReplacement(block.original, block.code) },
        fromBlock: block,
      };
      return;
    }
    blockTarget = contextFiles.find(({ path }) => path === (editTarget || project.contextEditor))?.path ??
      (contextFiles.length === 1 ? contextFiles[0].path : "");
    blockError = "";
    contextBlock = block;
  }

  async function chooseContextTarget(event: SubmitEvent) {
    event.preventDefault();
    const block = contextBlock;
    const target = blockTarget;
    if (!block || blockLoading || !contextFiles.some(({ path }) => path === target)) return;
    blockLoading = true;
    blockError = "";
    try {
      if (project.contextEditor === target && !(await project.flushContext())) {
        throw new Error("Save or close the Markdown file before reviewing a replacement.");
      }
      const original = { path: target, source: await projectsApi.readContext(projectName, target) };
      contextBlock = undefined;
      contextReview = {
        proposal: { original, replacement: contextReplacement(original, block.code) },
        fromBlock: block,
      };
    } catch (cause) {
      blockError = errorMessage(cause);
    } finally {
      blockLoading = false;
    }
  }

  async function assistantTurn({ reply, source: snapshot, interrupted, mode, contextTarget, contextPaths }: DiagramChatExchange): Promise<Turn> {
    const referenceCount = contextPaths?.length ?? 0;
    if (contextTarget) {
      const { html, replacement, wrongTarget, examples } = parseContextResponse(reply, interrupted, referenceCount);
      const parts: AssistantPart[] = html ? [{ kind: "markdown", html }] : [];
      if (replacement !== undefined) {
        parts.push({
          kind: "contextProposal",
          proposal: { original: contextTarget, replacement: contextReplacement(contextTarget, replacement) },
        });
      }
      for (const code of examples) {
        parts.push({ kind: "contextBlock", block: { code, original: contextTarget } });
      }
      const contextIssue = replacement === undefined && examples.length === 0
        ? (wrongTarget ? "wrongTarget" : "incomplete")
        : undefined;
      return { role: "assistant", parts, contextIssue, contextPaths };
    }

    let markdown = reply;
    if (!/^[ \t]*(?:`{3,}|~{3,})/m.test(reply)) {
      try {
        if (mermaid.detectType(reply)) markdown = `\`\`\`mermaid\n${reply}\n\`\`\``;
      } catch {
        // A conversational reply has no Mermaid declaration.
      }
    }
    const { parts, issue } = await parseChatMarkdown(markdown, { interrupted, mode, validateReplacement, referenceCount });
    return {
      role: "assistant",
      contextPaths,
      parts: parts.map((part) => {
        if (part.kind === "markdown") return part;
        if (part.kind === "contextBlock") return { kind: "contextBlock", block: { code: part.code } };
        return { kind: part.kind, proposal: { code: part.code, source: snapshot } };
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
      .then(async (transcript) => {
        await showHistory(transcript.current);
        recovered = transcript.recovered;
      })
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
    if (mode === "context" && !contextPaths.includes(editTarget)) {
      error = "The selected Markdown target is unavailable. Choose a context file again.";
      return;
    }

    const context = nodeContext;
    const content = context
      ? `Node: ${context.id}${context.label && context.label !== context.id ? ` (${context.label})` : ""}\n\n${question}`
      : question;
    const snapshot = source;
    const attachedPaths = contextPaths;
    const attachedReferences = referencePaths;
    const target = editTarget || undefined;
    const requestMode = mode === "context" ? "ask" : mode;
    const editedPath = project.contextEditor;
    const previousTurns = turns;
    turns = [...turns, { role: "user", content, contextPaths: [...attachedPaths, ...attachedReferences], target }];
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
      await showHistory(await aiApi.chatAboutDiagram(projectName, diagramPath, snapshot, content, requestMode, attachedPaths, target, attachedReferences));
      contextOverrides = {};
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
    <Card.Root class="workspace-surface flex min-h-0 flex-1 gap-0 py-0 shadow-none ring-0">
      <Card.Header class="surface-header flex h-10 shrink-0 items-center justify-between border-b px-3 py-0 pb-0!">
        <Card.Title class="flex items-center gap-2 text-sm"><MessageSquareIcon class="size-4" />Diagram chat</Card.Title>
        <Button size="icon-xs" variant="ghost" onclick={onClose} aria-label="Close diagram chat"><XIcon /></Button>
      </Card.Header>

      <RecoveredChats threads={recovered} />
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
              : "border-border/80 bg-muted/55 mr-auto max-w-[94%] rounded-bl-sm",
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
                  <ChatAnswer html={part.html} paths={turn.contextPaths}
                    class="prose prose-sm dark:prose-invert prose-ol:ps-5 prose-ul:ps-5 prose-li:my-1 prose-h1:text-base prose-h2:text-sm prose-h3:text-sm prose-pre:bg-background prose-pre:text-foreground prose-pre:border prose-pre:p-2 prose-pre:max-h-56 prose-pre:overflow-auto wrap-anywhere max-w-none overflow-x-auto text-xs leading-relaxed" />
                {:else if part.kind === "contextBlock"}
                  <div class="my-2">
                    <pre class="bg-background mb-2 max-h-56 overflow-auto rounded-lg border p-2 text-[0.7rem]"><code>{part.block.code}</code></pre>
                    <Button size="sm" variant="outline"
                      disabled={pending || loading || part.block.applied || (!part.block.original && !contextFiles.length)}
                      onclick={() => reviewContextBlock(part.block)}>
                      {part.block.applied ? "Applied" : "Review as context change"}
                    </Button>
                  </div>
                {:else if part.kind === "contextProposal"}
                  {@const proposal = part.proposal}
                  <div class="bg-background my-2 grid gap-2 rounded-lg border p-2">
                    <p class="truncate font-mono text-xs" title={proposal.original.path}>{proposal.original.path}</p>
                    <Button size="sm" variant="outline" class="justify-self-start" disabled={pending || proposal.applied || proposal.original.source === proposal.replacement}
                      onclick={() => { contextReview = { proposal }; }}>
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
                <p class="text-muted-foreground mt-2 text-xs">
                  {turn.contextIssue === "wrongTarget"
                    ? "The model returned Mermaid for a Markdown edit. Send the request again with the context file selected."
                    : "Ask for a complete Markdown replacement to review the change."}
                </p>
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

      <form class="surface-header grid gap-2 border-t p-3" onsubmit={send}>
        {#if error}<p class="text-destructive text-xs" role="alert">{error}</p>{/if}
        {#if applied}<p class="text-muted-foreground text-xs" role="status">{applied}</p>{/if}
        {#if nodeContext}
          <div class="bg-primary/8 text-primary flex w-fit max-w-full items-center gap-1 rounded-md py-0.5 pl-2 text-xs">
            <span class="truncate">Node <strong>{nodeContext.id}</strong>{nodeContext.label && nodeContext.label !== nodeContext.id ? ` · ${nodeContext.label}` : ""}</span>
            <Button type="button" size="icon-xs" variant="ghost" aria-label="Remove node from message"
              onclick={() => (nodeContext = undefined)}><XIcon /></Button>
          </div>
        {/if}
        <div class="border-border/70 bg-muted/75 flex w-fit max-w-full flex-wrap gap-0.5 rounded-xl border p-0.5"
          role="group" aria-label="Chat mode">
          {#each chatModes as { id, label, icon: Icon } (id)}
            <Button type="button" variant="ghost" size="sm" aria-pressed={mode === id} title={label} disabled={pending}
              onclick={() => selectMode(id)}
              class="text-muted-foreground hover:bg-background/65 aria-pressed:border-border/80 aria-pressed:bg-background aria-pressed:text-foreground dark:aria-pressed:bg-card group/mode h-7 shrink-0 gap-1.5 rounded-lg px-2 text-xs font-semibold aria-pressed:shadow-xs">
              <Icon class="group-aria-pressed/mode:text-primary dark:group-aria-pressed/mode:text-primary-foreground size-3.5" aria-hidden="true" />
              {label}
            </Button>
          {/each}
        </div>
        {#if mode === "context"}
          {#if contextFiles.length}
            <div class="grid min-w-0 gap-1">
              <Label for="context-edit-target" class="text-xs">Markdown file to edit</Label>
              <NativeSelect.Root id="context-edit-target" size="sm" class="w-full" bind:value={contextTarget} disabled={pending}>
                <NativeSelect.Option value="">Choose a Markdown file…</NativeSelect.Option>
                {#each contextFiles as file (file.path)}
                  <NativeSelect.Option value={file.path}>{file.path}</NativeSelect.Option>
                {/each}
              </NativeSelect.Root>
            </div>
          {:else}
            <p class="text-muted-foreground text-xs">Create a Markdown context file to propose an edit.</p>
          {/if}
        {/if}
        <Label for="diagram-chat-message" class="sr-only">Message</Label>
        <Textarea
          id="diagram-chat-message"
          bind:ref={messageInput}
          bind:value={draft}
          onkeydown={handleMessageKeydown}
          rows={2}
          placeholder={mode === "context" ? "Describe the Markdown change…" : mode === "propose" ? "Describe the diagram change…" : "Ask about the diagram or its context…"}
          readonly={pending}
        />
        <div class="flex flex-wrap items-center justify-between gap-2">
          <ChatContextPicker {folders} {linked} selected={[...contextPaths, ...referencePaths]} {editTarget} disabled={pending || applying}
            onToggle={toggleContext} onPropose={proposeContext} />
          <Button type="submit" size="sm" class="ml-auto" disabled={loading || project.loading || Boolean(historyError) || pending || applying || checkingExample || !draft.trim() || (mode === "context" && !contextPaths.includes(editTarget))}>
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


<Dialog.Root open={Boolean(contextBlock)}
  onOpenChange={(open) => { if (!open && !blockLoading) contextBlock = undefined; }}>
  {#if contextBlock}
    <Dialog.Content escapeKeydownBehavior={blockLoading ? "ignore" : "close"}
      interactOutsideBehavior={blockLoading ? "ignore" : "close"} showCloseButton={!blockLoading}>
      <Dialog.Header>
        <Dialog.Title>Choose a context file</Dialog.Title>
        <Dialog.Description>The reply had no target file. Choose where to review this text as a replacement.</Dialog.Description>
      </Dialog.Header>
      <form class="grid gap-3" onsubmit={chooseContextTarget}>
        <div class="grid gap-2">
          <Label for="context-block-target">Markdown file</Label>
          <NativeSelect.Root id="context-block-target" class="w-full" bind:value={blockTarget} disabled={blockLoading}>
            <NativeSelect.Option value="">Choose a Markdown file…</NativeSelect.Option>
            {#each contextFiles as file (file.path)}
              <NativeSelect.Option value={file.path}>{file.path}</NativeSelect.Option>
            {/each}
          </NativeSelect.Root>
        </div>
        {#if blockError}<p class="text-destructive text-xs" role="alert">{blockError}</p>{/if}
        <Dialog.Footer>
          <Button type="button" variant="outline" onclick={() => (contextBlock = undefined)} disabled={blockLoading}>Cancel</Button>
          <Button type="submit" disabled={blockLoading || !blockTarget}>Review replacement</Button>
        </Dialog.Footer>
      </form>
    </Dialog.Content>
  {/if}
</Dialog.Root>

{#if contextReview}
  <ContextChangeReview original={contextReview.proposal.original} replacement={contextReview.proposal.replacement}
    onClose={() => (contextReview = undefined)}
    onApplied={() => {
      if (contextReview?.fromBlock) {
        contextReview.fromBlock.applied = true;
      } else if (contextReview) {
        contextReview.proposal.applied = true;
      }
      contextReview = undefined;
      applied = "Context updated.";
    }} />
{/if}
