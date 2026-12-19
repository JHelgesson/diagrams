// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";
import { parseChatMarkdown, parseContextResponse, type ChatPart } from "./chat-markdown";

const markdownHtml = (parts: ChatPart[]) => parts.map((part) => part.kind === "markdown" ? part.html : "").join("");
const reviewable = (parts: ChatPart[]) => parts.filter((part) => part.kind !== "markdown");

describe("parseChatMarkdown", () => {
  it("formats assistant replies with lists, emphasis, links and code", async () => {
    const { parts } = await parseChatMarkdown([
      "## Bokning",
      "",
      "1. **Tillgängliga tider**",
      "2. Kontrollera *status* i `booking`.",
      "",
      "[Dokumentation](https://example.com/guide)",
      "",
      "```text",
      "confirmed",
      "```",
      "",
      "- [x] Bekräftat",
    ].join("\n"));

    const html = markdownHtml(parts);
    expect(html).toContain("<h2>Bokning</h2>");
    expect(html).toContain("<ol>");
    expect(html).toContain("<strong>Tillgängliga tider</strong>");
    expect(html).toContain("<em>status</em>");
    expect(html).toContain("<code>booking</code>");
    expect(html).toContain('href="https://example.com/guide"');
    expect(html).toContain('target="_blank" rel="noopener noreferrer"');
    expect(html).toContain("<pre><code>confirmed\n</code></pre>");
    const fragment = document.createElement("template");
    fragment.innerHTML = html;
    expect(fragment.content.querySelector("input[type=checkbox]:checked:disabled")).not.toBeNull();
  });

  it("keeps raw HTML as text and does not load images or unsafe links", async () => {
    const { parts } = await parseChatMarkdown([
      '<img src="https://example.com/track" onerror="alert(1)">',
      "",
      "![Diagram](https://example.com/track)",
      "",
      "[Unsafe](javascript:alert(1))",
      "[Local](file:///private/tmp/file)",
    ].join("\n"));

    const html = markdownHtml(parts);
    expect(html).toContain("&lt;img");
    expect(html).toContain("Diagram");
    expect(html).toContain("Unsafe");
    expect(html).not.toContain("<img");
    expect(html).not.toContain("href=");
  });

  it("extracts one explicit, valid replacement alongside prose and examples", async () => {
    const validateReplacement = vi.fn(async () => true);
    const code = 'flowchart LR\nA["Vänta…"] --> B';
    const { parts, issue } = await parseChatMarkdown([
      "**Ändring**", "", "```mermaid", "sequenceDiagram\n  participant A\n  ...", "```", "",
      "~~~mermaid replace", code, "~~~", "", "*Klart*.",
    ].join("\n"), { validateReplacement });

    const html = markdownHtml(parts);
    expect(reviewable(parts)).toEqual([{ kind: "proposal", code }]);
    expect(issue).toBeUndefined();
    expect(validateReplacement).toHaveBeenCalledExactlyOnceWith(code);
    expect(html).toContain("<strong>Ändring</strong>");
    expect(html).toContain("<em>Klart</em>");
    expect(html).toContain("<pre><code>sequenceDiagram");
    expect(html).not.toContain("Vänta");
  });

  it.each([
    "````markdown\n```mermaid replace\nflowchart LR\nA --> B\n```\n````",
    "```mermaid replace\nflowchart LR\nA --> B",
    "```mermaid replace\nflowchart LR\nA --> B\n```\n\n```mmd replace\nflowchart LR\nA --> C\n```",
  ])("keeps nested, unclosed or ambiguous replacement blocks as plain code", async (content) => {
    const validateReplacement = vi.fn(async () => true);
    const { parts } = await parseChatMarkdown(content, { validateReplacement });

    const html = markdownHtml(parts);
    expect(reviewable(parts)).toHaveLength(0);
    expect(validateReplacement).not.toHaveBeenCalled();
    expect(html).toContain("<pre><code>");
    expect(html).toContain("flowchart LR");
  });

  it.each(["  ...", "  …", "  %% remaining messages unchanged", "  %% resten av diagrammet är oförändrat"])(
    "blocks a proposed replacement with the omission marker %s",
    async (placeholder) => {
      const validateReplacement = vi.fn(async () => true);
      const { parts, issue } = await parseChatMarkdown(
        ["```mermaid replace", "sequenceDiagram", "  participant A", placeholder, "```"].join("\n"),
        { validateReplacement },
      );

      expect(reviewable(parts)).toHaveLength(0);
      expect(issue).toBe("excerpt");
      expect(validateReplacement).not.toHaveBeenCalled();
      expect(markdownHtml(parts)).toContain(placeholder.trim());
    },
  );

  it("reports incomplete legacy markup as an excerpt", async () => {
    const { issue, parts } = await parseChatMarkdown("```mermaid\nsequenceDiagram\n  participant A\n  ...\n```");
    expect(issue).toBe("excerpt");
    expect(reviewable(parts)).toHaveLength(0);
  });

  it("keeps interrupted or syntactically invalid output visible without an action", async () => {
    const content = "```mermaid replace\nsequenceDiagram\n  participant A\n```";
    const validateReplacement = vi.fn(async () => false);

    const interrupted = await parseChatMarkdown(content, { interrupted: true, validateReplacement });
    expect(interrupted.issue).toBe("interrupted");
    expect(reviewable(interrupted.parts)).toHaveLength(0);
    expect(markdownHtml(interrupted.parts)).toContain("participant A");
    expect(validateReplacement).not.toHaveBeenCalled();

    const invalid = await parseChatMarkdown(content, { validateReplacement });
    expect(invalid.issue).toBe("invalid");
    expect(reviewable(invalid.parts)).toHaveLength(0);
    expect(markdownHtml(invalid.parts)).toContain("participant A");
  });

  it("offers manual review of each ordinary Mermaid block in an otherwise conversational reply", async () => {
    const first = "flowchart LR\nA --> B";
    const second = "flowchart LR\nA --> C";
    const validateReplacement = vi.fn(async () => true);
    const { parts, issue } = await parseChatMarkdown([
      "**First option**", "", "```mermaid", first, "```", "",
      "**Second option**", "", "```mermaid", second, "```",
    ].join("\n"), { validateReplacement });

    expect(parts).toEqual([
      { kind: "markdown", html: "<p><strong>First option</strong></p>" },
      { kind: "example", code: first },
      { kind: "markdown", html: "<p><strong>Second option</strong></p>" },
      { kind: "example", code: second },
    ]);
    expect(issue).toBeUndefined();
    expect(validateReplacement).not.toHaveBeenCalled();
  });

  it("promotes a single ordinary block in propose mode after validating it", async () => {
    const code = "flowchart LR\nA --> B";
    const content = "```mermaid\n" + code + "\n```";
    const validateReplacement = vi.fn(async () => true);
    const { parts, issue } = await parseChatMarkdown(content, { mode: "propose", validateReplacement });

    expect(parts).toEqual([{ kind: "proposal", code }]);
    expect(issue).toBeUndefined();
    expect(validateReplacement).toHaveBeenCalledExactlyOnceWith(code);
  });

  it("does not choose among several unmarked blocks in propose mode", async () => {
    const { parts, issue } = await parseChatMarkdown(
      "```mermaid\nflowchart LR\nA --> B\n```\n\n```mermaid\nflowchart LR\nA --> C\n```",
      { mode: "propose" },
    );

    expect(issue).toBe("ambiguous");
    expect(reviewable(parts).map(({ kind }) => kind)).toEqual(["example", "example"]);
  });
});

