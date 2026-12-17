import { createElement } from "react";
import { createRoot } from "react-dom/client";
import {
  Excalidraw, exportToBlob, exportToSvg, getDataURL, hashElementsVersion,
  loadFromBlob, serializeAsJSON,
} from "@excalidraw/excalidraw";
import type { ExcalidrawImperativeAPI, ExcalidrawProps } from "@excalidraw/excalidraw/types";
import "@excalidraw/excalidraw/index.css";

export async function readScene(source: string) {
  const data = JSON.parse(source);
  if (data?.type !== "excalidraw" || !Array.isArray(data.elements)) {
    throw new Error("This file is not an Excalidraw drawing.");
  }
  const scene = await loadFromBlob(new Blob([source], { type: "application/json" }), null, null);
  if (scene.elements.length < data.elements.filter((e: { isDeleted?: boolean }) => !e.isDeleted).length) {
    throw new Error("Some objects could not be loaded. The original drawing has been left untouched.");
  }
  return scene;
}

export async function renderDrawingSvg(source: string) {
  const scene = await readScene(source);
  if (!scene.elements.some(element => !element.isDeleted)) {
    throw new Error("The drawing is empty.");
  }
  return (await exportToSvg({
    elements: scene.elements,
    files: scene.files,
    appState: { ...scene.appState, exportEmbedScene: false, exportBackground: true },
  })).outerHTML;
}

export function mountDrawing(host: HTMLElement, scene: Awaited<ReturnType<typeof readScene>>,
  onReady: (api: ExcalidrawImperativeAPI) => void,
  onChange?: (serialize: () => string) => void) {
  const root = createRoot(host);
  let previous: string | undefined;
  let api: ExcalidrawImperativeAPI;
  let fitFrame: number | undefined;
  const props: ExcalidrawProps = {
    initialData: { ...scene, scrollToContent: true },
    excalidrawAPI: (instance) => { api = instance; },
    viewModeEnabled: !onChange,
    autoFocus: Boolean(onChange),
    handleKeyboardGlobally: false,
    validateEmbeddable: false,
    onLinkOpen: (_, event) => event.preventDefault(),
    UIOptions: { canvasActions: {
      loadScene: false, saveToActiveFile: false, saveAsImage: false, export: false,
    } },
    onChange: (elements, state, files) => {
      if (state.isLoading) return;
      // Selection, pan and zoom are local to the view, not document edits.
      const current = JSON.stringify([hashElementsVersion(elements), state.viewBackgroundColor,
        state.gridModeEnabled, state.gridSize, state.gridStep, Object.keys(files)]);
      if (previous === undefined) {
        onReady(api);
        if (elements.length) {
          fitFrame = requestAnimationFrame(() => api.scrollToContent(undefined, {
            fitToViewport: true, viewportZoomFactor: 0.8, maxZoom: 1, animate: false,
          }));
        }
      } else if (onChange && previous !== current) {
        onChange(() => serializeAsJSON(elements, state, files, "local"));
      }
      previous = current;
    },
  };
  root.render(createElement(Excalidraw, props));
  return () => {
    if (fitFrame !== undefined) cancelAnimationFrame(fitFrame);
    root.unmount();
  };
}

export async function renderImage(api: ExcalidrawImperativeAPI, format: "png" | "svg") {
  const options = {
    elements: api.getSceneElements(),
    files: api.getFiles(),
    appState: { ...api.getAppState(), exportEmbedScene: false, exportBackground: true },
  };
  if (!options.elements.length) throw new Error("Add something to the drawing before exporting.");
  if (format === "svg") return (await exportToSvg(options)).outerHTML;
  const png = await exportToBlob({ ...options, mimeType: "image/png" });
  return (await getDataURL(png)).split(",")[1];
}
