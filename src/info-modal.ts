/* =============================================================================
   INFO WINDOW: the longer explanation behind an (i) button
   -----------------------------------------------------------------------------
   The other shape an (i) can take, for an explanation with headings and more
   than a sentence or two. The short one is the bubble in info-tooltip.ts.
   Moved from Swiss RB Knife's src/core/ in RBLibrary 0.4.0.

   ONE WINDOW for the whole app, refilled per button, so every info window has
   the same frame, header and close button. An app writes only the content:

     <button type="button" class="info-trigger-btn" data-info-modal="info-copy-speed">&#8505;</button>
     <template id="info-copy-speed" data-title="Copy Speed">
       <div class="info-section">...</div>
     </template>

   Nothing else is needed: the button is handled by the one listener installed
   below. In Swiss RB Knife these used to be three hand-built windows, each
   with its own copy of the frame and its own open and close wiring.

   The frame is `#infoModalBackdrop`, holding `#infoModalTitle` and
   `#infoModalBody`. An app may put it in its markup (Swiss RB Knife does);
   if the page has none, the same frame is built on first open.
============================================================================= */

import { Modal } from "./modal.ts";
import { INFO_BUTTON_CLASS, watchInfoButtons } from "./info-tooltip.ts";

const IS_DEV: boolean = (import.meta as unknown as { env?: { DEV?: boolean } }).env?.DEV === true;

let modal: Modal | null = null;

/** The close button's X, the same one every modal header uses. */
const CLOSE_ICON =
  '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round">' +
  '<line x1="18" y1="6" x2="6" y2="18" /><line x1="6" y1="6" x2="18" y2="18" /></svg>';

/** The frame, from the page's markup or built to the same shape. */
function frame(): HTMLElement {
  const existing = document.getElementById("infoModalBackdrop");
  if (existing) return existing;
  const make = (tag: string, className = "", id = ""): HTMLElement => {
    const e = document.createElement(tag);
    if (className) e.className = className;
    if (id) e.id = id;
    return e;
  };
  const backdrop = make("div", "modal-backdrop", "infoModalBackdrop");
  backdrop.style.display = "none";
  const panel = backdrop.appendChild(make("div", "modal info-modal"));
  const header = panel.appendChild(make("div", "modal-header"));
  header.appendChild(make("span", "modal-title", "infoModalTitle"));
  const close = header.appendChild(make("button", "modal-close-btn modal-header-right")) as HTMLButtonElement;
  close.type = "button";
  close.title = "Close";
  close.setAttribute("aria-label", "Close");
  close.setAttribute("data-modal-close", "");
  close.innerHTML = CLOSE_ICON; // a fixed icon, never anything from outside
  panel.appendChild(make("div", "modal-body info-body", "infoModalBody"));
  document.body.appendChild(backdrop);
  return backdrop;
}

function getModal(): Modal {
  if (!modal) modal = new Modal(frame());
  return modal;
}

/** Opens the info window with the content of `<template id={templateId}>`.
 *  Returns false, and opens nothing, when there is no such template. */
export function openInfoModal(templateId: string): boolean {
  const template = document.getElementById(templateId);
  if (!(template instanceof HTMLTemplateElement)) {
    // Silent in a production build, like the rest of an app's error-path logs.
    if (IS_DEV) console.warn(`[info-modal] no <template id="${templateId}">`);
    return false;
  }
  const m = getModal();
  document.getElementById("infoModalTitle")!.textContent = template.dataset.title ?? "";
  document.getElementById("infoModalBody")!.replaceChildren(template.content.cloneNode(true));
  m.open();
  return true;
}

let installed = false;

/** Makes every window (i) in the app work. Called once at startup by the
 *  app. Safe to call again. */
export function installInfoModals(): void {
  if (installed) return;
  installed = true;
  watchInfoButtons();
  document.addEventListener("click", (e) => {
    const el = e.target as Element | null;
    if (!el || typeof el.closest !== "function") return;
    const btn = el.closest<HTMLElement>(`.${INFO_BUTTON_CLASS}[data-info-modal]`);
    if (btn) openInfoModal(btn.dataset.infoModal!);
  });
}