describe("parseContextResponse", () => {
  it("extracts a complete Markdown replacement containing a diagram fence", () => {
    const source = "# New rules\n\n```mermaid\nflowchart LR\nA --> B\n```";
    const result = parseContextResponse("Updated.\n\n````markdown replace\n" + source + "\n````");

    expect(result).toEqual({ html: "<p>Updated.</p>", replacement: source, wrongTarget: false, examples: [] });
  });

  it.each(["markdown", "md", "", "text"])("offers a manual review of complete Markdown in a %s fence", (info) => {
    const result = parseContextResponse("```" + info + "\n# Example\n```");
    expect(result).toMatchObject({ replacement: undefined, examples: ["# Example"] });
  });

  it("keeps interrupted or unclosed replacements read-only", () => {
    expect(parseContextResponse("```markdown replace\n# Example\n```", true))
      .toMatchObject({ replacement: undefined, examples: [] });
    expect(parseContextResponse("```markdown\n# Example"))
      .toMatchObject({ replacement: undefined, examples: [] });
  });

  it("never offers a context replacement when a Mermaid replacement is also present", () => {
    const diagram = "```mermaid replace\nflowchart LR\nA --> B\n```";
    const mixed = "```markdown replace\n# Decisions\n```\n\n" + diagram;

    expect(parseContextResponse(diagram)).toMatchObject({ replacement: undefined, wrongTarget: true });
    expect(parseContextResponse(mixed)).toMatchObject({ replacement: undefined, wrongTarget: true });
  });
});

describe("Markdown blocks in saved conversations", () => {
  it.each(["markdown replace", "markdown", ""])("offers a file choice for an untargeted %s block", async (info) => {
    const code = "# Context\n\n- Keep this decision.";
    const validateReplacement = vi.fn(async () => true);
    const { parts } = await parseChatMarkdown("```" + info + "\n" + code + "\n```", { validateReplacement });

    expect(parts).toEqual([{ kind: "contextBlock", code }]);
    expect(validateReplacement).not.toHaveBeenCalled();
  });

  it("leaves interrupted Markdown and ordinary programming examples as rendered text", async () => {
    const interrupted = await parseChatMarkdown("```markdown replace\n# Context\n```", { interrupted: true });
    const example = await parseChatMarkdown("```typescript\nconst value = 2;\n```");
    expect(reviewable(interrupted.parts)).toEqual([]);
    expect(reviewable(example.parts)).toEqual([]);
  });
});
it("makes only valid references from the attached Markdown list interactive", async () => {
  const { parts } = await parseChatMarkdown([
    "[First](project-reference:1) [Invented](project-reference:3)",
    "[Traversal](project-reference:../notes.md)",
    '<button data-chat-reference="2">Forged HTML</button>',
  ].join("\n\n"), { referenceCount: 2 });
  const template = document.createElement("template");
  template.innerHTML = parts.flatMap(part => part.kind === "markdown" ? [part.html] : []).join("");
  expect([...template.content.querySelectorAll("button")].map(button => [button.textContent, button.dataset.chatReference]))
    .toEqual([["First", "1"]]);
  expect(template.content.querySelector("a")).toBeNull();
});
