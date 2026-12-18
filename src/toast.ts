/* =============================================================================
   TOASTS: the short notice at the top of the window
   -----------------------------------------------------------------------------
   flash("Saved", "success") or flash("Couldn't save that file: ...", "error").
   Exactly two kinds, success and error; the wording rules are in
   docs/overlays.md. Moved from Swiss RB Knife's shell.ts in RBLibrary 0.4.0.
   The look is overlays/overlays.css (`#toastContainer`, `.toast`).

   What a toast does, in every app:
   - Up to MAX_TOASTS at once; a fifth pushes the oldest off.
   - Hovering pauses its countdown, and clicking it puts it away.
   - One that fires while the app isn't on screen (window unfocused, or the
     document hidden) waits, unstarted, for the user to come back; see
     setAppVisible() below.

   What each app hands over, through setupToasts(), because RBLibrary has no
   say in either yet: the sound a toast plays (playCue) and how to get the
   user's attention when one fires unseen (onUnseen, a taskbar flash in a
   Tauri app). Both default to doing nothing.

   The page needs one `<div id="toastContainer"></div>`. If the app's markup
   has none, one is added to <body> on the first toast.

   SCREEN READERS (RBLibrary 0.5.0): every toast is read out, through two
   hidden live regions made by setupToasts(): a success politely (after
   whatever is being read now), an error assertively (straight away). A toast
   fired while the app is out of sight is read when the user comes back, the
   same moment its countdown starts, since a screen reader only speaks for
   the window in front.
============================================================================= */

import { announceIn, makeLiveRegion } from "./a11y.ts";

export type ToastKind = "success" | "error";

export interface ToastOptions {
  /** Plays the toast's sound. Not called for a silent toast. Default: none. */
  playCue?: (kind: ToastKind) => void;
  /** Runs when a toast fires while the app isn't on screen, to draw the
   *  user back to it (Swiss RB Knife flashes the taskbar). Default: none. */
  onUnseen?: () => void;
}

/** The most toasts on screen at once. */
export const MAX_TOASTS = 4;

/** How long a toast stays when nothing says otherwise. */
export const DEFAULT_TOAST_MS = 5000;

/* A toast resuming because the user came back gets AT LEAST this much visible
   time, longer than the standard 5s, since attention was elsewhere and a
   just-expired-or-nearly-expired toast would otherwise vanish before it's
   even read. Only a floor: a toast whose own requested duration is already
   longer (e.g. an 8s error) keeps that instead. */
export const TOAST_RETURN_MS = 7000;

type ToastMeta = {
  id: number;
  timeout: ReturnType<typeof setTimeout> | null;
  /** The toast's own requested duration, untouched by pausing. The floor a
   *  return-from-away resume never shortens it below (see TOAST_RETURN_MS). */
  durationMs: number;
  remaining: number;
  startedAt: number;
  hovered: boolean;
  /** True only for a toast that fired while the app wasn't on screen and so
   *  has never been shown to the user yet. Its countdown hasn't started.
   *  Cleared the first time the app becomes visible, after which the toast
   *  is "seen" and leaving the app again no longer pauses it. */
  awaitingFirstView: boolean;
  /** Reads the toast out. Run when it's first on screen. */
  announce: () => void;
  dismiss: () => void;
};

let options: ToastOptions = {};
let toastMetas: ToastMeta[] = [];
let toastCounter = 0;
let container: HTMLElement | null = null;

/* The two live regions every toast is read through. Made early, by
   setupToasts() at startup, because a region only speaks for changes made
   after it's on the page. */
let politeRegion: HTMLElement | null = null;
let assertiveRegion: HTMLElement | null = null;

function makeRegions(): void {
  politeRegion ??= makeLiveRegion("toastAnnouncePolite", false);
  assertiveRegion ??= makeLiveRegion("toastAnnounceAssertive", true);
}

/** Reads `message` out: politely for a success, assertively for an error. */
function announceToast(message: string, type: ToastKind): void {
  makeRegions();
  announceIn(type === "error" ? assertiveRegion! : politeRegion!, message);
}

/** Sets what this app's toasts do beyond the standard. Call once at startup;
 *  a later call replaces the earlier options. Also starts watching whether
 *  the app is on screen, so a toast fired before the first flash() knows. */
export function setupToasts(opts: ToastOptions = {}): void {
  options = opts;
  makeRegions();
  watchVisibility();
}

function toastContainer(): HTMLElement {
  if (container) return container;
  let el = document.getElementById("toastContainer");
  if (!el) {
    el = document.createElement("div");
    el.id = "toastContainer";
    document.body.appendChild(el);
  }
  container = el;
  return el;
}

/* -----------------------------------------------------------------------------
   ON SCREEN OR NOT

   A toast that fires while the app isn't on screen (window unfocused
   (alt-tabbed away, covered by another window) or the document hidden
   (minimized)) doesn't start its countdown at all. It waits, and onUnseen
   runs, until the user comes back and can actually read it; the timer then
   starts with TOAST_RETURN_MS of fresh time, since a toast that expires the
   instant attention returns defeats the point of holding it.

   Only that FIRST view is waited for. Once a toast has been on screen its
   countdown just runs, and alt-tabbing away again does not pause it, a
   toast you've already seen shouldn't be able to outlive the moment it
   belongs to, and a toast fired while you're looking at the app was never
   waiting on anything to begin with.
----------------------------------------------------------------------------- */

