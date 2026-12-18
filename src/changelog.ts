/* =============================================================================
   WHAT'S NEW: THE CHANGELOG, DRAWN
   -----------------------------------------------------------------------------
   Moved from Swiss RB Knife (plan step 4.9). Draws an app's CHANGELOG.json
   into the What's New window (about.ts opens it).

   THE FILE'S SHAPE: a list of releases, newest first. Each has a version
   ("0.9.0", no "v"), a date, and its changes: three groups (features,
   improvements, bugfixes), each a map of tool name to its lines. A tool's
   lines may be one string instead of a list.

   HOW MANY CHANGES counts LINES, not keys: the tools and the groups are
   headings. Counting anything else would call one line spread over four tools
   bigger than ten lines under one tool. The count sits by each release's
   toggle, so a collapsed release still says how big it is.

   ONLY THE NEWEST RELEASE STARTS OPEN. Each release's header is a heading
   with a toggle button in it: the button says whether it's open
   (aria-expanded) and which part it opens (aria-controls), and a click
   anywhere on the header works too. A closed release's content is inert, so
   a screen reader doesn't read what can't be seen.
============================================================================= */

import { h } from "./dom.ts";

/** One tool's lines in a group: a list, or a single line. */
export type ChangelogLines = string | string[];
export type ChangelogGroup = Record<string, ChangelogLines>;

export type ChangelogRelease = {
  version: string;
  date: string;
  changes: {
    features?: ChangelogGroup;
    improvements?: ChangelogGroup;
    bugfixes?: ChangelogGroup;
  };
};

/** The three groups, in the order they're shown, with their headings. */
export const CHANGELOG_GROUPS = [
  { key: "features", label: "Features" },
  { key: "improvements", label: "Improvements" },
  { key: "bugfixes", label: "Bug Fixes" },
] as const;

const CHEVRON_SVG = `<svg viewBox="0 0 16 16" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true"><path d="M4 6l4 4 4-4" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/></svg>`;

/** How many changes a group holds: its lines, not its tools. */
export function countChanges(group: ChangelogGroup | undefined): number {
  if (!group) return 0;
  return Object.values(group).reduce<number>((n, lines) => n + (Array.isArray(lines) ? lines.length : 1), 0);
}

/** How many changes a release holds, across its three groups. */
export function countRelease(release: ChangelogRelease): number {
  return CHANGELOG_GROUPS.reduce((n, { key }) => n + countChanges(release.changes?.[key]), 0);
}

/** Opens or closes one release, as clicking its header does. */
function setOpen(block: HTMLElement, open: boolean): void {
  const btn = block.querySelector<HTMLElement>(".changelog-toggle-btn");
  const content = block.querySelector<HTMLElement>(".changelog-version-content");
  block.classList.toggle("collapsed", !open);
  btn?.classList.toggle("rotated", !open);
  btn?.setAttribute("aria-expanded", String(open));
  if (content) {
    if (open) content.removeAttribute("inert");
    else content.setAttribute("inert", "");
  }
}

/** Back to how it opens: the newest release open, the rest closed. */
export function resetChangelog(body: HTMLElement): void {
  body.querySelectorAll<HTMLElement>(".changelog-version-block").forEach((block, i) => setOpen(block, i === 0));
}

let nextId = 0;

/** Draws every release into `body`, replacing what was there. */
export function renderChangelog(body: HTMLElement, releases: ChangelogRelease[]): void {
  body.replaceChildren();
  releases.forEach((v, index) => {
    const contentId = `rb-changelog-${++nextId}`;
    const total = countRelease(v);

    const toggle = h("button", {
      class: "changelog-toggle-btn",
      attrs: { type: "button", "aria-label": `Changes in v${v.version}`, "aria-controls": contentId, "aria-expanded": "true" },
    });
    toggle.innerHTML = CHEVRON_SVG;

    const count = h("span", { class: "changelog-version-count", text: `(${total})` });
    count.title = total === 1 ? "1 change in this release" : `${total} changes in this release`;

    const header = h(
      "div",
      { class: "changelog-version-header", attrs: { role: "heading", "aria-level": "3" } },
      h("span", { class: "changelog-version-number", text: `v${v.version}` }),
      h("span", { class: "changelog-version-date", text: v.date }),
      count,
      toggle,
    );

    const content = h("div", { id: contentId, class: "changelog-version-content" });
    for (const { key, label } of CHANGELOG_GROUPS) {
      const group = v.changes?.[key];
      if (!group || Object.keys(group).length === 0) continue;
      const heading = h("div", { class: `changelog-category-header ${key}`, text: label });
      heading.appendChild(h("span", { class: "changelog-category-count", text: `(${countChanges(group)})` }));
      const cat = h("div", { class: `changelog-category ${key}` }, heading);
      for (const [tool, lines] of Object.entries(group)) {
        const toolGroup = h("div", { class: "changelog-tool-group" }, h("div", { class: "changelog-tool-label", text: tool }));
        for (const text of Array.isArray(lines) ? lines : [lines]) toolGroup.appendChild(h("div", { class: "changelog-item", text }));
        cat.appendChild(toolGroup);
      }
      content.appendChild(cat);
    }

    const block = h("div", { class: "changelog-version-block" }, header, content);

    header.addEventListener("click", () => {
      if (block.classList.contains("collapsed")) {
        // Opening: animate to the content's real height, then let it go
        // fluid again once the height transition (not the fade) ends.
        setOpen(block, true);
        content.style.maxHeight = `${content.scrollHeight}px`;
        const onDone = (ev: Event): void => {
          if ((ev as TransitionEvent).propertyName !== "max-height") return;
          content.style.maxHeight = "";
          content.removeEventListener("transitionend", onDone);
        };
        content.addEventListener("transitionend", onDone);
        setTimeout(() => {
          body.scrollTo?.({ top: block.offsetTop - body.offsetTop, behavior: "smooth" });
        }, 350);
      } else {
        // Closing: pin the current height so there's a start value, then
        // collapse on the next frame.
        content.style.maxHeight = `${content.scrollHeight}px`;
        requestAnimationFrame(() => setOpen(block, false));
      }
    });

    setOpen(block, index === 0);
    body.appendChild(block);
  });
}
