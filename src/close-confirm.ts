/* =============================================================================
   CLOSE CONFIRMATION: "are you sure?" on the X and on Alt+F4
   -----------------------------------------------------------------------------
   Moved from Swiss RB Knife (plan step 4.8). Closing the window, by the title
   bar's X, Alt+F4 or the taskbar, asks first. Quitting then writes out
   anything still waiting to be saved before the window goes.

   THE CONFIRMATION TAKES THE KEYBOARD (SRBK card #310). Alt+F4 is a keyboard
   action, so the answer to it should be one too. When the window opens, focus
   goes to the confirm button, so Enter or Space quits at once, and Tab (or
   Shift+Tab) moves between the two buttons and nowhere else. Backing out puts
   focus back where it was, so a half-typed field carries on.

   WHAT IS STILL WAITING TO BE WRITTEN WHEN YOU QUIT. Some parts of an app wait
   a moment after a change before saving it, so a burst of edits becomes one
   write. Quitting inside that moment used to lose whatever was queued, because
   the quit called two tools by name and every tool that grew a wait afterwards
   was not on the list. So it is a REGISTRY: anything with a save waiting
   registers a flush with flushOnQuit, and it is written out on the way past.
   Three rules, all about not trapping someone in the app:
     - the flushes run together, not one after another;
     - a flush that throws is logged and ignored;
     - a flush that hangs is abandoned at the deadline (two seconds by default).

   CLOSING WITHOUT ASKING. closeWithoutAsking lets an app skip the question
   when there is nothing to lose: Swiss RB Knife's lock screen, where nobody
   can reach the app's content yet.

   TWO DETAILS THAT EACH COST A BUG:
   - quit() stops listening for the close request before it closes, or the
     close would be caught and sent back to the confirmation. A flag covers a
     quit in the first frames of launch, before the listener is ready.
   - Tauri keeps a page's window listeners alive across a reload (Ctrl+R, F5).
     The stale one breaks closing on the reloaded page, so it is removed when
     the page unloads.

   It knows nothing about Tauri: the app passes its window (getCurrentWindow()
   has both calls this needs).
============================================================================= */

import { h } from "./dom.ts";
import { Modal } from "./modal.ts";

/** The two window calls this needs. Tauri's getCurrentWindow() has both. */
export type ClosableWindow = {
  onCloseRequested(handler: (event: { preventDefault(): void }) => void): Promise<() => void>;
  close(): Promise<void> | void;
};

export type CloseConfirmOptions = {
  window: ClosableWindow;
  /** The app's name, used in the default message. */
  appName: string;
  /** The window's title. Default "Close App". */
  title?: string;
  /** The question. Default "Close <appName>?". */
  message?: string;
  /** The button that quits. */
  confirmLabel?: string;
  /** The button that backs out. */
  cancelLabel?: string;
  /** True when closing needs no question right now. Checked on each close request. */
  closeWithoutAsking?: () => boolean;
  /** How long quitting waits for queued saves, in ms. */
  flushDeadlineMs?: number;
  /** Where to log a flush that failed. Optional. */
  log?: (what: string, err: unknown) => void;
};

export type CloseConfirm = {
  /** Asks. A second call while it is open only puts focus back on confirm. */
  open(): void;
  /** Backs out, as the cancel button does. */
  cancel(): void;
  /** Writes out what is queued (within the deadline), then closes the window. */
  quit(): Promise<void>;
  /** Registers something to write out before the window closes. `name` says
   *  whose it is in the log if it fails. Call once, from the part's setup. */
  flushOnQuit(name: string, flush: () => void | Promise<void>): void;
  readonly modal: Modal;
  readonly isOpen: boolean;
};

export const DEFAULT_QUIT_FLUSH_DEADLINE_MS = 2000;
/** Swiss RB Knife's wording, kept as the house default. */
export const DEFAULT_CLOSE_CONFIRM_LABEL = "Yup, we're done here.";
export const DEFAULT_CLOSE_CANCEL_LABEL = "Whoa! I didn't mean to click that!";

/** Builds the confirmation (closed, on <body>) and starts catching close
 *  requests. Call once, at startup. Ids match Swiss RB Knife's old markup:
 *  exitBackdrop, exitModal, exitConfirmBtn, exitCancelBtn. */
