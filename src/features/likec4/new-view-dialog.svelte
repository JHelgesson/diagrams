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
  let type = $state("overview");
  let element = $state("");
  let saving = $state(false);
  let error = $state("");
  let id = $derived(name.trim().replace(/\.c4$/i, ""));
  let source = $derived("views {\n  view " + id + (type === "scoped" ? " of " + element : "") +
    " {\n    title '" + id + "'\n    include *\n  }\n}\n");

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
      element = model.elements?.[0] ?? "";
      error = model.error ?? "";
    } catch (cause) { error = errorMessage(cause); }
  }

  async function create(event: SubmitEvent) {
    event.preventDefault();
    if (saving || !model?.data) return;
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
      <Label for="view-id">View ID and filename</Label>
      <Input id="view-id" placeholder="serviceOverview" bind:value={name} disabled={saving} />
      <Label for="view-type">View type</Label>
      <NativeSelect id="view-type" bind:value={type} disabled={saving}>
        <option value="overview">System landscape</option>
        <option value="scoped" disabled={!model?.elements?.length}>Element details</option>
      </NativeSelect>
      {#if type === "scoped"}
        <Label for="view-element">Element</Label>
        <NativeSelect id="view-element" bind:value={element} disabled={saving}>
          {#each model?.elements ?? [] as item}<option value={item}>{item}</option>{/each}
        </NativeSelect>
      {/if}
      {#if error}<p class="text-destructive text-xs" role="alert">{error}</p>
      {:else if !model}<p class="text-muted-foreground text-xs">Reading model…</p>
      {:else if id}<pre class="bg-muted overflow-auto rounded-md p-3 text-xs">{source}</pre>{/if}
      <Dialog.Footer>
        <Button type="button" variant="outline" disabled={saving} onclick={() => project.viewFolder = undefined}>Cancel</Button>
        <Button type="submit" disabled={!model?.data || !id || saving}>{saving ? "Checking…" : "Create view"}</Button>
      </Dialog.Footer>
    </form>
  </Dialog.Content>
</Dialog.Root>
