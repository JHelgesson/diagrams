<script lang="ts">
  import { Button } from "$lib/components/ui/button";
  import { Label } from "$lib/components/ui/label";
  import * as NativeSelect from "$lib/components/ui/native-select";
  import { Spinner } from "$lib/components/ui/spinner";
  import type { SaveStatus } from "@/api/projects";
  import {
    cleanDiagramOverrides,
    configOptions,
    type DiagramConfigField,
    type DiagramConfigLevel,
    type DiagramConfigOverrides,
    type ResolvedDiagramConfig,
  } from "../diagram-config";
  import MermaidPreview from "./mermaid-preview.svelte";

  let {
    value = $bindable({}),
    resolved,
    saveStatus = "idle",
    saveError = "",
    onretry,
    showPreview = false,
    scope = "diagram",
  }: {
    value?: DiagramConfigOverrides;
    resolved: ResolvedDiagramConfig;
    saveStatus?: SaveStatus;
    saveError?: string;
    onretry?: () => void;
    showPreview?: boolean;
    scope?: "global" | "project" | "diagram";
  } = $props();

  const sample = `flowchart LR
  A[Client] --> B{Gateway}
  B -->|Allowed| C[(Service)]`;

  function ownValue(field: DiagramConfigField): string {
    const values: Record<DiagramConfigField, unknown> = {
      theme: value.common?.theme,
      fontFamily: value.common?.fontFamily,
      background: value.common?.background,
      look: value.types?.mermaid?.look,
      curve: value.types?.mermaid?.curve,
    };
    return values[field] === undefined ? "__inherit" : String(values[field]);
  }

  function update(field: DiagramConfigField, raw: string) {
    const next: DiagramConfigOverrides = {
      common: value.common ? { ...value.common } : undefined,
      types: value.types
        ? {
            ...value.types,
            mermaid: value.types.mermaid
              ? { ...value.types.mermaid }
              : undefined,
          }
        : undefined,
    };
    const inherited = raw === "__inherit";
    if (["theme", "fontFamily", "background"].includes(field)) {
      next.common ??= {};
      if (inherited) delete next.common[field as keyof typeof next.common];
      else Object.assign(next.common, { [field]: raw });
    } else {
      next.types ??= {};
      next.types.mermaid ??= {};
      const mermaidField = field as "look" | "curve";
      if (inherited) delete next.types.mermaid[mermaidField];
      else Object.assign(next.types.mermaid, { [mermaidField]: raw });
    }
    value = cleanDiagramOverrides(next);
  }

  const fields = [
    { key: "theme", label: "Theme", options: configOptions.theme },
    { key: "fontFamily", label: "Font", options: configOptions.fontFamily },
    { key: "background", label: "Background", options: configOptions.background },
    { key: "look", label: "Mermaid look", options: configOptions.look },
    { key: "curve", label: "Connection curve", options: configOptions.curve },
  ] as const;

  const defaultLabels: Record<DiagramConfigLevel, string> = {
    application: "App default",
    global: "Global default",
    project: "Project default",
    diagram: "Diagram setting",
  };
  let effectiveValues = $derived({
    ...resolved.common,
    ...resolved.types.mermaid,
  });
</script>

<div class="@container grid min-w-0 gap-3">
  <div class={["grid min-w-0 gap-4", showPreview && "@2xl:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)] @2xl:items-start"]}>
    <div class="grid min-w-0 content-start gap-3 @sm:grid-cols-2">
      {#each fields as field (field.key)}
        {@const selected = ownValue(field.key)}
        {@const source = defaultLabels[resolved.sources[field.key]]}
        {@const effectiveLabel = field.options.find(([key]) => key === effectiveValues[field.key])?.[1]}
        <div class="grid gap-1.5">
          <Label for={`diagram-config-${field.key}`}>{field.label}</Label>
          <NativeSelect.Root
            id={`diagram-config-${field.key}`}
            value={selected}
            class="w-full [&>select]:rounded-md"
            onchange={(event) => update(field.key, event.currentTarget.value)}
          >
            <NativeSelect.Option value="__inherit">
              {selected === "__inherit" && effectiveLabel ? `${source} · ${effectiveLabel}`
                : scope === "global" ? "Use app default" : "Use inherited value"}
            </NativeSelect.Option>
            {#each field.options as option (option[0])}
              <NativeSelect.Option value={option[0]}>{option[1]}</NativeSelect.Option>
            {/each}
          </NativeSelect.Root>
        </div>
      {/each}
    </div>

    {#if showPreview}
      <MermaidPreview source={sample} config={resolved} title="Sample diagram" compact />
    {/if}
  </div>

  <div class="flex flex-wrap items-center justify-between gap-2 text-xs empty:hidden" role="status">
    {#if saveStatus === "saving"}
      <span class="text-muted-foreground flex items-center gap-2">
        <Spinner class="size-3.5" /> Saving configuration
      </span>
    {:else if saveStatus === "error"}
      <span class="text-destructive">{saveError || "Diagram defaults could not be saved."}</span>
      <Button variant="destructive" size="xs" onclick={onretry}>Retry</Button>
    {:else if saveStatus === "saved"}
      <span class="text-muted-foreground">Configuration saved</span>
    {/if}
  </div>
</div>
