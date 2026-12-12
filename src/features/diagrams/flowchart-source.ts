export type SourceRange = { from: number; to: number };
export type FlowchartOccurrence = SourceRange & { id: string };
export type FlowchartLabel = { text: string; range: SourceRange; markdown: boolean };
export type FlowchartNodeSource = { definition?: SourceRange; label?: FlowchartLabel; occurrences: FlowchartOccurrence[] };
export type FlowchartSource = { nodes: Map<string, FlowchartNodeSource>; occurrences: FlowchartOccurrence[] };

const nonNodeStatements = new Set([
  "subgraph", "end", "direction", "style", "class", "classDef", "click", "linkStyle",
  "accTitle", "accDescr", "interpolate",
]);

const closingDelimiter = new Map([["[", "]"], ["(", ")"], ["{", "}"], [">", "]"]]);
const labelDelimiters: [string, string][] = [
  ["(((", ")))"], ["((", "))"], ["([", "])"], ["[(", ")]"], ["[[", "]]"], ["{{", "}}"],
  ["[/", "/]"], ["[/", "\\]"], ["[\\", "/]"], ["[\\", "\\]"],
  ["[", "]"], ["(", ")"], ["{", "}"], [">", "]"],
];

export function sourceLine(source: string, offset: number) {
  return source.slice(0, offset).split("\n").length;
}

export function isFlowchartDiagram(type: string) {
  return type === "flowchart" || type === "flowchart-v2" || type === "flowchart-elk";
}

export function replaceFlowchartLabel(source: string, label: FlowchartLabel, value: string) {
  const text = value.trim().replace(/\r\n?/g, "\n").replaceAll('"', "#quot;");
  if (!text) return undefined;
  const content = label.markdown ? "`" + text + "`" : text.replaceAll("\n", "<br/>");
  const { from, to } = label.range;
  return source.slice(0, from) + '"' + content + '"' + source.slice(to);
}