export function setupCloseConfirm(opts: CloseConfirmOptions): CloseConfirm {
  const deadline = opts.flushDeadlineMs ?? DEFAULT_QUIT_FLUSH_DEADLINE_MS;
  const log = opts.log ?? ((what, err) => console.error(what, err));

  const message = h("p", { id: "exitMessage", text: opts.message ?? `Close ${opts.appName}?` });
  const confirmBtn = h("button", {
    id: "exitConfirmBtn",
    attrs: { type: "button" },
    text: opts.confirmLabel ?? DEFAULT_CLOSE_CONFIRM_LABEL,
  }) as HTMLButtonElement;
  const cancelBtn = h("button", {
    id: "exitCancelBtn",
    class: "modal-cancel-btn",
    attrs: { type: "button" },
    text: opts.cancelLabel ?? DEFAULT_CLOSE_CANCEL_LABEL,
  }) as HTMLButtonElement;
  const backdrop = h(
    "div",
    { id: "exitBackdrop", class: "modal-backdrop", style: "display: none;" },
    h(
      "div",
      { id: "exitModal", class: "modal", attrs: { "aria-describedby": "exitMessage" } },
      h("div", { class: "modal-header" }, h("span", { text: opts.title ?? "Close App" })),
      h("div", { class: "modal-body exit-modal-body" }, message, h("div", { class: "exit-modal-actions" }, confirmBtn, cancelBtn)),
    ),
  );
  document.body.appendChild(backdrop);

  /** Where focus was when the confirmation opened, to give it back on cancel. */
  let returnFocus: HTMLElement | null = null;
  const modal = new Modal(backdrop, {
    onClosed: () => {
      const back = returnFocus;
      returnFocus = null;
      if (back?.isConnected) back.focus();
    },
  });

  function open(): void {
    if (modal.isOpen) {
      confirmBtn.focus();
      return;
    }
    const active = document.activeElement;
    returnFocus = active instanceof HTMLElement && active !== document.body ? active : null;
    modal.open();
    confirmBtn.focus();
  }

  function cancel(): void {
    modal.close();
  }

  /* Tab and Shift+Tab go back and forth between the two buttons only.
     It stops here: the modal's own Tab trap listens on the document, after
     this, and seeing focus already moved to the last button it sent it back
     to the first, so Tab from the quit button went nowhere. */
  backdrop.addEventListener("keydown", (e: Event) => {
    const k = e as KeyboardEvent;
    if (k.key !== "Tab" || k.ctrlKey || k.altKey || k.metaKey) return;
    k.preventDefault();
    k.stopPropagation();
    (document.activeElement === confirmBtn ? cancelBtn : confirmBtn).focus();
  });

  const flushes: { name: string; flush: () => void | Promise<void> }[] = [];

  /** Everything queued, written out, within the deadline. Never rejects. */
  async function flushAll(): Promise<void> {
    const all = Promise.allSettled(
      flushes.map(async ({ name, flush }) => {
        try {
          await flush();
        } catch (err) {
          log(`[close] ${name} could not write out what it had queued`, err);
        }
      }),
    );
    let timer: ReturnType<typeof setTimeout> | undefined;
    await Promise.race([all, new Promise<void>((resolve) => (timer = setTimeout(resolve, deadline)))]);
    clearTimeout(timer);
  }

  let allowClose = false;
  let unlisten: (() => void) | null = null;

  async function quit(): Promise<void> {
    await flushAll();
    allowClose = true;
    unlisten?.();
    unlisten = null;
    await opts.window.close();
  }

  confirmBtn.addEventListener("click", () => void quit());
  cancelBtn.addEventListener("click", cancel);

  opts.window
    .onCloseRequested((event) => {
      if (allowClose) return;
      if (opts.closeWithoutAsking?.()) {
        void quit();
        return;
      }
      event.preventDefault();
      open();
    })
    .then((u) => {
      unlisten = u;
    });

  window.addEventListener("beforeunload", () => {
    unlisten?.();
    unlisten = null;
  });

  return {
    open,
    cancel,
    quit,
    flushOnQuit: (name, flush) => {
      flushes.push({ name, flush });
    },
    modal,
    get isOpen() {
      return modal.isOpen;
    },
  };
}
