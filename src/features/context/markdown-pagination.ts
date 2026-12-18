type Page = { content: HTMLElement; footer: HTMLElement };

function createPage(article: HTMLElement): Page {
  const page = document.createElement("section");
  page.className = "markdown-print-sheet";
  const content = document.createElement("div");
  content.className = "markdown-print-page-content";
  const footer = document.createElement("footer");
  footer.className = "markdown-print-page-number";
  page.append(content, footer);
  article.append(page);
  return { content, footer };
}

function tableFragment(table: HTMLTableElement, widths: number[]) {
  const fragment = table.cloneNode(false) as HTMLTableElement;
  fragment.classList.add("markdown-print-table-fragment");
  const columns = document.createElement("colgroup");
  const total = widths.reduce((sum, width) => sum + width, 0);
  for (const width of widths) {
    const column = document.createElement("col");
    column.style.width = `${100 * width / total}%`;
    columns.append(column);
  }
  fragment.append(columns);
  if (table.tHead) fragment.append(table.tHead.cloneNode(true));
  return { box: fragment, container: fragment.createTBody() };
}

function listFragment(list: HTMLOListElement | HTMLUListElement, first: number) {
  const fragment = list.cloneNode(false) as HTMLOListElement | HTMLUListElement;
  if (fragment instanceof HTMLOListElement) {
    fragment.start = (list as HTMLOListElement).start + first;
  }
  return { box: fragment, container: fragment };
}

/** Split the print copy at block, list item and table row boundaries. */
export function paginateMarkdown(article: HTMLElement) {
  const blocks = Array.from(article.children);
  const widths = new Map<HTMLTableElement, number[]>();
  for (const block of blocks) {
    if (block instanceof HTMLTableElement && block.rows.length) {
      widths.set(block, Array.from(block.rows[0].cells, cell => cell.getBoundingClientRect().width));
    }
  }

  article.replaceChildren();
  const pages = [createPage(article)];
  let page = pages[0];
  const headings: Element[] = [];
  const fits = () => page.content.scrollHeight <= page.content.clientHeight;
  const nextPage = () => {
    page = createPage(article);
    pages.push(page);
  };

  function place(block: Element, contents: Element[] = headings) {
    const hasContent = Boolean(page.content.childElementCount);
    page.content.append(...contents, block);
    if (!fits() && hasContent) {
      nextPage();
      page.content.append(...contents, block);
    }
    return fits();
  }

  function placeParts(parts: Element[], fragmentAt: (first: number) => { box: Element; container: Element }) {
    let fragment = fragmentAt(0);
    fragment.container.append(parts[0]);
    if (!place(fragment.box)) return false;
    for (let index = 1; index < parts.length; index++) {
      const part = parts[index];
      fragment.container.append(part);
      if (fits()) continue;
      part.remove();
      nextPage();
      fragment = fragmentAt(index);
      fragment.container.append(part);
      if (!place(fragment.box, [])) return false;
    }
    return true;
  }

  for (const block of blocks) {
    const isLabel = block.matches("p")
      && block.firstElementChild?.matches("strong")
      && block.textContent?.trim() === block.firstElementChild.textContent?.trim();
    if (block.matches("h1, h2, h3, h4, h5, h6") || isLabel) {
      headings.push(block);
      continue;
    }
    if (block instanceof HTMLTableElement && widths.has(block) && Array.from(block.tBodies).some(body => body.rows.length)) {
      const rows = Array.from(block.tBodies).flatMap(body => Array.from(body.rows));
      if (!placeParts(rows, () => tableFragment(block, widths.get(block)!))) return false;
    } else if ((block instanceof HTMLUListElement || block instanceof HTMLOListElement) && block.children.length) {
      if (!placeParts(Array.from(block.children), index => listFragment(block, index))) return false;
    } else if (!place(block)) {
      return false;
    }
    headings.length = 0;
  }
  const last = headings.pop();
  if (last && !place(last)) return false;

  pages.forEach(({ footer }, index) => {
    footer.textContent = `${index + 1} / ${pages.length}`;
  });
  return true;
}
