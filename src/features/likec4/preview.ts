import { createElement, Component, type ReactNode } from "react";
import { createRoot } from "react-dom/client";
import { LikeC4Model } from "@likec4/core/model";
import { LikeC4ModelProvider, ReactLikeC4 } from "@likec4/diagram";

export type ModelData = LikeC4Model.Layouted["$data"];

class PreviewBoundary extends Component<{ children?: ReactNode }, { error?: string }> {
  state: { error?: string } = {};
  static getDerivedStateFromError(error: Error) {
    return { error: error.message };
  }
  render() {
    return this.state.error ? createElement("p", { role: "alert" }, this.state.error) : this.props.children;
  }
}

type Viewport = { x: number; y: number; zoom: number };
export type Camera = {
  getViewport(): Viewport;
  setViewport(viewport: Viewport): Promise<boolean>;
  fitView(): Promise<boolean>;
};

export function present(host: HTMLElement, data: ModelData, onNavigate: (id: string) => void, ready?: (camera: Camera) => void) {
  const model = LikeC4Model.create(data);
  const views = [...model.views()].map(view => ({ id: view.id, label: view.titleOrId }));
  const root = createRoot(host);
  return {
    views,
    render(id: string) {
      const view = views.find(view => view.id === id);
      if (!view) return;
      root.render(createElement(PreviewBoundary, { key: id },
        createElement(LikeC4ModelProvider, { likec4model: model },
          createElement(ReactLikeC4, {
            viewId: view.id, injectFontCss: false, colorScheme: "light",
            pannable: true, zoomable: true, fitView: true, controls: true,
            enableElementDetails: true, enableRelationshipDetails: true,
            enableDynamicViewWalkthrough: true, enableRelationshipBrowser: true,
            onNavigateTo: onNavigate,
            onInitialized: ({ xyflow }) => ready?.(xyflow),
          }))));
    },
    destroy: () => root.unmount(),
  };
}
