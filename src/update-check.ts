/* =============================================================================
   THE NEW-VERSION CHECK
   -----------------------------------------------------------------------------
   Moved from Swiss RB Knife (plan step 4.9). Opt-in and off by default: when
   the user turns it on, the app asks GitHub once per launch (and once at the
   moment it's turned on) whether a newer release exists. It never downloads
   or installs anything. The asking is the Rust half (rust/src/update_check.rs,
   the "update-check" feature); the app passes it in as `check`.

   Two kinds of output, the same split as Swiss RB Knife's reminders:
   - QUIET SIGNS, up for as long as a newer release exists that isn't
     ignored: a notice in About (with Ignore this Version), and whatever the
     app adds through onChange (SRBK: the pulsing About icon and a line on
     Home). Everything goes through one function, refresh().
   - ONE ANNOUNCEMENT per launch: a toast (Gentle) or a window (Aggressive),
     at most once, and only once startup is done (announceWhenReady), so it
     never lands on top of the license agreement.

   AVAILABLE means newer than BOTH the running version and the ignored one:
   a release newer than an ignored one shows up again; the ignored one stays
   quiet. Versions compare by number ("v0.10.0" is newer than "v0.9.0").

   A failed check is silent: offline, rate-limited, no release yet, a bad
   reply. Nothing shows, and the app carries on as if it hadn't asked.

   TURNING IT ON asks first (confirmEnable): a window says what the one
   network request is, and only Enable turns it on. The app keeps its own
   switch and setting; this only asks.

   The ids are Swiss RB Knife's old ones (updateNotice, ignoreVersionBackdrop,
   updateNotifyBackdrop, updateEnableBackdrop, ...); the styles are
   about/about.css and the overlays'.
============================================================================= */

import { BACK_SVG, CLOSE_SVG, h } from "./dom.ts";
import { Modal } from "./modal.ts";
import { flash } from "./toast.ts";
import type { About } from "./about.ts";

/** What the Rust check returns (rust/src/update_check.rs). */
export type ReleaseCheck = {
  /** The running version, e.g. "0.9.0". */
  current: string;
  /** The newest release's tag, e.g. "v0.9.1". */
  latest: string;
  /** The release's page. */
  html_url: string;
};

/** The last check's answer. `available` folds in both "newer than this one"
 *  and "newer than the ignored one". */
export type UpdateInfo = {
  current: string;
  latest: string;
  htmlUrl: string;
  available: boolean;
};

export type UpdateCheckOptions = {
  /** About, for the notice and for Ignore's way back. */
  about: About;
  /** Asks GitHub. Usually invoke("check_for_updates"). */
  check: () => Promise<ReleaseCheck>;
  /** Opens a web address in the browser. */
  openLink: (url: string) => void;
  /** Whether announcements open a window (Aggressive) rather than a toast. */
  aggressive: () => boolean;
  /** The version the user ignored, or "". */
  ignored: () => string;
  /** Remembers an ignored version. */
  setIgnored: (version: string) => Promise<void> | void;
  /** Shows a Gentle announcement and resolves once it has had the screen.
   *  Default: a toast, and a wait of its length plus a short gap. */
  nudge?: (message: string) => Promise<void>;
  /** Runs whenever the signs change, with the current answer (null when
   *  there's none). For the app's own signs. */
  onChange?: (info: UpdateInfo | null) => void;
  /** What Ignore This Version says, as paragraphs. */
  ignoreMessage?: (latest: string) => (string | HTMLElement)[];
  /** What the window that turns the check on says, as paragraphs. */
  enableMessage?: string[];
};