let appVisible = true;
let watching = false;

function isAppVisible(): boolean {
  return document.visibilityState === "visible" && document.hasFocus();
}

function watchVisibility(): void {
  if (watching) return;
  watching = true;
  appVisible = isAppVisible();
  document.addEventListener("visibilitychange", () => setAppVisible(isAppVisible()));
  window.addEventListener("focus", () => setAppVisible(isAppVisible()));
  window.addEventListener("blur", () => setAppVisible(isAppVisible()));
}

function setAppVisible(visible: boolean): void {
  if (visible === appVisible) return;
  appVisible = visible;
  // Leaving no longer pauses anything: unseen toasts have no timer running to
  // pause, and seen ones are meant to keep counting down in the background.
  if (!visible) return;

  for (const meta of toastMetas) {
    if (meta.awaitingFirstView) {
      // Being on screen at last is what this toast was waiting for. Full fresh
      // time (never less than TOAST_RETURN_MS), and from here on it's an
      // ordinary toast that ignores visibility entirely.
      meta.awaitingFirstView = false;
      meta.remaining = Math.max(meta.durationMs, TOAST_RETURN_MS);
      meta.announce();
    }
    // Already counting down, leave it be. Hovered, mouseleave owns the
    // restart, and now reads the remaining set just above. The rest is a
    // toast left paused by a mouseleave that happened while the app was
    // away (which couldn't restart it then); this is where it recovers.
    if (meta.timeout !== null || meta.hovered) continue;
    meta.startedAt = Date.now();
    meta.timeout = setTimeout(meta.dismiss, meta.remaining);
  }
}

/** Displays a toast notification with optional type and duration.
 *  Plays the app's cue for it, enforces the MAX_TOASTS cap by evicting the
 *  oldest toast, and supports hover-to-pause and click-to-dismiss. A toast
 *  fired while the app is unfocused/hidden holds its countdown until the user
 *  is back to see it; once shown, it counts down regardless, see
 *  setAppVisible() above. */
export function flash(
  message: string,
  type: ToastKind = "success",
  durationMs = DEFAULT_TOAST_MS,
  /** Suppresses the toast's own cue. For callers that play their own audio for
   *  the same event (Swiss RB Knife's Countdown Timer alarm) where the toast
   *  sound would otherwise land on top of it as an extra, unasked-for
   *  repeat. */
  silent = false,
): void {
  watchVisibility();
  if (!silent) options.playCue?.(type);

  if (toastMetas.length >= MAX_TOASTS) {
    const oldest = toastMetas.shift()!;
    if (oldest.timeout !== null) clearTimeout(oldest.timeout);
    const oldEl = document.getElementById(`toast-${oldest.id}`);
    if (oldEl) oldEl.remove();
  }

  const id = ++toastCounter;
  const toast = document.createElement("div");
  toast.id = `toast-${id}`;
  toast.className = `toast ${type}`;
  toast.textContent = message;
  toastContainer().appendChild(toast);

  function dismiss(): void {
    meta.timeout = null;
    toastMetas = toastMetas.filter((m) => m.id !== id);
    toast.classList.add("hide");
    toast.addEventListener("animationend", () => toast.remove(), {
      once: true,
    });
  }

  const meta: ToastMeta = {
    id,
    timeout: null,
    durationMs,
    remaining: durationMs,
    startedAt: Date.now(),
    hovered: false,
    awaitingFirstView: !appVisible,
    announce: () => announceToast(message, type),
    dismiss,
  };

  function startTimer(ms: number): void {
    meta.remaining = ms;
    meta.startedAt = Date.now();
    meta.timeout = setTimeout(dismiss, ms);
  }

  toast.addEventListener("mouseenter", () => {
    meta.hovered = true;
    if (meta.timeout === null) return;
    clearTimeout(meta.timeout);
    meta.timeout = null;
    meta.remaining = Math.max(0, meta.remaining - (Date.now() - meta.startedAt));
  });

  toast.addEventListener("mouseleave", () => {
    meta.hovered = false;
    if (appVisible) startTimer(meta.remaining);
  });

  toast.addEventListener("click", dismiss);

  toastMetas.push(meta);
  if (appVisible) {
    // On screen when it fired, so it starts counting down straight away and
    // keeps doing so even if the user alt-tabs off mid-toast.
    startTimer(durationMs);
    meta.announce();
  } else {
    // Unseen, so no timer yet: setAppVisible(true) starts it on return with
    // TOAST_RETURN_MS of fresh time. The app draws attention meanwhile, so a
    // toast firing in the background (a backup finishing while alt-tabbed
    // away) doesn't go unnoticed.
    options.onUnseen?.();
  }
}
