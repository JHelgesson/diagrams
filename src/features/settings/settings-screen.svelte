<script lang="ts">
  import { resolve } from "$app/paths";
  import { onNavigate } from "$app/navigation";
  import ArrowLeftIcon from "@lucide/svelte/icons/arrow-left";
  import BotIcon from "@lucide/svelte/icons/bot";
  import RefreshCwIcon from "@lucide/svelte/icons/refresh-cw";
  import SaveIcon from "@lucide/svelte/icons/save";
  import SlidersHorizontalIcon from "@lucide/svelte/icons/sliders-horizontal";
  import { onMount } from "svelte";
  import { toast } from "svelte-sonner";
  import { Button } from "$lib/components/ui/button";
  import * as Card from "$lib/components/ui/card";
  import { Input } from "$lib/components/ui/input";
  import { Label } from "$lib/components/ui/label";
  import * as NativeSelect from "$lib/components/ui/native-select";
  import { readInterfaceFont, saveInterfaceFont, type InterfaceFont } from "$lib/interface-font";
  import { Spinner } from "$lib/components/ui/spinner";
  import { Switch } from "$lib/components/ui/switch";
  import { aiApi, settingsApi, type AiProvider, type AppSettings, type OllamaModel } from "@/api/settings";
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
  let loadingModels = $state(false);
  let saving = $state(false);
  let error = $state("");
  let connectionError = $state("");
  let diagramDefaults = $state<DiagramConfigOverrides>({});
  let diagramConfigLoaded = $state(false);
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
  }

  async function loadSettings() {
    loading = true;
    diagramConfigLoaded = false;
    error = "";
    try {
      const settings = await settingsApi.get();
      applyAiSettings(settings);
      diagramDefaults = settings.diagramDefaults;
      diagramAutosave.markSaved(diagramDefaults);
      diagramConfigLoaded = true;
      if (provider === "ollama" && ollamaEnabled) await refreshModels();
    } catch (cause) {
      error = errorMessage(cause);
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
    saving = true;
    error = "";
    try {
      await diagramAutosave.flush();
      const settings = await settingsApi.save({
        provider,
        ollama: {
          enabled: ollamaEnabled,
          model: selectedModel || null,
        },
        openAi: { ...openAi, model: openAi.model.trim() || null },
      }, openAiSelected ? (removeApiKey ? "" : apiKey.trim() || undefined) : undefined);
      applyAiSettings(settings);
      toast.success("Settings saved");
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
    if (diagramConfigLoaded) diagramAutosave.schedule(diagramDefaults);
  });
</script>

<main class="bg-muted/30 min-h-screen p-4 sm:p-8">
  <div class="mx-auto grid w-full max-w-3xl gap-5">
    <header class="flex items-center gap-3">
      <Button href={resolve("/")} variant="outline" size="icon-sm" aria-label="Back to projects">
        <ArrowLeftIcon />
      </Button>
      <div>
        <h1 class="text-lg font-semibold">Settings</h1>
      </div>
    </header>

    <Card.Root class="gap-3">
      <Card.Header>
        <Card.Title>Workspace</Card.Title>
      </Card.Header>
      <Card.Content class="flex flex-wrap items-center justify-between gap-2">
        <Label for="interface-font">Interface font</Label>
        <NativeSelect.Root id="interface-font" bind:value={interfaceFont} onchange={(event) => saveInterfaceFont(event.currentTarget.value === "mono" ? "mono" : "mixed")}>
          <NativeSelect.Option value="mixed">Geist + Fira Code</NativeSelect.Option>
          <NativeSelect.Option value="mono">Fira Code everywhere</NativeSelect.Option>
        </NativeSelect.Root>
      </Card.Content>
    </Card.Root>

    <Card.Root>
      <Card.Header>
        <div class="flex items-center gap-3">
          <div class="bg-primary/10 text-primary grid size-10 place-items-center rounded-2xl">
            <BotIcon class="size-5" />
          </div>
          <div>
            <Card.Title>AI provider</Card.Title>
            <Card.Description>Generate Mermaid source from a diagram description.</Card.Description>
          </div>
        </div>
      </Card.Header>

      <Card.Content class="grid gap-6">
        {#if loading}
          <div class="text-muted-foreground flex items-center gap-2 text-sm">
            <Spinner />
            Loading settings
          </div>
        {:else}
          <div class="grid gap-2">
            <Label for="ai-provider">Provider</Label>
            <NativeSelect.Root
              id="ai-provider"
              value={provider}
              disabled={saving}
              onchange={(event) => selectProvider(event.currentTarget.value as AiProvider)}
              class="w-full"
            >
              <NativeSelect.Option value="ollama">Ollama</NativeSelect.Option>
              <NativeSelect.Option value="openAiCompatible">OpenAI-compatible</NativeSelect.Option>
            </NativeSelect.Root>
          </div>

          <div class="flex items-center justify-between gap-4 rounded-3xl border p-4">
            <div>
              <Label for="ai-enabled">Enable AI generation</Label>
              <p class="text-muted-foreground mt-1 text-xs">
                Show AI generation when creating Mermaid diagrams.
              </p>
            </div>
            <Switch
              id="ai-enabled"
              checked={enabled}
              disabled={saving}
              onCheckedChange={toggleGeneration}
            />
          </div>

          {#if openAiSelected}
            <div class="grid gap-2">
              <Label for="open-ai-base-url">Base URL</Label>
              <Input id="open-ai-base-url" type="url" bind:value={openAi.baseUrl} disabled={saving}
                oninput={() => { removeApiKey = false; }}
                placeholder="https://api.openai.com/v1" />
              <p class="text-muted-foreground text-xs">Use the API root. Include <code>/v1</code> when the service requires it.</p>
            </div>
            <div class="grid gap-2">
              <Label for="open-ai-model">Model ID</Label>
              <Input id="open-ai-model" bind:value={openAi.model} disabled={saving} spellcheck={false} />
            </div>
            <div class="grid gap-2">
              <Label for="open-ai-api-key">API key (optional)</Label>
              <Input id="open-ai-api-key" type="password" bind:value={apiKey} disabled={saving || removeApiKey}
                autocomplete="new-password" placeholder={keyForCurrentUrl ? "Saved API key" : "Enter an API key"} />
              <p class="text-muted-foreground text-xs">The key is saved in this app's local settings. A remote endpoint receives your diagram description when you generate a diagram.</p>
              {#if keyForCurrentUrl}
                <Button type="button" size="sm" variant="ghost" class="justify-self-start" disabled={saving}
                  onclick={() => { removeApiKey = !removeApiKey; apiKey = ""; }}>
                  {removeApiKey ? "Keep saved API key" : "Remove saved API key"}
                </Button>
              {/if}
            </div>
          {:else}
          <div class="grid gap-2">
            <div class="flex items-center justify-between gap-3">
              <Label for="ollama-model">Local model</Label>
              <Button
                variant="ghost"
                size="xs"
                disabled={!enabled || loadingModels || saving}
                onclick={refreshModels}
              >
                <RefreshCwIcon class={loadingModels ? "animate-spin" : ""} />
                Refresh
              </Button>
            </div>
            <NativeSelect.Root
              id="ollama-model"
              bind:value={selectedModel}
              class="w-full"
              disabled={!enabled || loadingModels || saving}
              aria-label="Ollama model"
            >
              <NativeSelect.Option value="">
                {loadingModels ? "Loading models..." : "Select a model"}
              </NativeSelect.Option>
              {#each models as model (model.name)}
                <NativeSelect.Option value={model.name}>{model.name}</NativeSelect.Option>
              {/each}
            </NativeSelect.Root>
            {#if connectionError}
              <p class="text-destructive text-xs" role="alert">{connectionError}</p>
            {:else if enabled && !loadingModels}
              <p class="text-muted-foreground text-xs">
                Connected. {models.length} local {models.length === 1 ? "model" : "models"} available.
              </p>
            {/if}
          </div>
          {/if}
        {/if}

        {#if error}
          <p class="text-destructive text-xs" role="alert">{error}</p>
        {/if}
      </Card.Content>

      <Card.Footer class="justify-end border-t">
        <Button
          disabled={loading || saving || (enabled && missingModel)}
          onclick={saveSettings}
        >
          {#if saving}
            <Spinner />
          {:else}
            <SaveIcon />
          {/if}
          Save settings
        </Button>
      </Card.Footer>
    </Card.Root>

    <Card.Root>
      <Card.Header>
        <div class="flex items-center gap-3">
          <div class="bg-primary/10 text-primary grid size-10 place-items-center rounded-2xl">
            <SlidersHorizontalIcon class="size-5" />
          </div>
          <div>
            <Card.Title>Diagram defaults</Card.Title>
            <Card.Description>
              Global defaults inherited by every project and diagram.
            </Card.Description>
          </div>
        </div>
      </Card.Header>
      <Card.Content>
        {#if loading}
          <div class="text-muted-foreground flex items-center gap-2 text-sm">
            <Spinner /> Loading configuration
          </div>
        {:else if !diagramConfigLoaded}
          <div class="border-destructive/30 bg-destructive/5 grid gap-3 rounded-2xl border p-4">
            <p class="text-destructive text-xs">
              Diagram defaults could not be loaded. No changes will be saved.
            </p>
            <Button variant="outline" size="sm" onclick={loadSettings}>Retry</Button>
          </div>
        {:else}
          <DiagramConfigForm
            bind:value={diagramDefaults}
            resolved={resolvedDiagramConfig}
            saveStatus={diagramAutosave.status}
            saveError={diagramAutosave.error}
            onretry={diagramAutosave.retry}
            showPreview
          />
        {/if}
      </Card.Content>
    </Card.Root>
  </div>
</main>
