import { LikeC4ProjectConfigOps } from "@likec4/config";
import { fromSources } from "@likec4/language-services/browser";
import { layoutLikeC4Model } from "@likec4/layouts";
import { isConfig } from "./files";

// Only the active model's virtual files are visible to the language service.
type Request = { id: number; inspect?: boolean; sources: Record<string, string> };
let pending: Request | undefined;
let running = false;

async function build({ id, sources, inspect }: Request) {
  const config = Object.keys(sources).find(isConfig);
  if (config) {
    const options = LikeC4ProjectConfigOps.parse(sources[config]);
    if (options.include || options.extends || options.exclude?.length) {
      throw new Error("This editor supports self-contained models. External includes, extends and custom excludes are unavailable.");
    }
  }
  const service = await fromSources(sources);
  try {
    const errors = service.getErrors();
    if (errors.length) {
      const problem = errors[0];
      const file = problem.sourceFsPath.replace(/^.*?\/workspace\//, "");
      self.postMessage({ id, error: problem.message, file, line: problem.line + 1, total: errors.length });
      return;
    }
    const model = await layoutLikeC4Model(await service.computedModel());
    const details = inspect ? {
      elements: [...model.elements()].map(element => element.id).sort(),
      views: [...model.views()].map(view => ({
        id: view.id, label: view.titleOrId, fingerprint: JSON.stringify(view.$layouted),
      })),
    } : {};
    self.postMessage({ id, data: model.$data, ...details });
  } finally {
    await service.dispose();
  }
}

self.onmessage = async (event: MessageEvent<Request>) => {
  pending = event.data;
  if (running) return;
  running = true;
  while (pending) {
    const request = pending;
    pending = undefined;
    try {
      await build(request);
    } catch (cause) {
      self.postMessage({ id: request.id, error: cause instanceof Error ? cause.message : String(cause) });
    }
  }
  running = false;
};
