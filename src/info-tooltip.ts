/* =============================================================================
   INFO BUBBLE: the short explanation behind an (i) button
   -----------------------------------------------------------------------------
   One of the two shapes an (i) can take, and the one for a sentence or two. The
   other, for an explanation with headings, is the info window in
   info-modal.ts. Moved from Swiss RB Knife's src/core/ in RBLibrary 0.4.0.

   ONE COMPONENT, OWNED HERE, used the same way everywhere:
   - In markup: `<button type="button" class="info-trigger-btn" data-tooltip="...">&#8505;</button>`
   - In code: `infoBubbleButton("...")`, which makes that same button.
   Nothing else is needed. Every such button in the app, whenever it was made,
   is handled by the one listener installed below, and every bubble has the one
   look in overlays/overlays.css (`.info-bubble`).

   Why it is owned so tightly: it used to be wired per tool, and the copies
   drifted. Kanban's flipped above its button near the bottom of the window and
   Auto-Backup's did not; App Settings kept a whole copy of its own that nothing
   closed with its window; each tool styled its own bubble, at two different
   widths. A tool now cannot do any of that, because a tool does nothing here.

   Imports nothing, so the Modal (which closes the
   bubble with its window) and any tool can pull it in without load-order
   worries.

   SCREEN READERS (RBLibrary 0.5.0): every (i), bubble or window, is named
   "More info" unless it has an aria-label or title of its own (the glyph
   alone reads as "information source"). A bubble (i) says whether its
   bubble is open (aria-expanded), and the bubble is a polite live region, so
   its text is read the moment it opens. A window (i) says it opens a dialog.
   Buttons are named as they appear: those in the page at startup, and any
   added later, through one MutationObserver.
============================================================================= */


/** The class every (i) button wears, bubble or window. */
export const INFO_BUTTON_CLASS = "info-trigger-btn";

/** The single bubble, made on first use and reused forever after. */
let bubble: HTMLDivElement | null = null;
/** Which button opened it, so clicking that same button closes it again. */
let openedBy: HTMLElement | null = null;

/** How far the bubble stays from the window's edges, and from its button. */
const EDGE_GAP = 8;
const BUTTON_GAP = 6;

/** What an (i) is called when nothing better is given. */
export const INFO_BUTTON_NAME = "More info";

/** How long the bubble's fade-out takes (overlays.css), after which its text
 *  is emptied so a screen reader browsing the page doesn't find it. */
const BUBBLE_FADE_MS = 150;

/** The bubble, made once and kept: as a live region it must be on the page
 *  before its first text goes in, or that first text isn't read. */
function getBubble(): HTMLDivElement {
  if (bubble) return bubble;
  bubble = document.createElement("div");
  bubble.className = "info-bubble";
  bubble.id = "rbInfoBubble";
  bubble.setAttribute("role", "status");
  bubble.setAttribute("aria-live", "polite");
  bubble.setAttribute("aria-atomic", "true");
  document.body.appendChild(bubble);
  return bubble;
}

/** Hides the bubble, if one is showing. Safe to call when none is. */
export function closeInfoTooltip(): void {
  openedBy?.setAttribute("aria-expanded", "false");
  openedBy = null;
  if (!bubble?.classList.contains("visible")) return;
  bubble.classList.remove("visible");
  const closing = bubble;
  window.setTimeout(() => {
    if (!closing.classList.contains("visible")) closing.textContent = "";
  }, BUBBLE_FADE_MS);
}

/** Names an (i) button for screen readers and marks what it opens. Leaves a
 *  name the app gave it alone. Safe to run on the same button again. */
export function labelInfoButton(btn: HTMLElement): void {
  if (!btn.getAttribute("aria-label")?.trim()) {
    btn.setAttribute("aria-label", btn.title?.trim() || INFO_BUTTON_NAME);
  }
  if (btn.dataset.tooltip !== undefined) {
    if (!btn.hasAttribute("aria-expanded")) btn.setAttribute("aria-expanded", "false");
    btn.setAttribute("aria-controls", "rbInfoBubble");
  } else if (btn.dataset.infoModal !== undefined) {
    btn.setAttribute("aria-haspopup", "dialog");
  }
}

/** Labels every (i) inside `root` (root included). */
export function labelInfoButtons(root: Element = document.body): void {
  if (root.matches?.(`.${INFO_BUTTON_CLASS}`)) labelInfoButton(root as HTMLElement);
  root.querySelectorAll<HTMLElement>(`.${INFO_BUTTON_CLASS}`).forEach(labelInfoButton);
}

