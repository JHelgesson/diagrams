<script lang="ts">
  import { onMount } from "svelte";
  import { Button } from "$lib/components/ui/button";
  import * as Dialog from "$lib/components/ui/dialog";
  import { Input } from "$lib/components/ui/input";
  import { Label } from "$lib/components/ui/label";
  import { NativeSelect } from "$lib/components/ui/native-select";
  import { errorMessage, projectsApi } from "@/api/projects";
  import { getProjectFilesContext } from "@/features/projects/project-files-context";
  import { containingModel, modelRoot, modelSources } from "./files";
  import { analyze, type Analysis, type Sources } from "./analysis";

  let { folder }: { folder: string } = $props();
  const project = getProjectFilesContext();
  const controller = new AbortController();
  let model = $state.raw<Analysis>();
  let sources: Sources;
  let prefix = "";
  let name = $state("");
  let type = $state<"overview" | "scoped" | "c3">("overview");
  let element = $state("");
  let saving = $state(false);
  let error = $state("");
  let services = $derived(model?.elements?.filter(item => item.kind === "service") ?? []);
  let available = $derived(type === "c3" ? services : model?.elements ?? []);
  let selected = $derived(available.find(item => item.id === element) ?? available[0]);
  let suggestedId = $derived(type === "c3" && selected ? "c3-" + selected.id.replaceAll(".", "-") : "");
  let id = $derived(name.trim().replace(/\.c4$/i, "") || suggestedId);
  let scope = $derived(type === "overview" ? "" : selected?.id);
  let source = $derived.by(() => {
    if (!id || scope === undefined) return "";
    const header = scope ? `view ${id} of ${scope}` : `view ${id}`;
    const label = selected?.label || selected?.id || id;
    const title = type === "c3" ? "C3 · " + label.replace(/\s+/g, " ").trim() : id;
    return [
      "views {",
      "  " + header + " {",
      "    title " + JSON.stringify(title),
      ...(type === "c3" ? ["    order 3"] : []),
      "    include *",
      ...(type === "c3" ? ["    autoLayout TopBottom"] : []),
      "  }",
      "}",
      "",
    ].join("\n");
  });

  onMount(() => {
    void load();
    return () => controller.abort();
  });

  async function load() {
    try {
      const file = containingModel(project.tree,folder);
      if (!file || !await project.flushWorkspace()) throw new Error("Save the current document before adding a view.");
      const files = await projectsApi.readLikeC4Model(project.projectName,file.path);
      sources = modelSources(files,file.path,files.find(f => f.path === file.path)!.source);
      prefix = folder.slice(modelRoot(files).length).replace(/^\//, "");
      if (prefix) prefix += "/";
      model = await analyze(sources,controller.signal);
      error = model.error ?? "";
    } catch (cause) { error = errorMessage(cause); }
  }

  async function create(event: SubmitEvent) {
    event.preventDefault();
    if (saving || !model?.data || !source) return;
    if (!/^[a-zA-Z_][\w-]*$/.test(id)) { error = "Use an identifier such as serviceOverview."; return; }
    const file = prefix + id + ".c4";
    if (Object.hasOwn(sources,file) || model.views?.some(v => v.id === id)) { error = "This view ID or file already exists."; return; }
    saving = true;
    try {
      const result = await analyze({...sources,[file]:source},controller.signal);
      if (result.error) { error = result.error; return; }
      await project.createView(folder,id,source);
    } catch (cause) { error = errorMessage(cause); }
    finally { saving = false; }
  }
</script>

<Dialog.Root open onOpenChange={open => { if (!open && !saving) project.viewFolder = undefined; }}>
  <Dialog.Content showCloseButton={!saving} escapeKeydownBehavior={saving ? "ignore" : "close"} interactOutsideBehavior={saving ? "ignore" : "close"}>
    <Dialog.Header>
      <Dialog.Title>New LikeC4 view</Dialog.Title>
      <Dialog.Description>Create a view in {folder || project.projectName}.</Dialog.Description>
    </Dialog.Header>
    <form class="grid gap-3" onsubmit={create}>
      <Label for="view-type">View type</Label>
      <NativeSelect id="view-type" bind:value={type} disabled={saving}>
        <option value="overview">System landscape</option>
        <option value="scoped" disabled={!model?.elements?.length}>Element details</option>
        <option value="c3" disabled={!services.length}>C3 · Service components</option>
      </NativeSelect>
      {#if type !== "overview"}
        <Label for="view-element">{type === "c3" ? "Service" : "Element"}</Label>
        <NativeSelect id="view-element" value={selected?.id ?? ""} onchange={event => element = event.currentTarget.value} disabled={saving}>
          {#each available as item}<option value={item.id}>{item.label ? item.label + " · " : ""}{item.id}</option>{/each}
        </NativeSelect>
      {/if}
      <Label for="view-id">View ID and filename</Label>
      <Input id="view-id" placeholder={suggestedId || "serviceOverview"} bind:value={name} disabled={saving} />
      {#if error}<p class="text-destructive text-xs" role="alert">{error}</p>
      {:else if !model}<p class="text-muted-foreground text-xs">Reading model…</p>
      {:else if source}<pre class="bg-muted overflow-auto rounded-md p-3 text-xs">{source}</pre>{/if}
      <Dialog.Footer>
        <Button type="button" variant="outline" disabled={saving} onclick={() => project.viewFolder = undefined}>Cancel</Button>
        <Button type="submit" disabled={!model?.data || !source || saving}>{saving ? "Checking…" : "Create view"}</Button>
      </Dialog.Footer>
    </form>
  </Dialog.Content>
</Dialog.Root>
