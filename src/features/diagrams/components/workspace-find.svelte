<script lang="ts">
  import FileIcon from "@lucide/svelte/icons/file";
  import BoxIcon from "@lucide/svelte/icons/box";
  import CodeIcon from "@lucide/svelte/icons/code";
  import CornerDownLeftIcon from "@lucide/svelte/icons/corner-down-left";
  import { tick } from "svelte";
  import * as Command from "$lib/components/ui/command";
  import * as Dialog from "$lib/components/ui/dialog";
  import type { TreeNode } from "@/api/projects";
  import type { FlowchartSource, SourceRange } from "../flowchart-source";

  let { open = $bindable(false), tree, source, index, actions, onFile, onNode, onCode }: {
    open?: boolean;
    tree: TreeNode[];
    source: string;
    index?: FlowchartSource;
    actions: { label: string; run: () => void }[];
    onFile: (node: TreeNode) => void;
    onNode: (id: string) => void;
    onCode: (range: SourceRange, source: string) => void;
  } = $props();

  let query = $state("");
  let term = $derived(query.trim().toLowerCase());

  let files = $derived.by(() => {
    const matches: TreeNode[] = [];
    function visit(nodes: TreeNode[]) {
      for (const node of nodes) {
        if (matches.length >= 8) return;
        if (node.kind === "folder") visit(node.children);
        else if (node.path.toLowerCase().includes(term)) matches.push(node);
      }
    }
    visit(tree);
    return matches;
  });

  let nodes = $derived.by(() => {
    if (!term || !index) return [];
    const matches: { id: string; label: string }[] = [];
    for (const [id, node] of index.nodes) {
      const label = node.label?.text ?? (node.definition
        ? source.slice(node.definition.from, node.definition.to)
        : id);
      if (id.toLowerCase().includes(term) || label.toLowerCase().includes(term)) matches.push({ id, label });
      if (matches.length >= 8) break;
    }
    return matches;
  });

  let lines = $derived.by(() => {
    const matches: { line: number; text: string; range: SourceRange }[] = [];
    if (!term) return matches;
    let offset = 0;
    for (const [index, rawLine] of source.split("\n").entries()) {
      if (matches.length >= 10) break;
      const column = rawLine.toLowerCase().indexOf(term);
      if (column >= 0) {
        matches.push({
          line: index + 1,
          text: rawLine.trim(),
          range: { from: offset + column, to: offset + Math.min(column + term.length, rawLine.length) },
        });
      }
      offset += rawLine.length + 1;
    }
    return matches;
  });

  let matchingActions = $derived(actions.filter(({ label }) => label.toLowerCase().includes(term)));

  async function select(run: () => void) {
    open = false;
    await tick();
    run();
  }
</script>

<Dialog.Root bind:open onOpenChange={(isOpen) => { if (!isOpen) query = ""; }}>
  <Dialog.Content class="top-[18%] translate-y-0 gap-0 overflow-hidden rounded-xl p-0 sm:max-w-xl" showCloseButton={false}>
    <Dialog.Header class="sr-only">
      <Dialog.Title>Find in workspace</Dialog.Title>
      <Dialog.Description>Search project files, flowchart nodes, Mermaid source and workspace commands.</Dialog.Description>
    </Dialog.Header>
    <Command.Root shouldFilter={false} loop>
      <Command.Input bind:value={query} aria-label="Find files, nodes or source" placeholder="Find files, nodes or source…" />
      <Command.List class="max-h-[55dvh]">
        {#if files.length === 0 && nodes.length === 0 && lines.length === 0 && matchingActions.length === 0}
          <p class="text-muted-foreground px-3 py-6 text-center text-sm">No matches found.</p>
        {/if}
        {#if nodes.length}
          <Command.Group heading="Flowchart nodes">
            {#each nodes as { id, label } (id)}
              <Command.Item value={`node:${id}`} onSelect={() => select(() => onNode(id))}>
                <BoxIcon class="text-primary" aria-hidden="true" />
                <span class="truncate">{label}</span>
                {#if label !== id}
                  <span class="text-muted-foreground truncate font-mono text-xs">{id}</span>
                {/if}
              </Command.Item>
            {/each}
          </Command.Group>
        {/if}
        {#if files.length}
          <Command.Group heading="Project files">
            {#each files as file (file.path)}
              <Command.Item value={`file:${file.path}`} onSelect={() => select(() => onFile(file))}>
                <FileIcon aria-hidden="true" /><span class="truncate font-mono text-xs">{file.path}</span>
              </Command.Item>
            {/each}
          </Command.Group>
        {/if}
        {#if lines.length}
          <Command.Group heading="Source">
            {#each lines as result (result.line)}
              <Command.Item value={`line:${result.line}`} onSelect={() => {
                const expected = source;
                void select(() => onCode(result.range, expected));
              }}>
                <CodeIcon aria-hidden="true" />
                <span class="text-muted-foreground shrink-0 font-mono text-xs">{result.line}</span>
                <span class="truncate font-mono text-xs">{result.text}</span>
              </Command.Item>
            {/each}
          </Command.Group>
        {/if}
        {#if matchingActions.length}
          <Command.Group heading="Commands">
            {#each matchingActions as action (action.label)}
              <Command.Item value={`action:${action.label}`} onSelect={() => select(action.run)}>
                <CornerDownLeftIcon aria-hidden="true" />{action.label}
              </Command.Item>
            {/each}
          </Command.Group>
        {/if}
      </Command.List>
      <div class="text-muted-foreground flex items-center justify-end gap-3 border-t px-3 py-2 text-xs">
        <span><kbd>↑↓</kbd> Navigate</span><span><kbd>↵</kbd> Open</span><span><kbd>Esc</kbd> Close</span>
      </div>
    </Command.Root>
  </Dialog.Content>
</Dialog.Root>
