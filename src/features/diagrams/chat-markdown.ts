import DOMPurify from "dompurify";
import { Marked, type Token, type Tokens } from "marked";
import type { DiagramChatMode } from "@/api/settings";

const webUrl = /^https?:\/\//i;
const nonUrlAttributes = ["align", "checked", "disabled", "rel", "start", "target", "type"];

function escapeHtml(text: string) {
  return text.replaceAll("&", "&amp;").replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;").replaceAll('"', "&quot;");
}

function createMarkdown(renderImage?: (image: Tokens.Image) => string | undefined, referenceCount = 0) {
  return new Marked({
    gfm: true,
    breaks: true,
    renderer: {
      html: ({ text }) => escapeHtml(text),
      image: (image) => renderImage?.(image) ?? escapeHtml(image.text),
      link({ href, tokens }) {
        const label = this.parser.parseInline(tokens);
        if (webUrl.test(href)) {
          return `<a href="${escapeHtml(href)}" target="_blank" rel="noopener noreferrer">${label}</a>`;
        }
        const citation = /^project-reference:([1-9]\d*)$/.exec(href);
        if (citation && Number(citation[1]) <= referenceCount) {
          return `<button type="button" data-chat-reference="${citation[1]}">${label}</button>`;
        }
        if (renderImage && href.startsWith("#")) {
          return `<a data-markdown-fragment="${escapeHtml(href.slice(1))}">${label}</a>`;
        }
        return label;
      },
    },
  });
}

const markdown = createMarkdown();

function isMermaidBlock(token: Token): token is Tokens.Code {
  return token.type === "code" && /^(?:mermaid|mmd)(?:\s|$)/i.test(token.lang ?? "");
}

function isReplacementBlock(token: Tokens.Code) {
  return /^(?:mermaid|mmd)[ \t]+replace[ \t]*$/i.test(token.lang ?? "");
}

function isClosedFence(block: Tokens.Code) {
  const opening = block.raw.match(/^ {0,3}(`{3,}|~{3,})/)?.[1];
  const closing = block.raw.trimEnd().match(/\n {0,3}(`{3,}|~{3,})$/)?.[1];
  return Boolean(opening && closing?.startsWith(opening));
}

