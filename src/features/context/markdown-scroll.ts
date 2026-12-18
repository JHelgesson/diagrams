type Pane = 0 | 1;
type ScrollPoint = readonly [source: number, preview: number];

export function matchingScrollTop(points: readonly ScrollPoint[], from: Pane, top: number) {
  const to = from === 0 ? 1 : 0;
  if (top <= 0) return 0;
  for (let index = 1; index < points.length; index++) {
    const next = points[index];
    if (top > next[from]) continue;
    const previous = points[index - 1];
    const progress = (top - previous[from]) / (next[from] - previous[from]);
    return previous[to] + progress * (next[to] - previous[to]);
  }
  return points.at(-1)?.[to] ?? 0;
}

function measureScrollPoints(source: HTMLElement, preview: HTMLElement, article: HTMLElement): ScrollPoint[] {
  const sourceMax = source.scrollHeight - source.clientHeight;
  const previewMax = preview.scrollHeight - preview.clientHeight;
  if (sourceMax <= 0 || previewMax <= 0) return [];

  const sourceOffset = source.getBoundingClientRect().top + source.clientTop - source.scrollTop;
  const previewOffset = preview.getBoundingClientRect().top + preview.clientTop - preview.scrollTop;
  const lines = source.querySelectorAll(".mermaid-line-number");
  const points: ScrollPoint[] = [[0, 0]];
  for (const marker of article.querySelectorAll<HTMLElement>("[data-markdown-line]")) {
    const line = lines[Number(marker.dataset.markdownLine) - 1];
    if (!line) continue;
    const sourceTop = line.getBoundingClientRect().top - sourceOffset;
    const previewTop = marker.getBoundingClientRect().top - previewOffset;
    const previous = points[points.length - 1];
    // Both positions must be reachable and strictly increase in either direction.
    if (sourceTop >= sourceMax || previewTop >= previewMax) break;
    if (sourceTop > previous[0] && previewTop > previous[1]) points.push([sourceTop, previewTop]);
  }
  points.push([sourceMax, previewMax]);
  return points;
}

export function syncMarkdownScroll(source: HTMLElement, preview: HTMLElement, article: HTMLElement, initialPane: Pane = 0) {
  const panes = [source, preview] as const;
  const knownTop = [source.scrollTop, preview.scrollTop];
  let from = initialPane;
  let points: ScrollPoint[] | undefined;
  let frame: number | undefined;

  function synchronize() {
    frame = undefined;
    points ??= measureScrollPoints(source, preview, article);
    if (!points.length) return;
    const to = from === 0 ? 1 : 0;
    const position = matchingScrollTop(points, from, panes[from].scrollTop);
    if (Math.abs(position - panes[to].scrollTop) < 0.5) return;
    panes[to].scrollTop = position;
    knownTop[to] = panes[to].scrollTop;
  }

  function remeasure() {
    points = undefined;
    frame ??= requestAnimationFrame(synchronize);
  }

  function onScroll(pane: Pane) {
    const element = panes[pane];
    const top = element.scrollTop;
    const previous = knownTop[pane];
    if (top === previous) return;
    knownTop[pane] = top;
    const bottom = element.scrollHeight - element.clientHeight;
    if (top >= bottom && previous > bottom) {
      // The pane became shorter and the browser clamped its scroll position.
      remeasure();
      return;
    }
    from = pane;
    frame ??= requestAnimationFrame(synchronize);
  }

  const sourceScrolled = () => onScroll(0);
  const previewScrolled = () => onScroll(1);
  source.addEventListener("scroll", sourceScrolled, { passive: true });
  preview.addEventListener("scroll", previewScrolled, { passive: true });
  const sizes = new ResizeObserver(remeasure);
  sizes.observe(source);
  sizes.observe(preview);
  sizes.observe(article);
  if (source.firstElementChild) sizes.observe(source.firstElementChild);
  const content = new MutationObserver(remeasure);
  content.observe(article, { childList: true });
  content.observe(source, { childList: true, subtree: true, characterData: true });
  remeasure();

  return () => {
    source.removeEventListener("scroll", sourceScrolled);
    preview.removeEventListener("scroll", previewScrolled);
    sizes.disconnect();
    content.disconnect();
    if (frame !== undefined) cancelAnimationFrame(frame);
  };
}
