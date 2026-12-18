/* =============================================================================
   THE LICENSE AGREEMENT, ON FIRST LAUNCH
   -----------------------------------------------------------------------------
   Moved from Swiss RB Knife (plan step 4.9). The first time an app runs, and
   again whenever its license terms change, it shows the full license and asks
   for Accept or Decline before anything else. Decline quits the app. Accept
   is remembered, against the app's license version: an app bumps that version
   (any new string) when the terms change in a way that needs reading again.

   THE ANSWER BUTTONS WAIT FOR THE END. They stay off until the license has
   been scrolled to its end (or at once, when it's short enough to fit, or
   when it failed to load). The window can't be closed any other way: no
   Escape, no click outside it.

   ACCESSIBILITY, added as it moved. The license text can take focus (Tab
   reaches it), so a keyboard can scroll it with the arrow and Page keys, and
   the window says why its buttons are off: the note is read with the
   dialog, and changes when they come on.

   The ids are Swiss RB Knife's old ones (licenseAgreementBackdrop,
   licenseAgreementBody, licenseAcceptBtn, licenseDeclineBtn); the styles are
   in about/about.css.
============================================================================= */

import { h } from "./dom.ts";
import { Modal } from "./modal.ts";
import { VISUALLY_HIDDEN } from "./a11y.ts";

export type LicenseGateOptions = {
  /** The license terms' version. Changing it asks everyone again. */
  licenseVersion: string;
  /** Quits the app. What Decline does. */
  quit: () => void;
  /** Where the accepted version is remembered. */
  storageKey?: string;
  /** The window's title. Default "Agree to License". */
  title?: string;
  /** How long run() waits after Accept, so the window has faded before
   *  whatever comes next opens. Default 400 ms. */
  settleMs?: number;
};

export type LicenseGate = {
  /** True when this license version hasn't been accepted here yet. */
  needed(): boolean;
  /** Asks, if needed, and resolves once it's accepted (and the window has
   *  faded). Resolves at once when it isn't needed. */
  run(): Promise<void>;
  readonly modal: Modal;
};

export const DEFAULT_LICENSE_ACCEPTED_KEY = "rb-license-accepted-version";
const LOCKED_NOTE = "Scroll to the end of the license to accept or decline.";
const UNLOCKED_NOTE = "You can now accept or decline.";

/** Builds the agreement window (closed, on <body>). Call once, at startup. */
export function setupLicenseGate(opts: LicenseGateOptions): LicenseGate {
  const key = opts.storageKey ?? DEFAULT_LICENSE_ACCEPTED_KEY;
  const settleMs = opts.settleMs ?? 400;

  const body = h("div", {
    id: "licenseAgreementBody",
    class: "modal-body changelog-body license-agreement-body",
    attrs: { tabindex: "0", role: "region", "aria-label": "License text" },
  });
  body.appendChild(h("p", { class: "changelog-loading", text: "Loading..." }));
  const note = h("p", { id: "licenseAgreementNote", class: VISUALLY_HIDDEN, text: LOCKED_NOTE });
  const decline = h("button", { id: "licenseDeclineBtn", class: "danger-btn", text: "Decline", attrs: { type: "button" } }) as HTMLButtonElement;
  const accept = h("button", { id: "licenseAcceptBtn", class: "modal-cancel-btn license-accept-btn", text: "Accept", attrs: { type: "button" } }) as HTMLButtonElement;
  const footer = h("div", { class: "license-agreement-footer" }, decline, accept);
  const backdrop = h(
    "div",
    { id: "licenseAgreementBackdrop", class: "modal-backdrop", style: "display: none;" },
    h(
      "div",
      { id: "licenseAgreementModal", class: "modal license-agreement-modal", attrs: { "aria-describedby": "licenseAgreementNote" } },
      h("div", { class: "modal-header" }, h("span", { text: opts.title ?? "Agree to License" })),
      body,
      note,
      footer,
    ),
  );
  document.body.appendChild(backdrop);

  const modal = new Modal(backdrop, { closeOnBackdrop: false, closeOnEsc: false });

  function setLocked(locked: boolean): void {
    footer.classList.toggle("license-footer-locked", locked);
    accept.toggleAttribute("disabled", locked);
    decline.toggleAttribute("disabled", locked);
    note.textContent = locked ? LOCKED_NOTE : UNLOCKED_NOTE;
  }

  const atEnd = (): boolean => body.scrollHeight - body.scrollTop - body.clientHeight < 8;

  async function load(): Promise<void> {
    try {
      const res = await fetch("/LICENSE");
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      body.replaceChildren(h("pre", { class: "full-license-text", text: await res.text() }));
    } catch {
      body.replaceChildren(h("p", { class: "changelog-loading", text: "Could not load LICENSE file." }));
      setLocked(false); // nothing to scroll
      return;
    }
    const onScroll = (): void => {
      if (!atEnd()) return;
      setLocked(false);
      body.removeEventListener("scroll", onScroll);
    };
    body.addEventListener("scroll", onScroll);
    requestAnimationFrame(onScroll); // short enough to need no scrolling
  }

  let accepted: (() => void) | null = null;
  accept.addEventListener("click", () => {
    localStorage.setItem(key, opts.licenseVersion);
    modal.close();
    const done = accepted;
    accepted = null;
    done?.();
  });
  decline.addEventListener("click", () => opts.quit());

  const needed = (): boolean => localStorage.getItem(key) !== opts.licenseVersion;

  return {
    needed,
    async run() {
      if (!needed()) return;
      await new Promise<void>((resolve) => {
        accepted = resolve;
        setLocked(true);
        modal.open();
        void load();
      });
      await new Promise<void>((resolve) => setTimeout(resolve, settleMs));
    },
    modal,
  };
}
