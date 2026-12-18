/* =============================================================================
   MARKDOWN, FOR THE APP'S OWN DOCS
   -----------------------------------------------------------------------------
   Moved from Swiss RB Knife (plan step 4.9). Turns the app's own shipped
   documents (README.md, SECURITY.md, LICENSING.md and the rest) into HTML for
   the doc windows in about.ts. Those files are trusted: they ship with the app
   and are written by its author, so raw HTML blocks in them pass through.
   It is not for anything a user typed.

   What it reads: headings (# to ####), bold, italic, inline code, fenced code
   blocks, links, images, tables, blockquotes, bulleted lists, rules, and raw
   HTML blocks.

   LINKS GO ONE OF THREE WAYS.
   - A link to one of the app's own docs (README.md, LICENSE, ...) opens that
     doc's window instead of the browser: it becomes a.md-internal-link with
     the file in data-doc. A link written as public/<file> (the real path of a
     generated file, so it isn't dead on GitHub) counts as <file>.
   - A link to a heading on the same page ("#some-section") scrolls the
     window: a.md-anchor-link. See scrollToDocAnchor for why.
   - Anything else opens in the browser (target="_blank"); the app catches
     those and sends them through its own link opener.

   HEADINGS GET GITHUB'S IDS, with "doc-" in front, so a "#section" link
   written for GitHub lands on the same heading here, and a heading can never
   share an id with something in the app (ATTRIBUTION.md's "## Project" would
   otherwise be "project", already Time Tracker's project field).

   A run of bullets is one list (<ul class="md-ul">), so a screen reader says
   how many items it has. It used to be loose <li>s with no list around them.
============================================================================= */

/** Put in front of every id this renderer writes. */
export const DOC_ANCHOR_PREFIX = "doc-";

/** GitHub's heading id: inline syntax reduced to its text, anything that
 *  isn't a word character, space or hyphen dropped, and each space made a
 *  hyphen. Runs are deliberately NOT collapsed, as in github-slugger:
 *  "Security & Privacy" is "security--privacy". */
