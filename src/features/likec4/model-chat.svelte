<script lang="ts">
  import { tick, untrack } from "svelte";
  import { Button } from "$lib/components/ui/button";
  import { Handle, Pane } from "$lib/components/ui/resizable";
  import { Textarea } from "$lib/components/ui/textarea";
  import MessageSquare from "@lucide/svelte/icons/message-square";
  import PencilLine from "@lucide/svelte/icons/pencil-line";
  import FileText from "@lucide/svelte/icons/file-text";
  import Send from "@lucide/svelte/icons/send";
  import X from "@lucide/svelte/icons/x";
  import Boxes from "@lucide/svelte/icons/boxes";
  import { getProjectFilesContext } from "@/features/projects/project-files-context";
  import { contextFolders } from "@/features/context/context-scope";
  import ChatContextPicker from "@/features/context/chat-context-picker.svelte";
  import RecoveredChats from "@/features/context/recovered-chats.svelte";
  import ChatAnswer from "@/features/context/chat-answer.svelte";
  import ContextChangeReview from "@/features/context/context-change-review.svelte";
  import { renderMarkdownPreview, parseContextResponse } from "@/features/diagrams/chat-markdown";
  import type { DiagramChatExchange } from "@/api/settings";
  import { errorMessage, type ContextDocument } from "@/api/projects";
  import type { ModelSession, Mode } from "./session.svelte";
  import { analyze, type Analysis, type Sources } from "./analysis";
  import { parseProposal, changedFiles, type Proposal } from "./proposals";
  import ModelReview from "./model-review.svelte";

  let {session, sources, activeFile, view, diagnostics, stacked, flush, onApplied}: {
    session: ModelSession; sources: Sources; activeFile: string; view: string; diagnostics: string; stacked: boolean;
    flush: () => Promise<boolean>; onApplied: (sources: Sources) => Promise<void>;
  } = $props();

  const project = getProjectFilesContext();
  const modes = [
    {id:"ask",label:"Ask",icon:MessageSquare},
    {id:"propose",label:"Edit model",icon:PencilLine},
    {id:"context",label:"Edit context",icon:FileText}
  ] as const;
  let folders = $derived(contextFolders(project.tree,session.config,project.contextRules));
  let contexts = $derived(folders.flatMap(folder => folder.files));
  let target = $derived(session.mode === "context" ? session.target : "");
  let selected = $derived(contexts.filter(f => f.path === target || (session.overrides[f.path] ?? f.included)).map(f => f.path));
  let linked = $derived(project.linkedContext({ path: session.config, view: view || undefined }));
  let referencePaths = $derived([...new Set(linked.map(reference => reference.document))]
    .filter(path => session.overrides[path] && !contexts.some(file => file.path === path)));
  let transcript = $state<HTMLDivElement>();
  let submitting = $state(false);
  let busy = $derived(!!session.pending || session.loading || submitting);
  let review = $state.raw<{proposal?: Proposal; turn?: DiagramChatExchange; validated?: Analysis}>();
  let contextReview = $state.raw<{original: ContextDocument; replacement: string}>();
  let modelName = $derived(session.config.split("/").at(-2) ?? session.project);

  function response(turn: DiagramChatExchange) {
    const referenceCount = turn.contextPaths?.length ?? 0;
    if (turn.contextTarget) {
      const parsed = parseContextResponse(turn.reply, turn.interrupted, referenceCount);
      const replacement = parsed.replacement ?? (parsed.examples.length === 1 ? parsed.examples[0] : undefined);
      if (replacement && !parsed.wrongTarget && !turn.interrupted) {
        const original = turn.contextTarget;
        return {html: parsed.html, context:{original,replacement: replacement + (original.source.endsWith("\n") ? "\n" : "")}};
      }
      return {html:renderMarkdownPreview(turn.reply, referenceCount),issue:"No complete Markdown replacement was returned. Request the entire file."};
    } else if (turn.mode === "propose") {
      try {
        const proposal = parseProposal(turn);
        return {html:renderMarkdownPreview(proposal.summary, referenceCount),proposal};
      } catch (cause) {
        return {html:renderMarkdownPreview(turn.reply, referenceCount),issue:errorMessage(cause)};
      }
    }
    return {html:renderMarkdownPreview(turn.reply, referenceCount),issue:turn.interrupted ? "This reply was interrupted." : undefined};
  }

  let turns = $derived(session.exchanges.map(turn => ({turn,...response(turn)})));
  let latest = $derived(turns.at(-1)?.proposal);
  let checked = $state.raw<Analysis>();
  $effect(() => {
    checked = undefined;
    if (!session.open || !latest?.paths.length) return;
    const controller = new AbortController();
    analyze(latest.after,controller.signal,latest.paths).then(result => {
      if (!controller.signal.aborted) checked = result;
    });
    return () => controller.abort();
  });
  $effect(() => {
    const current = session;
    if (current.open) untrack(() => void current.load());
  });
  $effect(() => {
    if (!transcript) return;
    turns.length;
    session.pending;
    void tick().then(() => { if (transcript) transcript.scrollTop = transcript.scrollHeight; });
  });

  function select(mode: Mode, path?: string) {
    session.mode = mode;
    if (mode === "context") session.target = path ?? selected[0] ?? contexts[0]?.path ?? "";
  }

  export function history() { review = {}; }

  async function send(fix?: {turn: DiagramChatExchange; issue: string}) {
    if (busy) return;
    const question = fix ? "Fix proposal" : session.draft.trim();
    if (!question || (!fix && session.mode === "context" && !selected.includes(target))) return;
    submitting = true;
    try {
      if (!await flush()) throw new Error("Save the current source before sending.");
      if (fix) select("propose");
      await session.send({
        question, activeFile, view, expected:sources, diagnostics,
        contextPaths:selected, referencePaths, contextTarget:target || undefined,
        repair: fix ? { proposal: fix.turn.reply, diagnostics: fix.issue } : undefined,
      });
    } catch (cause) { session.error = errorMessage(cause); }
    finally { submitting = false; }
  }
