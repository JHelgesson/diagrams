import type { DiagramChatExchange } from "@/api/settings";
import { isSource } from "./files";
import type { Sources } from "./analysis";

export type Proposal = { summary: string; before: Sources; after: Sources; paths: string[] };

export function changedFiles(before: Sources, after: Sources) {
  return [...new Set([...Object.keys(before),...Object.keys(after)])].filter(path => before[path] !== after[path]).sort();
}

export function parseProposal(turn: DiagramChatExchange): Proposal {
  if (turn.interrupted) throw new Error("The reply was cut short. Ask for the complete proposal.");
  const text = turn.reply.trim();
  const blocks = [...text.matchAll(/^ *\x60{3}(?:json)?\s*\n([\s\S]*?)\n *\x60{3}\s*$/gmi)];
  let parsed;
  try {
    parsed = JSON.parse(blocks.length === 1 ? blocks[0][1] : text);
  } catch {
    throw new Error("Expected one JSON proposal containing complete files.");
  }
  if (!parsed || !Array.isArray(parsed.changes)) throw new Error("Missing file changes.");
  const before: Sources = JSON.parse(turn.source);
  const after = {...before};
  const touched = new Set<string>();
  for (const change of parsed.changes) {
    const {operation,path,content} = change ?? {};
    if (typeof path !== "string" || !isSource(path) || /[\\:\x00-\x1f]/.test(path)
      || path.split("/").some(part => !part || /[. ]$/.test(part) || /^(?:\.git|node_modules)$/i.test(part))) {
      throw new Error("Only relative paths to LikeC4 source files in this model are allowed.");
    }
    if (touched.has(path) || operation !== (Object.hasOwn(before,path) ? "update" : "create")) {
      throw new Error("Duplicate or incompatible file operation for " + path);
    }
    if (typeof content !== "string" || !content.trim() || /^\s*(?:\/\/\s*)?(?:\.{3}|…|rest (?:unchanged|omitted)|remaining code omitted)/im.test(content)) {
      throw new Error("Incomplete source for " + path);
    }
    touched.add(path);
    after[path] = content;
  }
  return {summary: typeof parsed.summary === "string" ? parsed.summary : "", before, after, paths:changedFiles(before,after)};
}