function editableLabel(source: string, opening: number, end: number, shape: string): FlowchartLabel | undefined {
  if (shape === "@{") return;
  const definition = source.slice(opening, end);
  const delimiters = labelDelimiters.find(([start, close]) =>
    definition.startsWith(start) && definition.endsWith(close),
  );
  if (!delimiters) return;
  const [start, close] = delimiters;
  const from = opening + start.length;
  const to = end - close.length;
  const content = source.slice(from, to).trim();
  const quoted = content.startsWith('"') && content.endsWith('"');
  const label = quoted ? content.slice(1, -1) : content;
  const markdown = quoted && label.startsWith("`") && label.endsWith("`");
  const text = (markdown ? label.slice(1, -1) : label.replace(/<br\s*\/?>/gi, "\n"))
    .replace(/#(?:quot|34);/gi, '"');
  return { text, range: { from, to }, markdown };
}

const identifier = String.raw`(?:[\p{L}\p{M}\p{N}_!#$%*+\x60?'\\/]|\.(?![.-])|-(?![.>\-]))+`;
const linkLabel = String.raw`(?:"[^"\r\n]*"|[^"\r\n;])*?`;
const link = [
  String.raw`[<ox]?(?:--+[-ox>]|==+[=ox>]|-?\.+-[ox>]?|~{3,})`,
  String.raw`[<ox]?(?:--${linkLabel}--+[-ox>]|==${linkLabel}==+[=ox>]|-\.${linkLabel}\.+-[ox>]?)`,
].join("|");
const flowchartTokens = [
  String.raw`(?<comment>%%(?:\{[\s\S]*?\}%%|[^\r\n]*))`,
  String.raw`(?<boundary>[\r\n;])`,
  link,
  `:::${identifier}`,
  String.raw`(?<shape>@?\{|[\[(>])`,
  String.raw`(?<quote>["|])`,
  `(?<id>${identifier})`,
  String.raw`\S`,
].join("|");

function quotedEnd(source: string, start: number) {
  const quote = source[start];
  for (let cursor = start + 1; cursor < source.length; cursor++) {
    if (source[cursor] === "\\") cursor++;
    else if (source[cursor] === quote) return cursor + 1;
  }
  return source.length;
}

function shapeEnd(source: string, start: number, close: string, metadata: boolean) {
  const stack = [close];
  for (let cursor = start + 1; cursor < source.length; cursor++) {
    const character = source[cursor];
    if (character === '"' || (metadata && character === "'")) {
      cursor = quotedEnd(source, cursor) - 1;
      continue;
    }
    if (character === stack.at(-1)) {
      stack.pop();
      if (stack.length === 0) return cursor + 1;
    } else if (character !== ">") {
      const nestedClose = closingDelimiter.get(character);
      if (nestedClose) stack.push(nestedClose);
    }
  }
  return start;
}

// Only source offsets are needed. Mermaid has already validated and rendered the syntax.
export function indexFlowchartSource(source: string): FlowchartSource {
  const nodes = new Map<string, FlowchartNodeSource>();
  const occurrences: FlowchartOccurrence[] = [];

  function addOccurrence(id: string, from: number, to: number, definition?: SourceRange, label?: FlowchartLabel) {
    const occurrence = { id, from, to };
    const node = nodes.get(id) ?? { occurrences: [] };
    if (definition) {
      node.label = node.definition ? undefined : label;
      node.definition ??= definition;
    }
    node.occurrences.push(occurrence);
    nodes.set(id, node);
    occurrences.push(occurrence);
  }
  const frontmatter = source.match(/^\uFEFF?---[ \t]*\r?\n[\s\S]*?^---[ \t]*(?:\r?\n|$)/m);
  const tokens = new RegExp(flowchartTokens, "gu");
  if (frontmatter?.index === 0) tokens.lastIndex = frontmatter[0].length;

  let atStatementStart = true;
  let skipStatement = false;
  for (let token = tokens.exec(source); token; token = tokens.exec(source)) {
    const groups = token.groups!;
    if (groups.comment) continue;
    if (groups.boundary) {
      atStatementStart = true;
      skipStatement = false;
      continue;
    }
    if (groups.quote) {
      tokens.lastIndex = quotedEnd(source, token.index);
      continue;
    }
    if (groups.shape) {
      const opening = tokens.lastIndex - 1;
      const end = shapeEnd(source, opening, closingDelimiter.get(source[opening])!, groups.shape === "@{");
      if (end > opening) tokens.lastIndex = end;
      continue;
    }

    const id = groups.id;
    if (atStatementStart && /^(?:graph|flowchart(?:-elk)?)$/.test(id ?? "")) {
      const direction = /[ \t]+(?:TB|TD|BT|RL|LR)(?=[\s;]|$)/y;
      direction.lastIndex = tokens.lastIndex;
      if (direction.test(source)) tokens.lastIndex = direction.lastIndex;
      atStatementStart = false;
      continue;
    }
    if (atStatementStart && nonNodeStatements.has(id)) skipStatement = true;
    atStatementStart = false;
    if (!id || skipStatement) continue;

    const followingShape = /[ \t]*(@?\{|[\[(>])/y;
    followingShape.lastIndex = tokens.lastIndex;
    const shape = followingShape.exec(source)?.[1];
    if (shape) {
      const opening = followingShape.lastIndex - 1;
      const end = shapeEnd(source, opening, closingDelimiter.get(source[opening])!, shape === "@{");
      if (end > opening) {
        addOccurrence(id, token.index, tokens.lastIndex, { from: token.index, to: end }, editableLabel(source, opening, end, shape));
        tokens.lastIndex = end;
        continue;
      }
    }
    // A name followed by @ and an edge operator identifies the edge, not a node.
    if (source[tokens.lastIndex] !== "@") {
      addOccurrence(id, token.index, tokens.lastIndex);
    }
  }

  return { nodes, occurrences };
}