export type UpdateCheck = {
  /** Checks now and updates the signs. Never throws. `gentle` makes any
   *  announcement a toast, and lets it come before startup is done: for a
   *  check the user just asked for by turning it on. */
  run(gentle?: boolean): Promise<void>;
  /** Startup is done: announces now if a check has already found something,
   *  and resolves once the announcement is finished with the screen. */
  announceWhenReady(): Promise<void>;
  /** Asks before turning the check on. Resolves true only for Enable. */
  confirmEnable(): Promise<boolean>;
  /** The check was turned off: clears every sign and any announcement owed. */
  clear(): void;
  /** The last answer, or null. */
  readonly info: UpdateInfo | null;
};

/** Compares two "vX.Y.Z" strings by number. A leading v and spaces are
 *  ignored, missing parts count as 0 ("1.2" is "1.2.0"), and a part that
 *  isn't a number counts as 0. Above 0 when `a` is newer. */
export function compareVersions(a: string, b: string): number {
  const parse = (s: string): number[] =>
    s.trim().replace(/^v/i, "").split(".").map((p) => parseInt(p, 10) || 0);
  const pa = parse(a);
  const pb = parse(b);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const diff = (pa[i] ?? 0) - (pb[i] ?? 0);
    if (diff !== 0) return diff;
  }
  return 0;
}

/** How long a Gentle announcement's toast stays, and the gap after it. */
export const UPDATE_NUDGE_MS = 5000;
export const UPDATE_NUDGE_GAP_MS = 400;

const DEFAULT_ENABLE_MESSAGE = [
  "One network request to GitHub, on startup and once now, to check whether a newer release exists.",
  "Updates are never auto-downloaded or auto-installed. This is a notification, nothing more.",
  "It is the only time the app touches the network, and no personal data leaves your device. Turn it off at any time.",
];

function defaultIgnoreMessage(latest: string): (string | HTMLElement)[] {
  const p = h("p");
  p.append("Stops the update notice and the reminders for ", h("strong", { id: "ignoreVersionTag", text: latest }), ". A newer release brings them back.");
  return [p];
}

const defaultNudge = (message: string): Promise<void> => {
  flash(message, "success", UPDATE_NUDGE_MS);
  return new Promise((resolve) => setTimeout(resolve, UPDATE_NUDGE_MS + UPDATE_NUDGE_GAP_MS));
};

/** A small window: header (optional Back, title, optional X), paragraphs, and
 *  a row of buttons. Appended to <body>. */
function smallWindow(
  name: string,
  title: string,
  paragraphs: (string | HTMLElement)[],
  buttons: HTMLElement[],
  nav: { back?: string; close?: boolean } = {},
): HTMLElement {
  const head = h("div", { class: "modal-header" });
  if (nav.back) {
    const back = h("button", { id: `${name}Back`, class: "nav-back-btn modal-header-left", attrs: { type: "button", title: nav.back, "aria-label": nav.back } });
    back.innerHTML = BACK_SVG;
    head.appendChild(back);
  }
  head.appendChild(h("span", { text: title }));
  if (nav.close) {
    const close = h("button", { id: `${name}Close`, class: "modal-close-btn modal-header-right", attrs: { type: "button", "aria-label": "Close" } });
    close.innerHTML = CLOSE_SVG;
    head.appendChild(close);
  }
  // The paragraphs sit straight in the body, so its spacing applies, and are
  // read with the dialog (aria-describedby).
  const body = h("div", { class: "modal-body exit-modal-body" });
  const ids = paragraphs.map((p, i) => {
    const el = typeof p === "string" ? h("p", { text: p }) : p;
    el.id ||= `${name}Message${i}`;
    body.appendChild(el);
    return el.id;
  });
  body.appendChild(h("div", { class: "exit-modal-actions" }, ...buttons));
  const backdrop = h(
    "div",
    { id: `${name}Backdrop`, class: "modal-backdrop", style: "display: none;" },
    h("div", { id: `${name}Modal`, class: "modal", attrs: { "aria-describedby": ids.join(" ") } }, head, body),
  );
  document.body.appendChild(backdrop);
  return backdrop;
}