function hasOmissions(code: string) {
  const ellipsis = /^[ \t]*(?:%%[ \t]*)?(?:\.{3}|…)(?=\s|$)/m;
  const omissionComment = /^[ \t]*%%[ \t]*\[?(?:(?:the )?(?:rest|remainder) of (?:the )?(?:diagram|code)|(?:remaining|existing|unchanged|omitted) (?:code|diagram|nodes|edges|participants|messages|lines)|(?:resten av|övriga) (?:diagrammet|koden|noder(?:na)?|steg(?:en)?|meddelanden(?:a)?))\b/im;
  return ellipsis.test(code) || omissionComment.test(code);
}

function canReview(block: Tokens.Code) {
  return Boolean(block.text.trim()) && isClosedFence(block) && !hasOmissions(block.text);
}

function renderMarkdown(tokens: Token[], parser = markdown, includeSketches = false, referenceCount = 0) {
  if (referenceCount) parser = createMarkdown(undefined, referenceCount);
  let line = 1;
  const html = includeSketches ? tokens.map(token => {
    const start = line;
    line += token.raw.split("\n").length - 1;
    const block = parser.parser([token]);
    return block ? `<span data-markdown-line="${start}"></span>${block}` : "";
  }).join("") : parser.parser(tokens);
  const markers = includeSketches ? ["data-sketch", "data-markdown-line", "data-markdown-fragment"] :
    referenceCount ? ["data-chat-reference"] : [];
  return DOMPurify.sanitize(html, {
    ALLOWED_TAGS: [
      "a", "blockquote", "br", "code", "del", "em", "h1", "h2", "h3", "h4", "h5", "h6", "hr", "input",
      "li", "ol", "p", "pre", "strong", "table", "tbody", "td", "th", "thead", "tr", "ul",
    ],
    ADD_TAGS: includeSketches ? ["span"] : referenceCount ? ["button"] : [],
    ALLOWED_ATTR: ["href", ...nonUrlAttributes, ...markers],
    ADD_URI_SAFE_ATTR: [...nonUrlAttributes, ...markers],
    ALLOWED_URI_REGEXP: webUrl,
    ALLOW_ARIA_ATTR: false,
    ALLOW_DATA_ATTR: false,
  }).trim();
}

export function renderMarkdownPreview(content: string, referenceCount = 0) {
  return renderMarkdown(markdown.lexer(content), markdown, false, referenceCount);
}

export function renderMarkdownSketches(content: string, register: (image: Tokens.Image) => number | undefined) {
  const parser = createMarkdown((image) => {
    const index = register(image);
    return index === undefined ? undefined : `<span data-sketch="${index}"></span>`;
  });
  const template = document.createElement("template");
  template.innerHTML = renderMarkdown(parser.lexer(content), parser, true);

  const sections = new Map<string, string>();
  for (const heading of template.content.querySelectorAll("h1, h2, h3, h4, h5, h6")) {
    const base = (heading.textContent ?? "").trim().toLowerCase().normalize("NFC")
      .replace(/[^\p{L}\p{M}\p{N}_\s-]/gu, "").replace(/\s/g, "-");
    if (!base) continue;
    let slug = base;
    for (let suffix = 1; sections.has(slug); suffix++) slug = `${base}-${suffix}`;
    // WebKit can export non-ASCII fragment URLs as external links instead of PDF destinations.
    const ascii = encodeURIComponent(slug).replaceAll("_", "%5F").replaceAll("%", "_");
    heading.id = `markdown-section-${ascii}`;
    sections.set(slug, heading.id);
  }

  for (const link of template.content.querySelectorAll("a[data-markdown-fragment]")) {
    const fragment = link.getAttribute("data-markdown-fragment")!;
    link.removeAttribute("data-markdown-fragment");
    let id: string | undefined;
    try {
      id = sections.get(decodeURIComponent(fragment).normalize("NFC"));
    } catch (error) {
      if (!(error instanceof URIError)) throw error;
    }
    if (id) link.setAttribute("href", "#" + id);
    else link.replaceWith(...link.childNodes);
  }
  const positions = new Map<number, { line: number; endLine: number; section?: string }>();
  const pending: number[] = [];
  let line = 1;
  let section: string | undefined;
  const finish = (endLine: number) => {
    for (const index of pending.splice(0)) positions.set(index, { line, endLine, section });
  };
  for (const element of template.content.querySelectorAll<HTMLElement>("[data-markdown-line],h1,h2,h3,h4,h5,h6,[data-sketch]")) {
    if (element.dataset.markdownLine) {
      const next = Number(element.dataset.markdownLine);
      finish(next);
      line = next;
    } else if (element.dataset.sketch !== undefined) pending.push(Number(element.dataset.sketch));
    else section = element.textContent?.trim() || undefined;
  }
  finish(content.split("\n").length + 1);
  return { html: template.innerHTML, positions };
}

function isContextReplacement(token: Token): token is Tokens.Code {
  return token.type === "code" && /^(?:markdown|md)[ \t]+replace[ \t]*$/i.test(token.lang ?? "");
}

function isContextBlock(token: Token): token is Tokens.Code {
  if (token.type !== "code") return false;
  const language = (token.lang ?? "").trim();
  if (isContextReplacement(token)) return true;
  if (/^(?:markdown|md)$/i.test(language)) {
    const inner = markdown.lexer(token.text).filter((part) => part.type !== "space");
    return !inner.every(isMermaidBlock);
  }

  // Some providers use a plain fence for a Markdown document.
  return /^(?:text|plaintext)?$/i.test(language) &&
    /^ {0,3}(?:#{1,6}[ \t]+\S|>\s*\S|[-*+][ \t]+\S|\d+\.[ \t]+\S)/m.test(token.text);
}

export function parseContextResponse(content: string, interrupted = false, referenceCount = 0) {
  const tokens = markdown.lexer(content);
  const blocks = tokens.filter(isContextReplacement);
  const diagramBlock = tokens.some(isMermaidBlock);
  const wrongTarget = tokens.some((token) => isMermaidBlock(token) && isReplacementBlock(token)) ||
    (diagramBlock && blocks.length === 0);
  const target = blocks.length === 1 && !wrongTarget && canReview(blocks[0]) && !interrupted ? blocks[0] : undefined;
  const examples = !interrupted && !wrongTarget && blocks.length === 0
    ? tokens.filter(isContextBlock).filter(canReview)
    : [];
  const displayedSeparately = new Set<Token>(target ? [target] : examples);
  return {
    html: renderMarkdown(tokens.filter((token) => !displayedSeparately.has(token)), markdown, false, referenceCount),
    replacement: target?.text,
    wrongTarget,
    examples: examples.map((block) => block.text),
  };
}

export type ProposalIssue = "excerpt" | "interrupted" | "invalid" | "ambiguous";
export type ChatPart = { kind: "markdown"; html: string } | { kind: "proposal" | "example" | "contextBlock"; code: string };

export async function parseChatMarkdown(content: string, {
  interrupted = false,
  mode = "ask",
  referenceCount = 0,
  validateReplacement,
}: {
  interrupted?: boolean;
  mode?: DiagramChatMode;
  referenceCount?: number;
  validateReplacement?: (code: string) => Promise<boolean>;
} = {}): Promise<{ parts: ChatPart[]; issue?: ProposalIssue }> {
  try {
    const tokens = markdown.lexer(content);
    const blocks = tokens.filter(isMermaidBlock);
    const replacements = blocks.filter(isReplacementBlock);
    const candidate = replacements[0] ?? (mode === "propose" && blocks.length === 1 ? blocks[0] : undefined);
    let proposal: Tokens.Code | undefined;
    let issue: ProposalIssue | undefined;

    if (interrupted) {
      issue = "interrupted";
    } else if (replacements.length > 1 || (mode === "propose" && !candidate && blocks.length > 1)) {
      issue = "ambiguous";
    } else if (candidate) {
      if (!canReview(candidate)) issue = "excerpt";
      else if (await validateReplacement?.(candidate.text.trim())) proposal = candidate;
      else issue = "invalid";
    } else if (blocks.some((block) => !canReview(block))) {
      issue = "excerpt";
    }

    const parts: ChatPart[] = [];
    let start = 0;
    function appendMarkdown(end: number) {
      if (end === start) return;
      const html = renderMarkdown(tokens.slice(start, end), markdown, false, referenceCount);
      if (html) parts.push({ kind: "markdown", html });
    }

    for (const [index, token] of tokens.entries()) {
      if (interrupted) break;
      if (isContextBlock(token) && canReview(token)) {
        appendMarkdown(index);
        parts.push({ kind: "contextBlock", code: token.text });
        start = index + 1;
      } else if (isMermaidBlock(token)) {
        const isProposal = token === proposal;
        const isExample = token !== candidate && !isReplacementBlock(token) && canReview(token);
        if (!isProposal && !isExample) continue;

        appendMarkdown(index);
        parts.push({ kind: isProposal ? "proposal" : "example", code: token.text.trim() });
        start = index + 1;
      }
    }
    appendMarkdown(tokens.length);
    return { parts, issue };
  } catch {
    return { parts: [{ kind: "markdown", html: `<p>${escapeHtml(content).replaceAll("\n", "<br>")}</p>` }] };
  }
}