</script>

{#if session.open}
  <Handle withHandle aria-label="Resize model chat" aria-orientation={stacked ? "horizontal" : "vertical"}
    class="z-20 w-2 shrink-0 data-[direction=vertical]:h-2 [&>div]:bg-muted-foreground/45 hover:[&>div]:bg-primary" />
  <Pane order={2} defaultSize={stacked ? 45 : 30} minSize={stacked ? 35 : 22} maxSize={60} class="min-h-0 min-w-0">
    <aside class="workspace-surface flex h-full min-h-0 flex-col text-xs" aria-label="Model chat">
      <div class="surface-header flex h-10 shrink-0 items-center gap-2 border-b px-3">
        <Boxes class="text-primary size-4 shrink-0" />
        <strong class="truncate">{modelName}</strong>
        <span class="text-muted-foreground shrink-0" title={Object.keys(sources).join("\n")}>{Object.keys(sources).length} model files</span>
        <Button size="icon-xs" variant="ghost" class="ml-auto" aria-label="Close model chat" onclick={() => session.open = false}><X /></Button>
      </div>
      {#key session}
        <RecoveredChats threads={session.recovered} />
      {/key}
      <div class="min-h-0 flex-1 space-y-3 overflow-auto p-3" bind:this={transcript}>
        {#if !turns.length && !busy}
          <p class="text-muted-foreground leading-relaxed">Ask about the whole model or propose changes across files. The selected AI provider receives all model sources, the current file and view, selected Markdown and recent conversation.</p>
        {/if}
        {#each turns as item}
          <div class="border-primary/20 bg-primary/10 ml-auto w-fit max-w-[86%] rounded-2xl rounded-br-sm border px-3 py-2.5">
            <p class="text-muted-foreground mb-1 text-[0.65rem] font-semibold">You · {item.turn.contextTarget?.path ?? (item.turn.mode === "propose" ? "Edit model" : "Ask")}</p>
            <p class="leading-relaxed whitespace-pre-wrap wrap-anywhere">{item.turn.question}</p>
            {#if item.turn.contextPaths?.length}
              <p class="text-muted-foreground mt-1 truncate text-[0.65rem]" title={item.turn.contextPaths.join("\n")}>
                Context · {item.turn.contextPaths.length} {item.turn.contextPaths.length === 1 ? "file" : "files"}
              </p>
            {/if}
          </div>
          <div class="bg-muted/55 max-w-[95%] space-y-2 rounded-2xl rounded-bl-sm border px-3 py-2.5">
            <p class="text-muted-foreground text-[0.65rem] font-semibold">AI</p>
            <ChatAnswer html={item.html} paths={item.turn.contextPaths}
              class="prose prose-sm dark:prose-invert prose-pre:max-h-56 prose-pre:overflow-auto prose-h1:text-base prose-h2:text-sm prose-li:my-1 max-w-none overflow-x-auto text-xs leading-relaxed wrap-anywhere" />
            {#if item.context}
              {#if contexts.some(file => file.path === item.context?.original.path)}
                <Button variant="outline" size="sm" onclick={() => contextReview = item.context}>Review context change</Button>
              {:else}
                <p class="text-muted-foreground">This Markdown file is outside the current model context.</p>
              {/if}
            {:else if item.proposal?.paths.length}
              {@const proposal = item.proposal}
              {@const correction = proposal === latest ? checked?.correction : undefined}
              {@const proposed = correction?.sources ?? proposal.after}
              <div class="bg-background space-y-2 rounded-lg border p-2">
                <strong>Proposed model changes</strong>
                {#each changedFiles(proposal.before,proposed) as path}
                  <div class="flex items-center gap-2 font-mono text-[0.7rem]">
                    <span class="text-primary">{Object.hasOwn(proposal.before,path) ? "M" : "A"}</span><span class="truncate" title={path}>{path}</span>
                  </div>
                {/each}
                {#if correction}
                  <p class="text-muted-foreground wrap-anywhere">Adjusted IDs locally · {correction.identifiers.join(", ")}</p>
                {/if}
                {#if changedFiles(sources,proposed).length === 0}
                  <p class="text-primary">✓ Already applied</p>
                {:else}
                  {#if changedFiles(sources,proposal.before).length}
                    <p class="text-muted-foreground">Based on an earlier model</p>
                  {:else if proposal === latest}
                    {#if checked?.error}
                      <p class="text-destructive wrap-anywhere">{checked.error}</p>
                    {:else if checked?.data}
                      <p class="text-primary">✓ Model validation passed</p>
                    {:else}
                      <p class="text-muted-foreground" role="status">Validating model…</p>
                    {/if}
                  {/if}
                  <div class="flex flex-wrap gap-1">
                    <Button size="sm" disabled={busy} onclick={() => review = {proposal,turn:item.turn,validated:proposal === latest ? checked : undefined}}>Review changes</Button>
                    {#if proposal === latest && checked?.error && !changedFiles(sources,proposal.before).length}
                      {@const report = checked.diagnostics || checked.error}
                      <Button variant="outline" size="sm" disabled={busy} onclick={() => send({turn:item.turn,issue:report})}>Ask AI to fix</Button>
                    {/if}
                  </div>
                {/if}
              </div>
            {:else if item.issue}
              <p class="text-destructive">{item.issue}</p>
              {#if item.turn.mode === "propose" && !item.turn.contextTarget}
                <Button variant="outline" size="sm" disabled={busy} onclick={() => send({turn:item.turn,issue:item.issue!})}>Ask AI to fix</Button>
              {/if}
            {/if}
          </div>
        {/each}
        {#if session.pending}
          <p class="bg-primary/10 ml-auto w-fit max-w-[86%] rounded-xl p-3 wrap-anywhere">{session.pending}</p>
          <p role="status" class="text-muted-foreground">Reading the model…</p>
        {/if}
      </div>
      <form class="surface-header grid max-h-[75%] shrink-0 gap-2 overflow-auto border-t p-3" onsubmit={event => {event.preventDefault(); void send();}}>
        {#if session.error}<p role="alert" class="text-destructive">{session.error}</p>{/if}
        <div class="bg-muted flex w-fit flex-wrap gap-0.5 rounded-lg p-1">
          {#each modes as mode}
            <button type="button" disabled={busy} aria-pressed={session.mode === mode.id} onclick={() => select(mode.id)}
              class="text-muted-foreground hover:text-foreground aria-pressed:bg-background aria-pressed:text-primary flex items-center gap-1.5 rounded-md px-2 py-1.5 text-xs font-medium aria-pressed:shadow-sm">
              <mode.icon class="size-3.5" />{mode.label}
            </button>
          {/each}
        </div>
        {#if session.mode === "context"}
          {#if contexts.length}
            <select aria-label="Markdown file to edit" class="bg-muted w-full rounded-md p-2" bind:value={session.target} disabled={busy}>
              {#each contexts as file}<option value={file.path}>{file.path}</option>{/each}
            </select>
          {:else}
            <p>Add a Markdown context file in a parent folder first.</p>
          {/if}
        {/if}
        <Textarea class="min-h-16 field-sizing-fixed resize-none" aria-label="Model message" disabled={busy}
          placeholder={session.mode === "context" ? "Describe the Markdown change…" : session.mode === "ask" ? "Ask about the model…" : "Describe a model change…"}
          bind:value={session.draft} onkeydown={event => {
            if (event.key === "Enter" && !event.shiftKey && !event.isComposing) {
              event.preventDefault();
              event.currentTarget.form?.requestSubmit();
            }
          }} />
        <div class="flex flex-wrap items-center justify-between gap-2">
          <ChatContextPicker {folders} {linked} selected={[...selected, ...referencePaths]} editTarget={target} disabled={busy}
            onToggle={(path,value) => session.overrides[path] = value} onPropose={path => select("context",path)} />
          <Button type="submit" size="sm" disabled={busy || !session.draft.trim() || (session.mode === "context" && !selected.includes(target))}><Send />Send</Button>
        </div>
      </form>
    </aside>
  </Pane>
{/if}

{#if review}
  <ModelReview {session} {sources} {flush} {onApplied} proposal={review.proposal}
    validated={review.validated} activeView={view} onClose={() => review = undefined}
    onFix={issue => {
      const turn = review?.turn;
      review = undefined;
      if (turn) void send({turn,issue});
    }} />
{/if}
{#if contextReview}
  <ContextChangeReview {...contextReview} onClose={() => contextReview = undefined} onApplied={() => contextReview = undefined}/>
{/if}