/** Builds the update check's notice and windows. Call once, at startup. */
export function setupUpdateCheck(opts: UpdateCheckOptions): UpdateCheck {
  const nudge = opts.nudge ?? defaultNudge;
  let info: UpdateInfo | null = null;
  /** Startup is done, so an announcement is fair game. */
  let ready = false;
  /** A check found something that hasn't been announced yet. */
  let owed = false;

  /* ── The notice in About ────────────────────────────────────────────── */

  const noticeLink = h("a", { id: "updateNoticeLink", attrs: { href: "#" } }) as HTMLAnchorElement;
  const noticeText = h("p", { class: "update-notice-text" });
  noticeText.append("Yo! A new version is available. Check out ", noticeLink, "!");
  const ignoreBtn = h("button", { id: "ignoreVersionBtn", class: "update-ignore-btn", text: "Ignore this Version", attrs: { type: "button" } });
  const notice = h("div", { id: "updateNotice", class: "update-notice" }, noticeText, ignoreBtn);
  notice.style.display = "none";
  opts.about.addNotice(notice);

  function refresh(): void {
    const on = info?.available ?? false;
    if (on && info) {
      noticeLink.textContent = info.latest;
      noticeLink.setAttribute("href", info.htmlUrl || "#");
      notice.style.display = "";
    } else {
      notice.style.display = "none";
    }
    opts.onChange?.(info);
  }

  /* ── Ignore This Version ────────────────────────────────────────────── */

  const ignoreConfirm = h("button", { id: "ignoreVersionConfirm", text: "Ignore this Version", attrs: { type: "button" } });
  const ignoreCancel = h("button", { id: "ignoreVersionCancel", class: "modal-cancel-btn", text: "Cancel", attrs: { type: "button" } });
  const message = opts.ignoreMessage ?? defaultIgnoreMessage;
  const ignoreBackdrop = smallWindow("ignoreVersion", "Ignore This Version", message(""), [ignoreConfirm, ignoreCancel], { back: "Back to About", close: true });
  const ignoreModal = new Modal(ignoreBackdrop);
  const ignoreBody = ignoreBackdrop.querySelector<HTMLElement>(".modal-body")!;

  /** Fills in the version: the message is rebuilt with it. */
  function fillIgnoreMessage(latest: string): void {
    const actions = ignoreBody.querySelector(".exit-modal-actions")!;
    for (const old of Array.from(ignoreBody.children)) if (old !== actions) old.remove();
    const parts = message(latest).map((p) => (typeof p === "string" ? h("p", { text: p }) : p));
    parts.forEach((p, i) => {
      p.id ||= `ignoreVersionMessage${i}`;
      ignoreBody.insertBefore(p, actions);
    });
    ignoreBackdrop.querySelector(".modal")!.setAttribute("aria-describedby", parts.map((p) => p.id).join(" "));
  }

  ignoreBtn.addEventListener("click", () => {
    if (info) fillIgnoreMessage(info.latest);
    opts.about.modal.close();
    ignoreModal.open();
  });
  const backToAbout = (): void => {
    ignoreModal.close();
    opts.about.open();
  };
  ignoreBackdrop.querySelector("#ignoreVersionBack")!.addEventListener("click", backToAbout);
  ignoreCancel.addEventListener("click", backToAbout);
  ignoreBackdrop.querySelector("#ignoreVersionClose")!.addEventListener("click", () => ignoreModal.close());
  ignoreConfirm.addEventListener("click", async () => {
    if (info) {
      // Remembered, then cleared here at once, so the signs drop now.
      await opts.setIgnored(info.latest);
      info = { ...info, available: false };
      refresh();
      flash("Version ignored", "success");
    }
    backToAbout();
  });

  /* ── The Aggressive announcement ────────────────────────────────────── */

  const notifyVersion = h("strong", { id: "updateNotifyVersion", text: "—" });
  const notifyCurrent = h("strong", { id: "updateNotifyCurrent", text: "—" });
  const notifyText = h("p");
  notifyText.append("Version ", notifyVersion, " is out. You're running ", notifyCurrent, ". Wanna go grab it?");
  const goBtn = h("button", { id: "updateNotifyGoBtn", text: "Sure, take me there", attrs: { type: "button" } });
  const laterBtn = h("button", { id: "updateNotifyLaterBtn", class: "modal-cancel-btn", text: "Nah, maybe later", attrs: { type: "button" } });
  const notifyBackdrop = smallWindow("updateNotify", "New Version Available", [notifyText], [goBtn, laterBtn]);
  let announced: (() => void) | null = null;
  const notifyModal = new Modal(notifyBackdrop, {
    // Every way out finishes the announcement, so the startup queue moves on.
    onClosed: () => {
      const done = announced;
      announced = null;
      done?.();
    },
  });
  goBtn.addEventListener("click", () => {
    notifyModal.close();
    if (info?.htmlUrl) opts.openLink(info.htmlUrl);
  });
  laterBtn.addEventListener("click", () => notifyModal.close());

  /** Announces what's owed, if the app is ready for it. Resolves once the
   *  announcement is done with the screen, or at once when there's nothing. */
  function announce(gentle = false): Promise<void> {
    if (!owed || !info?.available) return Promise.resolve();
    if (!gentle && !ready) return Promise.resolve();
    owed = false;
    if (opts.aggressive() && !gentle) {
      notifyVersion.textContent = info.latest;
      notifyCurrent.textContent = `v${info.current.replace(/^v/i, "")}`;
      notifyModal.open();
      return new Promise<void>((resolve) => (announced = resolve));
    }
    return nudge(`New version available: ${info.latest}`);
  }

  /* ── Turning it on ──────────────────────────────────────────────────── */

  const enableConfirm = h("button", { id: "updateEnableConfirm", text: "Enable Notifications", attrs: { type: "button" } });
  const enableCancel = h("button", { id: "updateEnableCancel", class: "modal-cancel-btn", text: "Cancel", attrs: { type: "button" } });
  const enableBackdrop = smallWindow("updateEnable", "Enable New Version Notifications", opts.enableMessage ?? DEFAULT_ENABLE_MESSAGE, [enableConfirm, enableCancel], { back: "Back to Settings", close: true });
  // No Escape: it would close the window without answering the question.
  const enableModal = new Modal(enableBackdrop, { closeOnEsc: false });
  const enableBack = enableBackdrop.querySelector<HTMLElement>("#updateEnableBack")!;
  const enableClose = enableBackdrop.querySelector<HTMLElement>("#updateEnableClose")!;

  function confirmEnable(): Promise<boolean> {
    return new Promise((resolve) => {
      // This question's listeners, all dropped once it's answered.
      const answered = new AbortController();
      const done = (yes: boolean): void => {
        if (answered.signal.aborted) return;
        answered.abort();
        enableModal.close();
        resolve(yes);
      };
      for (const b of [enableBack, enableCancel, enableClose]) b.addEventListener("click", () => done(false), { signal: answered.signal });
      enableConfirm.addEventListener("click", () => done(true), { signal: answered.signal });
      enableModal.open();
    });
  }

  /* ── Checking ───────────────────────────────────────────────────────── */

  async function run(gentle = false): Promise<void> {
    try {
      const raw = await opts.check();
      info = {
        current: raw.current,
        latest: raw.latest,
        htmlUrl: raw.html_url,
        available: compareVersions(raw.latest, raw.current) > 0 && compareVersions(raw.latest, opts.ignored()) > 0,
      };
    } catch {
      info = null; // silent by design
    }
    refresh();
    if (info?.available) {
      owed = true;
      // Not awaited: announceWhenReady waits for its own.
      void announce(gentle);
    }
  }

  return {
    run,
    announceWhenReady() {
      ready = true;
      return announce();
    },
    confirmEnable,
    clear() {
      info = null;
      owed = false;
      refresh();
    },
    get info() {
      return info;
    },
  };
}
