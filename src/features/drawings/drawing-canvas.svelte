<script lang="ts">
  import { onMount } from "svelte";
  import { errorMessage } from "@/api/projects";
  import type { ExcalidrawImperativeAPI } from "@excalidraw/excalidraw/types";

  let { source, onchange, ready = $bindable(false) }: {
    source: string;
    onchange?: (serialize: () => string) => void;
    ready?: boolean;
  } = $props();

  let host: HTMLDivElement;
  let error = $state("");
  let api: ExcalidrawImperativeAPI | undefined;

  export async function image(format: "png" | "svg") {
    if (!api) throw new Error("The drawing is not ready.");
    return (await import("./drawing-sdk")).renderImage(api, format);
  }

  onMount(() => {
    let closed = false;
    let dispose: (() => void) | undefined;
    // Configure the asset URL before importing the SDK, including its font registry.
    Object.assign(window, { EXCALIDRAW_ASSET_PATH: new URL("/excalidraw/", window.location.href).href });
    async function open() {
      const sdk = await import("./drawing-sdk");
      const scene = await sdk.readScene(source);
      if (closed) return;
      dispose = sdk.mountDrawing(host, scene, (instance) => {
        api = instance;
        ready = true;
      }, onchange);
    }
    void open().catch((cause) => { if (!closed) error = errorMessage(cause); });
    return () => {
      closed = true;
      dispose?.();
    };
  });
</script>

<div class="relative isolate h-full min-h-0 min-w-0 flex-1 overflow-hidden">
  <div class="absolute inset-0" bind:this={host}></div>
  {#if error}
    <p role="alert" class="text-destructive relative p-4 text-sm">Could not open drawing. {error}</p>
  {:else if !ready}
    <p role="status" class="text-muted-foreground relative p-4 text-xs">Loading drawing…</p>
  {/if}
</div>

<style>
  :global(.excalidraw.excalidraw) {
    --color-primary: #087d77;
    --color-primary-darker: #076660;
    --color-primary-darkest: #07534e;
    --color-primary-light: #b6e4df;
    --color-primary-lightest: #def2ef;
    --color-on-primary-container: #07534e;
    --color-surface-primary-container: #def2ef;
  }
</style>
