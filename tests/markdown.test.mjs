/* =============================================================================
   MARKDOWN, FOR THE APP'S OWN DOCS
   -----------------------------------------------------------------------------
   src/markdown.ts, carried over from Swiss RB Knife. The bugs these guard:
   - a heading's id clashing with one of the app's own (ATTRIBUTION.md's
     "## Project" was "project", Time Tracker's field): ids carry "doc-";
   - a "#section" link leaving the app for the browser;
   - a link to public/THIRD_PARTY_LICENSES.md (its real path, for GitHub)
     falling through to the browser instead of opening its window;
   - a <https://...> autolink taken for an HTML block;
   - bullets with no list around them, so a screen reader can't count them.
   ========================================================================== */

import test from "node:test";
import assert from "node:assert/strict";

const { renderMarkdown, slugifyHeading, DOC_ANCHOR_PREFIX } = await import("../src/markdown.ts");

const docs = new Set(["README.md", "LICENSE", "THIRD_PARTY_LICENSES.md"]);
const md = (text) => renderMarkdown(text, (d) => docs.has(d));

test("headings get GitHub's ids, with the doc- prefix, and repeats are numbered", () => {
  assert.equal(DOC_ANCHOR_PREFIX, "doc-");
  assert.equal(slugifyHeading("Security & Privacy"), "security--privacy");
  assert.equal(slugifyHeading("The `npm test` [command](x)"), "the-npm-test-command");
  const html = md("## Project\n\n## Project");
  assert.match(html, /<h2 class="md-h2" id="doc-project">Project<\/h2>/);
  assert.match(html, /id="doc-project-1"/);
});

test("links to the app's docs open their window, public/ paths included", () => {
  assert.match(md("[read](README.md)"), /<a href="#" class="md-internal-link" data-doc="README.md">read<\/a>/);
  assert.match(md("[list](public/THIRD_PARTY_LICENSES.md)"), /data-doc="THIRD_PARTY_LICENSES.md"/);
});

test("section links stay in the window and other links go to the browser", () => {
  assert.match(md("[jump](#usage)"), /<a href="#usage" class="md-anchor-link">jump<\/a>/);
  assert.match(md("[site](https://example.com)"), /<a href="https:\/\/example.com" target="_blank">site<\/a>/);
  assert.match(md("[other](OTHER.md)"), /target="_blank"/, "a file that isn't one of the docs is a normal link");
});

test("bullets are one list, and a blank line ends it", () => {
  const html = md("- one\n- two\n\nAfter");
  assert.match(html, /<ul class="md-ul">\n<li class="md-li">one<\/li>\n<li class="md-li">two<\/li>\n<\/ul>/);
  assert.equal((html.match(/<ul/g) ?? []).length, 1);
  assert.match(md("- last"), /<\/ul>$/, "a list at the end of the file is closed");
  assert.match(md("- a\n## Next"), /<\/ul>\n<h2/, "a heading ends the list");
});

test("text is escaped, code blocks kept as written, and tables drawn", () => {
  assert.match(md("a < b & c"), /a &lt; b &amp; c/);
  assert.match(md("```\n<b>x</b>\n```"), /<div class="md-code-block"><code>&lt;b&gt;x&lt;\/b&gt;<\/code><\/div>/);
  const table = md("| A | B |\n| --- | --- |\n| 1 | 2 |");
  assert.match(table, /<table class='md-table'>\n<tr><th>A<\/th><th>B<\/th><\/tr>\n<tr><td>1<\/td><td>2<\/td><\/tr>\n<\/table>/);
});

test("raw HTML blocks pass through, nested ones whole, and autolinks don't count", () => {
  const html = md('<div align="center">\n<div>inner</div>\n**not bold**\n</div>\nafter');
  assert.match(html, /<div align="center">\n<div>inner<\/div>\n\*\*not bold\*\*\n<\/div>/);
  assert.match(html, /<p class="md-p">after<\/p>/);
  assert.match(md("<https://example.com>"), /<p class="md-p">&lt;https:\/\/example.com&gt;<\/p>/);
  assert.match(md("<div>\nnever closed"), /never closed$/, "an unclosed block still shows");
});

test("images are drawn before links, and runs of blank lines are one gap", () => {
  assert.match(md("![A shot](shot.png)"), /<img src="shot.png" alt="A shot" class="md-img" loading="lazy">/);
  assert.doesNotMatch(md("![A shot](shot.png)"), /!<a/);
  assert.equal((md("a\n\n\n\nb").match(/md-gap/g) ?? []).length, 1);
});
