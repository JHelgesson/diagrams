import DOMPurify from "dompurify";
import { Marked, type Token, type Tokens } from "marked";
import type { DiagramChatMode } from "@/api/settings";

const webUrl = /^https?:\/\//i;
const nonUrlAttributes = ["align", "checked", "disabled", "rel", "start", "target", "type"];

function escapeHtml(text: string) {
  return text.replaceAll("&", "&amp;").replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;").replaceAll('"', "&quot;");
}

const markdown = new Marked({
  gfm: true,
  breaks: true,
  renderer: {
    html: ({ text }) => escapeHtml(text),
    image: ({ text }) => escapeHtml(text),
    link({ href, tokens }) {
      const label = this.parser.parseInline(tokens);
      return webUrl.test(href)
        ? `<a href="${escapeHtml(href)}" target="_blank" rel="noopener noreferrer">${label}</a>`
        : label;
    },
  },
});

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

function renderMarkdown(tokens: Token[]) {
  return DOMPurify.sanitize(markdown.parser(tokens), {
    ALLOWED_TAGS: [
      "a", "blockquote", "br", "code", "del", "em", "h1", "h2", "h3", "h4", "h5", "h6", "hr", "input",
      "li", "ol", "p", "pre", "strong", "table", "tbody", "td", "th", "thead", "tr", "ul",
    ],
    ALLOWED_ATTR: ["href", ...nonUrlAttributes],
    ADD_URI_SAFE_ATTR: nonUrlAttributes,
    ALLOWED_URI_REGEXP: webUrl,
    ALLOW_ARIA_ATTR: false,
    ALLOW_DATA_ATTR: false,
  }).trim();
}

export function renderMarkdownPreview(content: string) {
  return renderMarkdown(markdown.lexer(content));
}

export function parseContextResponse(content: string, interrupted = false) {
  const tokens = markdown.lexer(content);
  const blocks = tokens.filter((token): token is Tokens.Code =>
    token.type === "code" && /^(?:markdown|md)[ \t]+replace[ \t]*$/i.test(token.lang ?? ""),
  );
  const target = blocks.length === 1 && canReview(blocks[0]) && !interrupted ? blocks[0] : undefined;
  return {
    html: renderMarkdown(target ? tokens.filter((token) => token !== target) : tokens),
    replacement: target?.text,
  };
}

export type ProposalIssue = "excerpt" | "interrupted" | "invalid" | "ambiguous";
export type ChatPart = { kind: "markdown"; html: string } | { kind: "proposal" | "example"; code: string };

export async function parseChatMarkdown(content: string, {
  interrupted = false,
  mode = "ask",
  validateReplacement,
}: {
  interrupted?: boolean;
  mode?: DiagramChatMode;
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
      const html = renderMarkdown(tokens.slice(start, end));
      if (html) parts.push({ kind: "markdown", html });
    }

    for (const [index, token] of tokens.entries()) {
      if (interrupted || !isMermaidBlock(token)) continue;
      const isProposal = token === proposal;
      const isExample = token !== candidate && !isReplacementBlock(token) && canReview(token);
      if (!isProposal && !isExample) continue;

      appendMarkdown(index);
      parts.push({ kind: isProposal ? "proposal" : "example", code: token.text.trim() });
      start = index + 1;
    }
    appendMarkdown(tokens.length);
    return { parts, issue };
  } catch {
    return { parts: [{ kind: "markdown", html: `<p>${escapeHtml(content).replaceAll("\n", "<br>")}</p>` }] };
  }
}
