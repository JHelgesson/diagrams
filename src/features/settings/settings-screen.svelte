<script lang="ts">
  import { resolve } from "$app/paths";
  import { page } from "$app/state";
  import { onNavigate } from "$app/navigation";
  import ArrowLeftIcon from "@lucide/svelte/icons/arrow-left";
  import BotIcon from "@lucide/svelte/icons/bot";
  import MonitorIcon from "@lucide/svelte/icons/monitor";
  import NetworkIcon from "@lucide/svelte/icons/network";
  import ServerIcon from "@lucide/svelte/icons/server";
  import CloudIcon from "@lucide/svelte/icons/cloud";
  import CheckIcon from "@lucide/svelte/icons/check";
  import RefreshCwIcon from "@lucide/svelte/icons/refresh-cw";
  import SaveIcon from "@lucide/svelte/icons/save";
  import * as Tabs from "$lib/components/ui/tabs";
  import { diagramHref } from "@/features/diagrams/diagram-types";
  import { onMount } from "svelte";
  import { toast } from "svelte-sonner";
  import { Button } from "$lib/components/ui/button";
  import { Input } from "$lib/components/ui/input";
  import { Label } from "$lib/components/ui/label";
  import * as NativeSelect from "$lib/components/ui/native-select";
  import { readInterfaceFont, saveInterfaceFont, type InterfaceFont } from "$lib/interface-font";
  import { Spinner } from "$lib/components/ui/spinner";
  import { Switch } from "$lib/components/ui/switch";
  import { aiApi, settingsApi, type AiProvider, type AiSettings, type AppSettings, type OllamaModel } from "@/api/settings";
  import { errorMessage } from "@/api/projects";
  import DiagramConfigForm from "@/features/diagrams/components/diagram-config-form.svelte";
  import { ConfigAutosave } from "@/features/diagrams/config-autosave.svelte";
  import {
    resolveDiagramConfig,
    type DiagramConfigOverrides,
  } from "@/features/diagrams/diagram-config";

  let interfaceFont = $state<InterfaceFont>("mixed");
  let provider = $state<AiProvider>("ollama");
  let ollamaEnabled = $state(false);
  let selectedModel = $state("");
  let openAi = $state({ enabled: false, baseUrl: "", model: "" });
  let apiKey = $state("");
  let removeApiKey = $state(false);
  let savedKeyUrl = $state("");
  let enabled = $derived(provider === "ollama" ? ollamaEnabled : openAi.enabled);
  let openAiSelected = $derived(provider === "openAiCompatible");
  let keyForCurrentUrl = $derived(Boolean(savedKeyUrl && openAi.baseUrl.trim().replace(/\/+$/, "") === savedKeyUrl));
  let missingModel = $derived(openAiSelected
    ? !openAi.baseUrl.trim() || !openAi.model.trim()
    : !selectedModel);
  let models = $state<OllamaModel[]>([]);
  let loading = $state(true);
  let loadError = $state("");
  let savedAiSettings = $state<string>();
  let loadingModels = $state(false);
  let saving = $state(false);
  let error = $state("");
  let connectionError = $state("");
  let diagramDefaults = $state<DiagramConfigOverrides>({});
  let aiSettings = $derived({
    provider,
    ollama: { enabled: ollamaEnabled, model: selectedModel || null },
    openAi: { ...openAi, model: openAi.model.trim() || null },
  } satisfies AiSettings);
  let hasAiChanges = $derived(savedAiSettings !== JSON.stringify(aiSettings)
    || (openAiSelected && Boolean(removeApiKey || apiKey.trim())));
  let returnProject = $derived(page.url.searchParams.get("project"));
  let returnFile = $derived(page.url.searchParams.get("file"));
  let backHref = $derived(returnProject
    ? (returnFile ? diagramHref(returnProject, returnFile) : resolve("/projects/[project]", { project: returnProject }))
    : resolve("/"));
  let resolvedDiagramConfig = $derived(resolveDiagramConfig(diagramDefaults));
  const diagramAutosave = new ConfigAutosave<DiagramConfigOverrides>((value) =>
    settingsApi.saveDiagramDefaults(value),
  );

  onMount(() => {
    interfaceFont = readInterfaceFont();
    void loadSettings();
  });
  onNavigate(async () => {
    await diagramAutosave.flush();
  });

  function applyAiSettings(settings: AppSettings) {
    provider = settings.provider;
    ollamaEnabled = settings.ollama.enabled;
    selectedModel = settings.ollama.model ?? "";
    openAi = { ...settings.openAi, model: settings.openAi.model ?? "" };
    savedKeyUrl = settings.hasOpenAiApiKey ? settings.openAi.baseUrl : "";
    apiKey = "";
    removeApiKey = false;
    savedAiSettings = JSON.stringify(aiSettings);
  }

  async function loadSettings() {
    loading = true;
    loadError = "";
    error = "";
    try {
      const settings = await settingsApi.get();
      applyAiSettings(settings);
      diagramDefaults = settings.diagramDefaults;
      diagramAutosave.markSaved(diagramDefaults);
      if (provider === "ollama" && ollamaEnabled) void refreshModels();
    } catch (cause) {
      loadError = errorMessage(cause);
    } finally {
      loading = false;
    }
  }

  async function refreshModels() {
    loadingModels = true;
    connectionError = "";
    try {
      models = await aiApi.listModels();
      if (
        selectedModel &&
        !models.some((model) => model.name === selectedModel)
      ) {
        models = [{ name: selectedModel }, ...models];
      }
    } catch (cause) {
      models = selectedModel ? [{ name: selectedModel }] : [];
      connectionError = errorMessage(cause);
    } finally {
      loadingModels = false;
    }
  }

  async function saveSettings() {
    if (loading || loadError || saving || !hasAiChanges || (enabled && missingModel)) return;
    saving = true;
    error = "";
    try {
      const settings = await settingsApi.save(aiSettings,
        openAiSelected ? (removeApiKey ? "" : apiKey.trim() || undefined) : undefined);
      applyAiSettings(settings);
      toast.success("AI settings saved");
    } catch (cause) {
      error = errorMessage(cause);
    } finally {
      saving = false;
    }
  }

  async function selectProvider(nextProvider: AiProvider) {
    provider = nextProvider;
    error = "";
    if (provider === "ollama" && ollamaEnabled && models.length === 0) await refreshModels();
  }

  async function toggleGeneration(nextEnabled: boolean) {
    if (openAiSelected) {
      openAi.enabled = nextEnabled;
    } else {
      ollamaEnabled = nextEnabled;
      if (ollamaEnabled && models.length === 0) await refreshModels();
    }
  }

  $effect(() => {
    if (!loading && !loadError) diagramAutosave.schedule(diagramDefaults);
  });
