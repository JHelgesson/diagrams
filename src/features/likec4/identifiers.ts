import type { LikeC4Diagnostic } from "@likec4/language-services/browser";
import type { Sources } from "./analysis";
import { isSource } from "./files";

const ascii: Record<string, string> = { å: "a", ä: "a", ö: "o", Å: "A", Ä: "A", Ö: "O" };

// Only touch characters the LikeC4 lexer rejected. Identical words in titles,
// comments and other string literals have no lexer errors and stay intact.
export function correctProposalIds(sources: Sources, paths: string[], errors: LikeC4Diagnostic[]) {
  const offsets = new Map<string, Set<number>>();
  for (const error of errors) {
    const match = /^unexpected character: ->([åäöÅÄÖ])<- at offset: (\d+), skipped (\d+) characters?\./.exec(error.message);
    if (!match) continue;
    const file = error.sourceFsPath.replace(/^.*?\/workspace\//, "");
    if (!isSource(file) || !paths.includes(file)) continue;
    const start = Number(match[2]);
    const skipped = sources[file]?.slice(start, start + Number(match[3]));
    if (!skipped || skipped[0] !== match[1] || !/^[åäöÅÄÖ]+$/.test(skipped)) return;
    const positions = offsets.get(file) ?? new Set<number>();
    for (let i = 0; i < skipped.length; i++) positions.add(start + i);
    offsets.set(file, positions);
  }
  if (!offsets.size) return;

  const corrected = { ...sources };
  const names = new Map<string, string>();
  for (const [file, positions] of offsets) {
    const source = sources[file];
    const chars = source.split(""); // offsets count UTF-16 code units
    for (const match of source.matchAll(/[\p{L}\p{M}\p{N}_]+(?:-[\p{L}\p{M}\p{N}_]+)*/gu)) {
      const id = match[0];
      if (!/[åäöÅÄÖ]/.test(id)) continue;
      const start = match.index;
      const changes = [...id.matchAll(/[åäöÅÄÖ]/g)].map(m => start + m.index);
      if (!changes.some(i => positions.has(i))) continue;
      if (!/^[A-Za-zåäöÅÄÖ][A-Za-z0-9_åäöÅÄÖ-]*$/.test(id) || !changes.every(i => positions.has(i))) return;
      for (const i of changes) chars[i] = ascii[source[i]];
      const replacement = chars.slice(start, start + id.length).join("");
      if (names.has(replacement) && names.get(replacement) !== id) return;
      names.set(replacement, id);
    }
    corrected[file] = chars.join("");
  }
  if (!names.size) return;
  return { sources: corrected, identifiers: [...names].map(([to, from]) => `${from} → ${to}`) };
}
