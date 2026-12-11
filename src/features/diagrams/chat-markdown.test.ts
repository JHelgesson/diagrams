// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { parseChatMarkdown } from "./chat-markdown";

describe("parseChatMarkdown", () => {
  it("formats assistant replies with lists, emphasis, links and code", () => {
    const { html } = parseChatMarkdown([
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

  it("keeps raw HTML as text and does not load images or unsafe links", () => {
    const { html } = parseChatMarkdown([
      '<img src="https://example.com/track" onerror="alert(1)">',
      "",
      "![Diagram](https://example.com/track)",
      "",
      "[Unsafe](javascript:alert(1))",
      "[Local](file:///private/tmp/file)",
    ].join("\n"));

    expect(html).toContain("&lt;img");
    expect(html).toContain("Diagram");
    expect(html).toContain("Unsafe");
    expect(html).not.toContain("<img");
    expect(html).not.toContain("href=");
  });

  it("extracts one complete Mermaid block and formats the surrounding text", () => {
    const { html, proposedCode } = parseChatMarkdown("**Ändring**\n\n~~~mermaid\nflowchart LR\nA --> B\n~~~\n\n*Klart*.");

    expect(proposedCode).toBe("flowchart LR\nA --> B");
    expect(html).toContain("<strong>Ändring</strong>");
    expect(html).toContain("<em>Klart</em>");
    expect(html).not.toContain("<pre>");
  });

  it.each([
    "````markdown\n```mermaid\nflowchart LR\nA --> B\n```\n````",
    "```mermaid\nflowchart LR\nA --> B",
    "```mermaid\nflowchart LR\nA --> B\n```\n\n```mmd\nflowchart LR\nA --> C\n```",
  ])("displays nested, incomplete or multiple Mermaid fences as code", (content) => {
    const { html, proposedCode } = parseChatMarkdown(content);

    expect(proposedCode).toBeUndefined();
    expect(html).toContain("<pre><code>");
    expect(html).toContain("flowchart LR");
  });
});