export function slugifyHeading(md: string): string {
  return md
    .replace(/\[([^\]]+)\]\([^)]+\)/g, "$1")
    .replace(/[`*_~]/g, "")
    .trim()
    .toLowerCase()
    .replace(/[^\w\s-]/g, "")
    .replace(/\s/g, "-");
}

/** Scrolls a doc window's body to the heading a "#section" link points at.
 *  Done here rather than by the browser because the body, not the page, is
 *  what scrolls, and a real navigation would hand the app's own address to
 *  the system browser instead of moving. A link to nothing does nothing;
 *  "#" alone goes back to the top. */
export function scrollToDocAnchor(body: HTMLElement, href: string): void {
  const id = href.slice(1);
  if (!id) {
    body.scrollTo({ top: 0, behavior: "smooth" });
    return;
  }
  const target = body.querySelector<HTMLElement>(`[id="${CSS.escape(DOC_ANCHOR_PREFIX + id)}"]`);
  if (!target) return;
  const top = target.getBoundingClientRect().top - body.getBoundingClientRect().top + body.scrollTop;
  body.scrollTo({ top, behavior: "smooth" });
}

/** Void elements never have a closing tag, so a line opening one is whole. */
const VOID_TAGS = new Set(["img", "br", "hr", "input", "meta", "link", "area", "base", "col", "embed", "source", "track", "wbr"]);

/** Tags treated as raw HTML blocks. A list, rather than "anything that looks
 *  like a tag", so Markdown's <https://example.com> autolink isn't taken for
 *  an "https" element. */
const HTML_BLOCK_TAGS = new Set([
  "p", "div", "span", "a", "table", "thead", "tbody", "tr", "td", "th", "figure", "figcaption",
  "picture", "video", "details", "summary", "center", "blockquote", "ul", "ol", "li", "pre",
  "code", "h1", "h2", "h3", "h4", "h5", "h6", "sub", "sup", "kbd", "samp",
]);

const escapeText = (s: string): string => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const escapeAttr = (s: string): string => escapeText(s).replace(/"/g, "&quot;");

/**
 * The document as HTML.
 * @param isInternalDoc says whether a link target (a file name such as
 *   "README.md") is one of the app's own docs, opened in its own window.
 */
export function renderMarkdown(md: string, isInternalDoc: (doc: string) => boolean = () => false): string {
  const lines = md.split("\n");
  const out: string[] = [];
  let inTable = false;
  let tableHeaderDone = false;
  let inList = false;
  let inCodeBlock = false;
  let codeLines: string[] = [];
  const usedHeadingIds = new Map<string, number>();
  let inHtmlBlock = false;
  let htmlBlockTag = "";
  let htmlBlockDepth = 0;
  let htmlLines: string[] = [];

  const inlineFormat = (s: string): string =>
    escapeText(s)
      .replace(/`([^`]+)`/g, "<code>$1</code>")
      .replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>")
      .replace(/\*([^*]+)\*/g, "<em>$1</em>")
      // Images before links, or ![alt](src) would match the link rule and
      // leave a stray "!".
      .replace(/!\[([^\]]*)\]\(([^)]+)\)/g, (_m, alt: string, src: string) => `<img src="${src}" alt="${alt.replace(/"/g, "&quot;")}" class="md-img" loading="lazy">`)
      .replace(/\[([^\]]+)\]\(([^)]+)\)/g, (_m, label: string, href: string) => {
        const doc = href.startsWith("public/") ? href.slice("public/".length) : href;
        if (isInternalDoc(doc)) return `<a href="#" class="md-internal-link" data-doc="${escapeAttr(doc)}">${label}</a>`;
        if (href.startsWith("#")) return `<a href="${href}" class="md-anchor-link">${label}</a>`;
        return `<a href="${href}" target="_blank">${label}</a>`;
      });

  /** Ends an open table or list before something else starts. */
  const closeBlocks = (keep: "table" | "list" | null): void => {
    if (inTable && keep !== "table") {
      out.push("</table>");
      inTable = false;
      tableHeaderDone = false;
    }
    if (inList && keep !== "list") {
      out.push("</ul>");
      inList = false;
    }
  };

  for (const raw of lines) {
    const line = raw.trimEnd();

    if (line.startsWith("```")) {
      if (!inCodeBlock) {
        closeBlocks(null);
        inCodeBlock = true;
        codeLines = [];
      } else {
        out.push(`<div class="md-code-block"><code>${escapeText(codeLines.join("\n"))}</code></div>`);
        inCodeBlock = false;
        codeLines = [];
      }
      continue;
    }
    if (inCodeBlock) {
      codeLines.push(raw);
      continue;
    }

    // Inside a raw HTML block: kept as written until its tag's depth is back
    // to zero, so the same tag can nest inside itself.
    if (inHtmlBlock) {
      htmlLines.push(raw);
      const opens = (line.match(new RegExp(`<${htmlBlockTag}(?:\\s[^>]*)?>`, "gi")) || []).length;
      const closes = (line.match(new RegExp(`</${htmlBlockTag}>`, "gi")) || []).length;
      htmlBlockDepth += opens - closes;
      if (htmlBlockDepth <= 0) {
        out.push(htmlLines.join("\n"));
        inHtmlBlock = false;
        htmlLines = [];
      }
      continue;
    }

    const htmlOpen = line.match(/^<([a-zA-Z][a-zA-Z0-9-]*)\b[^>]*>/);
    if (htmlOpen) {
      const tag = htmlOpen[1].toLowerCase();
      if (VOID_TAGS.has(tag) || HTML_BLOCK_TAGS.has(tag)) {
        closeBlocks(null);
        if (VOID_TAGS.has(tag) || new RegExp(`</${tag}>\\s*$`, "i").test(line)) {
          out.push(line);
        } else {
          inHtmlBlock = true;
          htmlBlockTag = tag;
          htmlBlockDepth = 1;
          htmlLines = [raw];
        }
        continue;
      }
    }

    const heading = line.match(/^(#{1,4})\s+(.*)/);
    if (heading) {
      closeBlocks(null);
      const level = heading[1].length;
      const base = slugifyHeading(heading[2]);
      let id = base;
      if (base) {
        const seen = usedHeadingIds.get(base) ?? 0;
        usedHeadingIds.set(base, seen + 1);
        if (seen > 0) id = `${base}-${seen}`;
      }
      out.push(`<h${level} class="md-h${level}"${id ? ` id="${DOC_ANCHOR_PREFIX}${id}"` : ""}>${inlineFormat(heading[2])}</h${level}>`);
      continue;
    }

    if (/^---+$/.test(line.trim())) {
      closeBlocks(null);
      out.push("<hr class='md-hr'>");
      continue;
    }

    if (line.startsWith("|")) {
      closeBlocks("table");
      if (!inTable) {
        inTable = true;
        tableHeaderDone = false;
        out.push("<table class='md-table'>");
      }
      if (/^\|[\s|:-]+\|$/.test(line)) {
        tableHeaderDone = true;
        continue;
      }
      const cells = line.split("|").slice(1, -1).map((c) => inlineFormat(c.trim()));
      const tag = tableHeaderDone ? "td" : "th";
      out.push(`<tr>${cells.map((c) => `<${tag}>${c}</${tag}>`).join("")}</tr>`);
      continue;
    }

    if (line.startsWith("> ")) {
      closeBlocks(null);
      out.push(`<blockquote class="md-blockquote">${inlineFormat(line.slice(2))}</blockquote>`);
      continue;
    }

    const bullet = line.match(/^[-*]\s+(.*)/);
    if (bullet) {
      closeBlocks("list");
      if (!inList) {
        inList = true;
        out.push(`<ul class="md-ul">`);
      }
      out.push(`<li class="md-li">${inlineFormat(bullet[1])}</li>`);
      continue;
    }

    // A blank line ends a table or a list, and leaves a marker that runs of
    // blank lines collapse into one small gap.
    if (line.trim() === "") {
      closeBlocks(null);
      out.push("<!--blank-->");
      continue;
    }

    closeBlocks(null);
    out.push(`<p class="md-p">${inlineFormat(line)}</p>`);
  }

  closeBlocks(null);
  // An unclosed HTML block shouldn't swallow the rest of the document.
  if (inHtmlBlock) out.push(htmlLines.join("\n"));

  return out.join("\n").replace(/(<!--blank-->\n?)+/g, '<div class="md-gap"></div>\n');
}