</script>

{#snippet loadState()}
  <div class="bg-card rounded-lg border p-5">
    {#if loading}
      <p class="text-muted-foreground flex items-center gap-2 text-sm" role="status"><Spinner /> Loading settings…</p>
    {:else}
      <div class="flex flex-wrap items-center justify-between gap-3">
        <p class="text-destructive text-sm" role="alert">{loadError}</p>
        <Button variant="outline" size="sm" onclick={loadSettings}>Try again</Button>
      </div>
    {/if}
  </div>
{/snippet}

<main class="bg-sidebar min-h-svh">
  <header class="bg-background border-b">
    <div class="mx-auto flex h-12 max-w-4xl items-center px-4 sm:px-7">
      <Button href={backHref} variant="ghost" size="sm" class="-ml-2 min-w-0 rounded-md">
        <ArrowLeftIcon aria-hidden="true" />
        <span class="truncate">{returnProject || "Projects"}</span>
      </Button>
    </div>
  </header>

  <div class="mx-auto max-w-4xl px-4 py-6 sm:px-7 sm:py-8">
    <h1 class="text-2xl font-semibold tracking-tight sm:text-3xl">Settings</h1>

    <Tabs.Root value="ai" class="mt-4 gap-5">
      <Tabs.List variant="line" aria-label="Settings sections"
        class="border-border h-auto! w-full justify-start gap-1 border-b p-0 pb-1 sm:gap-2">
        <Tabs.Trigger value="ai" class="settings-tab">
          <BotIcon aria-hidden="true" /> AI &amp; models
        </Tabs.Trigger>
        <Tabs.Trigger value="interface" class="settings-tab">
          <MonitorIcon aria-hidden="true" /> Interface
        </Tabs.Trigger>
        <Tabs.Trigger value="diagrams" class="settings-tab">
          <NetworkIcon aria-hidden="true" /> Diagram defaults
        </Tabs.Trigger>
      </Tabs.List>

      <Tabs.Content value="ai">
        {#if loading || loadError}
          {@render loadState()}
        {:else}
          <form class="bg-card overflow-hidden rounded-lg border" onsubmit={event => { event.preventDefault(); void saveSettings(); }}>
            <div class="grid gap-5 p-4 sm:p-5">
              <fieldset disabled={saving} class="min-w-0">
                <legend class="mb-2 text-sm font-semibold">Provider</legend>
                <div class="grid gap-2 sm:grid-cols-2">
                  <label class="provider-option">
                    <input type="radio" name="ai-provider" value="ollama" checked={!openAiSelected}
                      onchange={() => selectProvider("ollama")} />
                    <ServerIcon class="size-4 shrink-0" aria-hidden="true" />
                    <span class="min-w-0">
                      <span class="block font-medium">Ollama</span>
                      <span class="text-muted-foreground block text-xs">Models running on this computer</span>
                    </span>
                  </label>
                  <label class="provider-option">
                    <input type="radio" name="ai-provider" value="openAiCompatible" checked={openAiSelected}
                      onchange={() => selectProvider("openAiCompatible")} />
                    <CloudIcon class="size-4 shrink-0" aria-hidden="true" />
                    <span class="min-w-0">
                      <span class="block font-medium">OpenAI-compatible</span>
                      <span class="text-muted-foreground block text-xs">Connect to a provider by API URL</span>
                    </span>
                  </label>
                </div>
              </fieldset>

              <div class="flex items-center justify-between gap-4 border-y py-3.5">
                <div>
                  <Label for="ai-enabled" class="font-semibold">Enable AI</Label>
                  <p class="text-muted-foreground mt-1 text-xs">Use chat and generate Mermaid diagrams from a description.</p>
                </div>
                <Switch id="ai-enabled" checked={enabled} disabled={saving} onCheckedChange={toggleGeneration} />
              </div>

              {#if openAiSelected}
                <div class="grid gap-4 sm:grid-cols-2">
                  <div class="grid min-w-0 gap-1.5">
                    <Label for="open-ai-base-url">Base URL</Label>
                    <Input id="open-ai-base-url" type="url" bind:value={openAi.baseUrl} disabled={saving}
                      oninput={() => { removeApiKey = false; }} spellcheck={false} aria-describedby="base-url-help"
                      class="rounded-md font-mono" placeholder="https://api.openai.com/v1" />
                    <p id="base-url-help" class="text-muted-foreground text-xs">Include <code>/v1</code> if your provider requires it.</p>
                  </div>
                  <div class="grid min-w-0 content-start gap-1.5">
                    <Label for="open-ai-model">Model ID</Label>
                    <Input id="open-ai-model" bind:value={openAi.model} disabled={saving} spellcheck={false} class="rounded-md font-mono" />
                  </div>
                </div>
                <div class="grid max-w-md gap-1.5">
                  <Label for="open-ai-api-key">API key <span class="text-muted-foreground font-normal">(optional)</span></Label>
                  <Input id="open-ai-api-key" type="password" bind:value={apiKey} disabled={saving || removeApiKey}
                    autocomplete="new-password" class="rounded-md font-mono"
                    placeholder={keyForCurrentUrl && !removeApiKey ? "Saved API key" : "Enter an API key"} />
                  <div class="flex flex-wrap items-center gap-x-3 gap-y-1">
                    <span class="text-muted-foreground text-xs">
                      {removeApiKey ? "The key will be removed when you save." : "Stored in this app’s local settings."}
                    </span>
                    {#if keyForCurrentUrl}
                      <Button type="button" size="xs" variant="ghost" disabled={saving} class="-ml-1 rounded-md"
                        onclick={() => { removeApiKey = !removeApiKey; apiKey = ""; }}>
                        {removeApiKey ? "Keep saved key" : "Remove saved key"}
                      </Button>
                    {/if}
                  </div>
                </div>
              {:else}
                <div class="grid max-w-md gap-1.5">
                  <div class="flex items-center justify-between gap-3">
                    <Label for="ollama-model">Local model</Label>
                    <Button type="button" variant="ghost" size="xs" class="rounded-md"
                      disabled={loadingModels || saving} onclick={refreshModels} aria-label="Refresh Ollama models">
                      <RefreshCwIcon class={loadingModels ? "animate-spin" : ""} aria-hidden="true" /> Refresh models
                    </Button>
                  </div>
                  <NativeSelect.Root id="ollama-model" bind:value={selectedModel} class="w-full [&>select]:rounded-md"
                    disabled={loadingModels || saving}>
                    <NativeSelect.Option value="">
                      {loadingModels ? "Loading models…" : "Select a model"}
                    </NativeSelect.Option>
                    {#each models as model (model.name)}
                      <NativeSelect.Option value={model.name}>{model.name}</NativeSelect.Option>
                    {/each}
                  </NativeSelect.Root>
                  {#if connectionError}
                    <p class="text-destructive text-xs" role="alert">{connectionError}</p>
                  {:else if !loadingModels && models.length === 0}
                    <p class="text-muted-foreground text-xs">Start Ollama, then refresh to list installed models.</p>
                  {/if}
                </div>
              {/if}

              {#if error}
                <p class="text-destructive text-sm" role="alert">{error}</p>
              {/if}
            </div>
            <div class="bg-muted/25 flex flex-wrap items-center justify-between gap-3 border-t px-4 py-3 sm:px-5">
              <span class="text-muted-foreground flex items-center gap-1.5 text-xs" role="status">
                {#if enabled && missingModel}
                  {openAiSelected ? "Enter the base URL and model ID." : "Select a local model."}
                {:else if hasAiChanges}
                  Unsaved AI settings
                {:else}
                  <CheckIcon class="size-3.5" aria-hidden="true" /> Saved
                {/if}
              </span>
              <Button type="submit" class="ml-auto rounded-md"
                disabled={saving || !hasAiChanges || (enabled && missingModel)}>
                {#if saving}<Spinner />{:else}<SaveIcon aria-hidden="true" />{/if}
                {saving ? "Saving…" : "Save AI settings"}
              </Button>
            </div>
          </form>
        {/if}
      </Tabs.Content>

      <Tabs.Content value="interface">
        <fieldset class="bg-card grid gap-3 rounded-lg border p-4 sm:p-5">
          <legend class="sr-only">Interface font</legend>
          <div>
            <h2 class="font-semibold">Interface font</h2>
            <p class="text-muted-foreground mt-1 text-xs">Changes apply immediately to menus and editors.</p>
          </div>
          <div class="grid gap-2 sm:grid-cols-2">
            {#each [{ value: "mixed", title: "Geist + Fira Code", description: "Geist in the interface, Fira Code in editors" }, { value: "mono", title: "Fira Code", description: "Monospace throughout the workspace" }] as option (option.value)}
              <label class="provider-option">
                <input type="radio" name="interface-font" value={option.value} checked={interfaceFont === option.value}
                  onchange={() => {
                    interfaceFont = option.value === "mono" ? "mono" : "mixed";
                    saveInterfaceFont(interfaceFont);
                  }} />
                <span class="min-w-0">
                  <span class={["block font-medium", option.value === "mono" ? "font-mono" : "font-sans"]}>{option.title}</span>
                  <span class="text-muted-foreground block text-xs">{option.description}</span>
                </span>
              </label>
            {/each}
          </div>
        </fieldset>
      </Tabs.Content>

      <Tabs.Content value="diagrams">
        {#if loading || loadError}
          {@render loadState()}
        {:else}
          <section aria-label="Diagram defaults" class="bg-card grid gap-4 rounded-lg border p-4 sm:p-5">
            <p class="text-muted-foreground text-sm">These defaults apply to all projects and save automatically. Projects and individual diagrams can override them.</p>
            <DiagramConfigForm bind:value={diagramDefaults} resolved={resolvedDiagramConfig}
              saveStatus={diagramAutosave.status} saveError={diagramAutosave.error}
              onretry={diagramAutosave.retry} showPreview scope="global" />
          </section>
        {/if}
      </Tabs.Content>
    </Tabs.Root>
  </div>
</main>

<style>
  :global(.settings-tab[data-slot="tabs-trigger"]) {
    width: auto;
    height: 2rem;
    flex: 0 1 auto;
    padding-inline: 0.5rem;
    font-size: 0.8125rem;
  }

  .provider-option {
    display: flex;
    align-items: center;
    gap: 0.625rem;
    min-width: 0;
    padding: 0.625rem 0.75rem;
    border: 1px solid var(--border);
    border-radius: 0.5rem;
    background: var(--background);
    cursor: pointer;
  }

  .provider-option:hover {
    background: var(--muted);
  }

  .provider-option:has(input:checked) {
    border-color: color-mix(in oklch, var(--primary) 55%, var(--border));
    background: color-mix(in oklch, var(--primary) 8%, var(--background));
  }

  .provider-option input {
    flex-shrink: 0;
    color: var(--primary);
  }
</style>
