import mermaid from "mermaid";
import { toMermaidConfig, type ResolvedDiagramConfig } from "./diagram-config";
import { registerMermaidIconPacks } from "./mermaid-icon-packs";

let renderQueue = Promise.resolve();

export function renderMermaid(id: string, source: string, config: ResolvedDiagramConfig) {
  const task = renderQueue.then(async () => {
    try {
      await registerMermaidIconPacks(mermaid, source);
      mermaid.initialize(toMermaidConfig(config));
      return await mermaid.render(id, source);
    } finally {
      document.getElementById(id)?.remove();
      document.getElementById(`d${id}`)?.remove();
      document.getElementById(`i${id}`)?.remove();
    }
  });
  renderQueue = task.then(() => {}, () => {});
  return task;
}
