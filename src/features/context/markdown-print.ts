import { invoke } from "@tauri-apps/api/core";
import "./markdown-print.css";

function copyLikeC4Views(preview: HTMLElement, article: HTMLElement) {
  const views = preview.querySelectorAll<HTMLElement>(".markdown-likec4 [data-likec4-instance]");
  const copies = article.querySelectorAll<HTMLElement>(".markdown-likec4 [data-likec4-instance]");
  views.forEach((view, index) => {
    if (!view.shadowRoot) return;
    const copy = copies[index];
    const root = copy.attachShadow({ mode: "open" });
    root.adoptedStyleSheets = view.shadowRoot.adoptedStyleSheets;
    root.append(...Array.from(view.shadowRoot.childNodes, node => node.cloneNode(true)));
    const { width, height } = view.getBoundingClientRect();
    if (width > 0 && height > 0) {
      // Retain the viewport that LikeC4 fitted, and fit it inside the printable A4 area.
      copy.style.width = `${width}px`;
      copy.style.height = `${height}px`;
      copy.style.zoom = String(Math.min(1, 650 / width, 640 / height));
    }
  });
}

export async function printMarkdown(preview: HTMLElement, filename: string, signal: AbortSignal) {
  const article = document.createElement("article");
  article.className = "markdown-print-document";
  article.append(...Array.from(preview.childNodes, node => node.cloneNode(true)));
  article.querySelectorAll("[data-markdown-line]").forEach(marker => marker.remove());
  copyLikeC4Views(preview, article);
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
