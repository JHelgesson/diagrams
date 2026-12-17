import { LikeC4ProjectConfigOps } from "@likec4/config";
import { fromSources } from "@likec4/language-services/browser";
import { layoutLikeC4Model } from "@likec4/layouts";
import { isConfig, modelDiagnostics } from "./files";
import { correctProposalIds } from "./identifiers";

// Only the active model's virtual files are visible to the language service.
type Request = { id: number; inspect?: boolean; sources: Record<string, string>; proposalPaths?: string[] };
let pending: Request | undefined;
let running = false;

async function build({ id, sources, inspect, proposalPaths }: Request) {
  const config = Object.keys(sources).find(isConfig);
  if (config) {
    const options = LikeC4ProjectConfigOps.parse(sources[config]);
    if (options.include || options.extends || options.exclude?.length) {
      throw new Error("This editor supports self-contained models. External includes, extends and custom excludes are unavailable.");
    }
  }
  let service = await fromSources(sources);
  try {
    const errors = service.getErrors();
    const correction = errors.length && proposalPaths
      ? correctProposalIds(sources, proposalPaths, errors) : undefined;
    if (correction) {
      const original = service;
      service = await fromSources(correction.sources);
      await original.dispose();
    }
    // Keep the original proposal and its diagnostics unless the entire
    // corrected model passes, including references and duplicate checks.
    const remaining = correction ? service.getErrors() : errors;
    if (remaining.length) {
      const problem = remaining[0];
      const file = problem.sourceFsPath.replace(/^.*?\/workspace\//, "");
      // The first lexer error can cause many misleading follow-on errors.
      // Show what remains after a trial correction when asking for a repair.
      const diagnostics = correction
        ? `Trial ID changes (not applied): ${correction.identifiers.join(", ")}\nRemaining errors:\n${modelDiagnostics(remaining, correction.sources)}`
        : modelDiagnostics(errors, sources);
      self.postMessage({
        id, error: problem.message, file, line: problem.line + 1,
        diagnostics,
      });
      return;
    }
    const model = await layoutLikeC4Model(await service.computedModel());
    const details = inspect ? {
      elements: [...model.elements()].map(element => ({
        id: element.id, label: element.title, kind: element.kind,
      })).sort((a, b) => a.id.localeCompare(b.id)),
      views: [...model.views()].map(view => ({
        id: view.id, label: view.titleOrId, fingerprint: JSON.stringify(view.$layouted),
      })),
    } : {};
    self.postMessage({ id, data: model.$data, correction, ...details });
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
