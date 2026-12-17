import { invoke } from "@tauri-apps/api/core";
import "./markdown-print.css";

export async function printMarkdown(preview: HTMLElement, filename: string, signal: AbortSignal) {
  const article = document.createElement("article");
  article.className = "markdown-print-document";
  article.append(...Array.from(preview.childNodes, node => node.cloneNode(true)));
  const title = document.title;
  const cleanup = () => {
    if (!article.isConnected) return;
    article.remove();
    document.body.classList.remove("printing-markdown");
    document.title = title;
    window.removeEventListener("afterprint", cleanup);
    signal.removeEventListener("abort", cleanup);
  };
  window.addEventListener("afterprint", cleanup, { once: true });
  signal.addEventListener("abort", cleanup, { once: true });

  document.body.append(article);
  document.body.classList.add("printing-markdown");
  document.title = filename.replace(/\.(?:md|markdown)$/i, "");

  try {
    await Promise.all([
      document.fonts.ready,
      ...Array.from(article.querySelectorAll("img"), async image => {
        await image.decode().catch(() => {
          throw new Error(`The sketch “${image.alt}” could not be prepared for PDF export.`);
        });
      }),
    ]);
    if (!signal.aborted) await invoke("print_markdown");
  } catch (cause) {
    cleanup();
    throw cause;
  }
}
