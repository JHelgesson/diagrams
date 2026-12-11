import DOMPurify from "dompurify";
import { Marked, type Token, type Tokens } from "marked";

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

function isClosedFence(block: Tokens.Code) {
  const opening = block.raw.match(/^ {0,3}(`{3,}|~{3,})/)?.[1];
  const closing = block.raw.trimEnd().match(/\n {0,3}(`{3,}|~{3,})$/)?.[1];
  return Boolean(opening && closing?.startsWith(opening));
}

export function parseChatMarkdown(content: string): { html: string; proposedCode?: string } {
  try {
    const tokens = markdown.lexer(content);
    const blocks = tokens.filter(isMermaidBlock);
    const proposal = blocks.length === 1 && isClosedFence(blocks[0]) && blocks[0].text.trim()
      ? blocks[0]
      : undefined;
    const html = markdown.parser(proposal ? tokens.filter((token) => token !== proposal) : tokens);

    return {
      html: DOMPurify.sanitize(html, {
        ALLOWED_TAGS: [
          "a", "blockquote", "br", "code", "del", "em", "h1", "h2", "h3", "h4", "h5", "h6", "hr", "input",
          "li", "ol", "p", "pre", "strong", "table", "tbody", "td", "th", "thead", "tr", "ul",
        ],
        ALLOWED_ATTR: ["href", ...nonUrlAttributes],
        ADD_URI_SAFE_ATTR: nonUrlAttributes,
        ALLOWED_URI_REGEXP: webUrl,
        ALLOW_ARIA_ATTR: false,
        ALLOW_DATA_ATTR: false,
      }).trim(),
      proposedCode: proposal?.text.trim(),
    };
  } catch {
    return { html: `<p>${escapeHtml(content).replaceAll("\n", "<br>")}</p>` };
  }
}
