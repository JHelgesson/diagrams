import { diagnosticMessage } from "./files";
import type { ModelData } from "./preview";

export type Sources = Record<string, string>;
export type Analysis = {
  data?: ModelData;
  correction?: { sources: Sources; identifiers: string[] };
  error?: string;
  diagnostics?: string;
  elements?: { id: string; label: string; kind: string }[];
  views?: { id: string; label: string; fingerprint: string }[];
};

// One isolated worker per check. Checks must never cancel the live editor or each other.
export function analyze(sources: Sources, signal?: AbortSignal, proposalPaths?: string[]): Promise<Analysis> {
  let worker: Worker;
  try {
    worker = new Worker(new URL("./model.worker.ts", import.meta.url), { type: "module" });
  } catch {
    return Promise.resolve({error:"Cannot start LikeC4."});
  }
  return new Promise(resolve => {
    const abort = () => finish({error:"Validation cancelled."});
    const timer = setTimeout(() => finish({error:"Model validation timed out."}), 60000);
    function finish(result: Analysis) {
      worker.terminate();
      clearTimeout(timer);
      signal?.removeEventListener("abort", abort);
      resolve(result);
    }
    worker.onerror = event => finish({error:event.message || "Cannot start LikeC4."});
    worker.onmessage = ({ data }) => finish(data.error ? {
      error: (data.file ? data.file + ":" + data.line + " · " : "") + diagnosticMessage(data.error),
      diagnostics: data.diagnostics,
    } : data);
    if (signal?.aborted) return abort();
    signal?.addEventListener("abort", abort);
    try {
      worker.postMessage({id: 1, sources, inspect: true, proposalPaths});
    } catch {
      finish({error:"Cannot read model sources."});
    }
  });
}

export function compareViews(before?: Analysis, after?: Analysis) {
  const ids = new Set([...(before?.views ?? []), ...(after?.views ?? [])].map(view => view.id));
  return [...ids].map(id => {
    const left = before?.views?.find(view => view.id === id);
    const right = after?.views?.find(view => view.id === id);
    return { id, label: right?.label ?? left?.label ?? id, changed: left?.fingerprint !== right?.fingerprint, left: !!left, right: !!right };
  });
}