let watchingButtons = false;

/** Labels the (i) buttons on the page now, and any added later. Run by both
 *  installers (this file's and info-modal.ts's); safe to run again. */
export function watchInfoButtons(): void {
  if (watchingButtons) return;
  watchingButtons = true;
  labelInfoButtons();
  if (typeof MutationObserver === "undefined") return;
  new MutationObserver((records) => {
    for (const r of records) {
      r.addedNodes.forEach((n) => {
        if (n instanceof HTMLElement) labelInfoButtons(n);
      });
    }
  }).observe(document.body, { childList: true, subtree: true });
}

/** Shows `text` under `btn`, or hides it if that button's bubble is already up. */
export function toggleInfoTooltip(btn: HTMLElement, text: string): void {
  if (openedBy === btn) {
    closeInfoTooltip();
    return;
  }
  const bubble = getBubble();
  openedBy?.setAttribute("aria-expanded", "false");
  bubble.textContent = text;
  bubble.classList.add("visible");

  /* Measured AFTER the text is set and the bubble is visible, so the clamping
     below works off the real rendered size rather than off zero. */
  const rect = btn.getBoundingClientRect();
  const width = bubble.offsetWidth;
  const height = bubble.offsetHeight;

  const left = Math.min(
    Math.max(EDGE_GAP, rect.left + rect.width / 2 - width / 2),
    window.innerWidth - width - EDGE_GAP,
  );
  // Flipped above the button when there is no room below, which there often is
  // not: these live in modals that can reach the bottom of the window.
  const top =
    rect.bottom + height + BUTTON_GAP + EDGE_GAP > window.innerHeight
      ? Math.max(EDGE_GAP, rect.top - height - BUTTON_GAP)
      : rect.bottom + BUTTON_GAP;

  bubble.style.left = `${left}px`;
  bubble.style.top = `${top}px`;
  openedBy = btn;
  labelInfoButton(btn);
  btn.setAttribute("aria-expanded", "true");
}

/** An (i) button that opens `text` in the bubble, for rows built in code. The
 *  same button the markup uses, so it is handled by the same listener. */
export function infoBubbleButton(
  text: string,
  /** label: what a screen reader calls it ("About Copy Speed"); "More info"
   *  (or the title) when left out. */
  opts: { title?: string; className?: string; label?: string } = {},
): HTMLButtonElement {
  const btn = document.createElement("button");
  btn.type = "button";
  btn.className = opts.className ? `${INFO_BUTTON_CLASS} ${opts.className}` : INFO_BUTTON_CLASS;
  btn.textContent = "ℹ";
  btn.dataset.tooltip = text;
  if (opts.title) btn.title = opts.title;
  if (opts.label) btn.setAttribute("aria-label", opts.label);
  labelInfoButton(btn);
  return btn;
}

/** The (i) a click landed on, if it was a bubble one. */
function bubbleButtonOf(target: EventTarget | null): HTMLElement | null {
  const el = target as Element | null;
  if (!el || typeof el.closest !== "function") return null;
  return el.closest<HTMLElement>(`.${INFO_BUTTON_CLASS}[data-tooltip]`);
}

let installed = false;

/**
 * Makes every bubble (i) in the app work. Called once at startup by the app.
 * Safe to call again.
 *
 * One click listener, in the CAPTURE phase so it runs before anything a tool
 * has on the row the button sits in: a click on an (i) opens or closes its
 * bubble and goes no further (a settings row or a card under it never sees
 * it), and a click anywhere else closes the bubble, which is how a popover is
 * expected to behave.
 */
export function installInfoBubbles(): void {
  if (installed) return;
  installed = true;
  getBubble();
  watchInfoButtons();
  document.addEventListener(
    "click",
    (e) => {
      const btn = bubbleButtonOf(e.target);
      if (!btn) {
        closeInfoTooltip();
        return;
      }
      e.stopPropagation();
      toggleInfoTooltip(btn, btn.dataset.tooltip ?? "");
    },
    true,
  );
  // A resize moves the button the bubble was measured against, so it would be
  // left pointing at nothing.
  window.addEventListener("resize", () => closeInfoTooltip());
  // Escape, which is how every popover is expected to be put away. Not
  // stopped: a window under the bubble still gets the same press and closes.
  // Closing a window by any other way closes its bubble too; the Modal does
  // that, since only it knows every way a window closes.
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape") closeInfoTooltip();
  });
}
