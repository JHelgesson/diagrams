<script lang="ts">
  import { Button } from "$lib/components/ui/button";
  import * as Card from "$lib/components/ui/card";
  import * as Dialog from "$lib/components/ui/dialog";
  import { Input } from "$lib/components/ui/input";
  import { Label } from "$lib/components/ui/label";
  import { NativeSelect } from "$lib/components/ui/native-select";
  import { Spinner } from "$lib/components/ui/spinner";
  import { Textarea } from "$lib/components/ui/textarea";
  import type { NewEntryKind } from "../entry-dialog-state.svelte";
  import type { EntryKind } from "@/api/projects";
  import MermaidPreview from "@/features/diagrams/components/mermaid-preview.svelte";
  import { resolveDiagramConfig } from "@/features/diagrams/diagram-config";
  import { defaultDiagramExtension, drawingExtension } from "@/features/diagrams/diagram-types";
  import { mermaidTemplateGroups } from "@/features/diagrams/mermaid-templates";

  let {
    open = $bindable(false),
    mode,
    kind,
    creation,
    folder,
    initialName = "",
    busy = false,
    error = "",
    status = "",
    aiEnabled = false,
    onsubmit,
  }: {
    open: boolean;
    mode: "create" | "rename";
    kind: EntryKind;
    creation?: NewEntryKind;
    folder: string;
    initialName?: string;
    busy?: boolean;
    error?: string;
    status?: string;
    aiEnabled?: boolean;
    onsubmit: (name: string, description: string, initialSource?: string) => void;
  } = $props();

  let name = $state("");
  let description = $state("");
  let template = $state("");
  let creatingDiagram = $derived(creation === "file");
  let drawing = $derived(creation === "drawing");
  let model = $derived(creation === "model");
  let source = $derived(creation === "source");
  const templates = mermaidTemplateGroups.flatMap(({ templates }) => templates);
  const previewConfig = resolveDiagramConfig();
  let starter = $derived(templates.find(({ label }) => label === template));

  $effect(() => {
    if (open) {
      name = initialName;
      description = "";
      template = "";
    }
  });

  function submit(event: SubmitEvent) {
    event.preventDefault();
    const nextName = name.trim();
    if (!busy && nextName) {
      onsubmit(nextName, creatingDiagram ? description.trim() : "", creatingDiagram ? starter?.source : undefined);
    }
  }
</script>

<Dialog.Root bind:open>
  <Dialog.Content class={creatingDiagram ? "max-h-[calc(100dvh-2rem)] overflow-y-auto sm:max-w-[min(48rem,calc(100%-2rem))]" : undefined}
    escapeKeydownBehavior={busy ? "ignore" : "close"} interactOutsideBehavior={busy ? "ignore" : "close"} showCloseButton={!busy}>
    <Dialog.Header>
      <Dialog.Title>
        {model ? "New LikeC4 model" : source ? "New LikeC4 source" : drawing ? "New Excalidraw drawing" : creatingDiagram ? "New diagram" : `${mode === "create" ? "Create" : "Rename"} ${kind}`}
      </Dialog.Title>
      <Dialog.Description>
        {#if model}
          Create a separate model folder in <strong>{folder}</strong> with a specification, a model and two starter views.
        {:else if source}
          Add a .c4 file in <strong>{folder}</strong> to the current model.
        {:else}
        {drawing ? "Create a blank canvas. Changes are saved automatically in the .excalidraw file." : kind === "file"
          ? creatingDiagram ? `Diagram files use the ${defaultDiagramExtension} extension.` : "Keep the file extension when changing its name."
          : "Folders can contain diagrams, Markdown files and other folders."}
        {/if}
      </Dialog.Description>
    </Dialog.Header>

    <form class="grid gap-4" onsubmit={submit}>
      <div class={["grid gap-4", creatingDiagram && "sm:grid-cols-2"]}>
        <div class="grid min-w-0 content-start gap-4">
          <Input
            bind:value={name}
            aria-label={`${kind} name`}
            placeholder={model ? "Architecture" : source ? "services.c4" : drawing ? `sketch${drawingExtension}` : kind === "file" ? `diagram${defaultDiagramExtension}` : "Folder name"}
            disabled={busy}
            autofocus
          />
          {#if creatingDiagram}
            <div class="grid gap-2">
              <Label for="diagram-template">Starter template</Label>
              <NativeSelect id="diagram-template" class="w-full" bind:value={template} disabled={busy}>
                <option value="">Blank diagram</option>
                {#each mermaidTemplateGroups as group (group.label)}
                  <optgroup label={group.label}>
                    {#each group.templates as item (item.label)}
                      <option value={item.label}>{item.label}</option>
                    {/each}
                  </optgroup>
                {/each}
              </NativeSelect>
            </div>
            {#if aiEnabled}
              <div class="grid gap-2">
                <Label for="diagram-description">Describe the diagram (optional)</Label>
                <Textarea
                  id="diagram-description"
                  class="field-sizing-fixed min-h-32 max-h-56"
                  bind:value={description}
                  placeholder="For example: Show how a visitor books and confirms an appointment."
                  rows={6}
                  disabled={busy}
                />
                <p class="text-muted-foreground text-xs">
                  {starter ? "AI uses your description and the starter template." : "AI generates the initial Mermaid source from your description."}
                </p>
              </div>
            {/if}
          {/if}
        </div>
        {#if creatingDiagram}
          <div class="min-h-64 min-w-0">
            {#if starter}
              {#key starter.label}
                <MermaidPreview source={starter.source} config={previewConfig} title="Template preview"
                  editorHidden={true} onToggleEditor={() => {}} compact />
              {/key}
            {:else}
              <Card.Root class="h-full min-h-56 gap-0 py-0 shadow-sm">
                <Card.Header class="border-b px-4 py-4 sm:px-5">
                  <Card.Title class="text-sm">Template preview</Card.Title>
                </Card.Header>
                <Card.Content class="bg-muted/20 grid flex-1 place-items-center px-4 py-6 text-center">
                  <p class="text-muted-foreground text-xs">Select a template to preview the diagram.</p>
                </Card.Content>
              </Card.Root>
            {/if}
          </div>
        {/if}
      </div>
      {#if error}
        <p class="text-destructive text-xs" role="alert">{error}</p>
      {/if}
      {#if busy && status}
        <p class="text-muted-foreground flex items-center gap-2 text-xs" role="status">
          <Spinner class="size-3" />
          {status}
        </p>
      {/if}
      <Dialog.Footer>
        <Button variant="outline" onclick={() => (open = false)} disabled={busy}>
          Cancel
        </Button>
        <Button type="submit" disabled={busy || !name.trim()}>
          {#if busy}
            <Spinner />
          {/if}
          {busy && status ? status.replace("...", "") : mode === "create" ? "Create" : "Rename"}
        </Button>
      </Dialog.Footer>
    </form>
  </Dialog.Content>
</Dialog.Root>
