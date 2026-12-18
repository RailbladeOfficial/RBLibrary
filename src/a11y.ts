/* =============================================================================
   ACCESSIBILITY HELPERS
   -----------------------------------------------------------------------------
   The small pieces the overlays share for screen readers and keyboards: what
   can take focus, whether something is on screen, ids for aria- links, names
   for icon-only buttons, and a hidden live region for announcements. Added in
   RBLibrary 0.5.0; the rules they serve are in docs/accessibility.md.
============================================================================= */

/** Everything that can take focus by Tab, before the checks below. */
const FOCUSABLE = "a, button, input, select, textarea, [tabindex], [contenteditable]";

/** True when the element is rendered: not display:none, not hidden, not
 *  inside something that is. A real page gives such an element no boxes. */
export function isShown(el: Element): boolean {
  return el.getClientRects().length > 0;
}

/** The elements inside `root` that Tab stops on, in page order. */
export function tabbables(root: Element): HTMLElement[] {
  return Array.from(root.querySelectorAll<HTMLElement>(FOCUSABLE)).filter((el) => {
    if ((el as HTMLButtonElement).disabled) return false;
    const tabindex = el.getAttribute("tabindex");
    if (tabindex !== null && Number(tabindex) < 0) return false;
    if (el.tagName === "A" && !el.hasAttribute("href") && tabindex === null) return false;
    if (el.hasAttribute("contenteditable") && el.getAttribute("contenteditable") === "false") return false;
    if ((el as HTMLInputElement).type === "hidden") return false;
    return isShown(el);
  });
}

let idCounter = 0;

/** The element's id, giving it one first if it has none. */
export function ensureId(el: HTMLElement, prefix: string): string {
  if (!el.id) el.id = `${prefix}-${++idCounter}`;
  return el.id;
}

/** True when a screen reader already has something to call this element. */
export function hasName(el: HTMLElement): boolean {
  return (
    !!el.getAttribute("aria-label")?.trim() ||
    el.hasAttribute("aria-labelledby") ||
    !!el.textContent?.trim()
  );
}

/** Gives an icon-only button a name: its title, or `fallback`. Its icons are
 *  hidden from screen readers, since the name now says what they show. Leaves
 *  a button that already has a name alone. */
export function nameIconButton(btn: HTMLElement, fallback: string): void {
  btn.querySelectorAll("svg").forEach((svg) => svg.setAttribute("aria-hidden", "true"));
  if (hasName(btn)) return;
  btn.setAttribute("aria-label", btn.title?.trim() || fallback);
}

/* -----------------------------------------------------------------------------
   ANNOUNCING

   A live region only speaks when its text CHANGES, and only if the region
   was already on the page when that happened. So each region is made once,
   empty, well before it's needed, and every announcement empties it first and
   writes the new text a moment later: the same message twice in a row ("Saved",
   "Saved") is then still read twice.
----------------------------------------------------------------------------- */

/** How long the region stays empty before the new text goes in. Long enough
 *  for NVDA and Narrator to notice the change, short enough not to lag. */
export const ANNOUNCE_DELAY_MS = 100;

/** The class that hides something from sight but not from screen readers
 *  (overlays/overlays.css). */
export const VISUALLY_HIDDEN = "rb-visually-hidden";

/** Makes a hidden live region on <body>: polite (role="status") for news,
 *  assertive (role="alert") for errors. */
export function makeLiveRegion(id: string, assertive: boolean): HTMLElement {
  const existing = document.getElementById(id);
  if (existing) return existing;
  const region = document.createElement("div");
  region.id = id;
  region.className = VISUALLY_HIDDEN;
  region.setAttribute("role", assertive ? "alert" : "status");
  region.setAttribute("aria-live", assertive ? "assertive" : "polite");
  region.setAttribute("aria-atomic", "true");
  document.body.appendChild(region);
  return region;
}

/** Puts `text` in `region` so it's read out, even if it's the same as last time. */
export function announceIn(region: HTMLElement, text: string): void {
  region.textContent = "";
  window.setTimeout(() => {
    region.textContent = text;
  }, ANNOUNCE_DELAY_MS);
}
