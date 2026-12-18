/* =============================================================================
   ABOUT, WHAT'S NEW AND THE DOC WINDOWS
   -----------------------------------------------------------------------------
   Moved from Swiss RB Knife (plan step 4.9). setupAbout() builds, closed and
   at the end of <body>:
     - About: the app's name and version, a What's New link, the copyright,
       links to its docs and its GitHub page. The update check (update-check.ts)
       adds its notice here, under the version.
     - What's New: CHANGELOG.json, drawn by changelog.ts. It can open by itself
       on the first launch of a new version (whatsNewIfNew).
     - Licensing & Attributions, with three tabs (LICENSING.md, ATTRIBUTION.md,
       THIRD_PARTY_LICENSES.md) and a button to the full license text.
     - The full license text (LICENSE).
     - README, Security Policy (SECURITY.md) and Contributing (CONTRIBUTING.md).
     - The screenshot viewer: a README picture, full size, with previous and
       next (buttons, or the Left and Right arrow keys) going round all of them.

   Each app supplies its own files; the way they're shown is shared. The files
   are fetched from the page's root (/README.md, /LICENSE, ...). An app serves
   them there with the rblibraryDocs() Vite plugin (vite/docs.mjs), except
   THIRD_PARTY_LICENSES.md, which the app generates into its public/ folder.

   HOW THE WINDOWS LEAD TO EACH OTHER. About's links replace About with the
   window they name; that window's Back arrow brings About back, and its X
   closes it outright. A link inside a doc to another doc (README.md,
   LICENSE, ...) opens that doc's window instead of the browser. The full
   license's Back returns to whichever window led to it. The screenshot
   viewer's Back returns to the README, scrolled to the picture last shown.

   EVERY OTHER LINK OPENS IN THE BROWSER, through the app's own opener
   (options.openLink), which should say so when it fails: a link that silently
   does nothing is how SRBK #252 went unnoticed. Links in rendered docs carry
   target="_blank"; the app catches those itself (SRBK's bindExternalLinks).

   THE IDS ARE SWISS RB KNIFE'S OLD ONES (aboutBackdrop, changelogBody,
   readmeModal, ...), so its themes and styles find the same elements. The
   styles are about/about.css.

   ACCESSIBILITY, added as it moved. Every window is a named dialog (Modal).
   Each doc's scrolling body can take focus (Tab reaches it), so the arrow and
   Page keys scroll it from the keyboard, and it's a region named after its
   window. The Licensing tabs say which one is showing (aria-pressed). The
   screenshot viewer's picture carries the screenshot's own description.
============================================================================= */

import { BACK_SVG, CLOSE_SVG, h } from "./dom.ts";
import { Modal, ModalTabs } from "./modal.ts";
import { renderMarkdown, scrollToDocAnchor } from "./markdown.ts";
import { renderChangelog, resetChangelog, type ChangelogRelease } from "./changelog.ts";

export type AboutOptions = {
  /** The app's name, as About shows it. */
  appName: string;
  /** The copyright line, e.g. "Copyright ©2026 Railblade". */
  copyright: string;
  /** The app's GitHub page. About's GitHub link goes here. */
  repoUrl: string;
  /** Opens a web address in the browser. Should report its own failures. */
  openLink: (url: string) => void;
  /** The license's short name. Default "GNU AGPL v3". */
  licenseName?: string;
  /** Where What's New remembers the last version it opened by itself. */
  whatsNewSeenKey?: string;
  /** Where to log a changelog that failed to load. */
  log?: (what: string, err: unknown) => void;
};

/** The tabs of Licensing & Attributions. */
export type LicensingTab = "license" | "attribution" | "thirdparty";

export type About = {
  /** Opens About. */
  open(): void;
  /** Shows the running version ("0.9.0") next to the app's name. */
  setVersion(version: string): void;
  /** Puts an element under the version line: the update check's notice. */
  addNotice(el: HTMLElement): void;
  /** Opens What's New. */
  openWhatsNew(): void;
  /** On the first launch of a version: opens What's New and resolves true
   *  once it's closed. Otherwise resolves false at once. */
  whatsNewIfNew(version: string): Promise<boolean>;
  /** Opens one of the app's docs by its file name ("README.md", "LICENSE",
   *  ...). Returns false for a name that isn't one. */
  openDoc(file: string): boolean;
  /** The file names openDoc knows. */
  readonly docFiles: readonly string[];
  readonly modal: Modal;
  readonly whatsNewModal: Modal;
};

export const DEFAULT_WHATS_NEW_SEEN_KEY = "rb-whats-new-seen-version";
export const DEFAULT_LICENSE_NAME = "GNU AGPL v3";

const NBSP_DOT = "\u00a0·\u00a0";

/** A window's header: an optional Back, the title, and the X. The back
 *  button's class differs between windows (Swiss RB Knife's styles), so the
 *  caller gives it. */
function header(title: HTMLElement | string, closeId: string, back?: { id: string; label: string; className?: string }): HTMLElement {
  const head = h("div", { class: "modal-header" });
  if (back) {
    const btn = h("button", {
      id: back.id,
      class: `${back.className ?? "modal-close-btn"} modal-header-left`,
      attrs: { type: "button", title: back.label, "aria-label": back.label },
    });
    btn.innerHTML = BACK_SVG;
    head.appendChild(btn);
  }
  head.appendChild(typeof title === "string" ? h("span", { text: title }) : title);
  const close = h("button", { id: closeId, class: "modal-close-btn modal-header-right", attrs: { type: "button", "aria-label": "Close" } });
  close.innerHTML = CLOSE_SVG;
  head.appendChild(close);
  return head;
}

/** A doc window's scrolling body, reachable with Tab so it can be scrolled
 *  from the keyboard, and named after its window. */
function docBody(id: string, label: string, extraClass = ""): HTMLElement {
  return h("div", {
    id,
    class: `modal-body changelog-body${extraClass ? ` ${extraClass}` : ""}`,
    attrs: { tabindex: "0", role: "region", "aria-label": label },
  });
}

const loading = (text = "Loading..."): HTMLElement => h("p", { class: "changelog-loading", text });

/** A doc window: backdrop, panel, header, body. Appended to <body>. */
function docWindow(name: string, title: string, body: HTMLElement, backLabel: string, panelClass = "", aboveBody?: HTMLElement): HTMLElement {
  body.appendChild(loading());
  const panel = h("div", { id: `${name}Modal`, class: `modal${panelClass ? ` ${panelClass}` : ""}` }, header(title, `${name}Close`, { id: `${name}Back`, label: backLabel }));
  if (aboveBody) panel.appendChild(aboveBody);
  panel.appendChild(body);
  const backdrop = h("div", { id: `${name}Backdrop`, class: "modal-backdrop", style: "display: none;" }, panel);
  document.body.appendChild(backdrop);
  return backdrop;
}

async function fetchText(url: string): Promise<string> {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.text();
}

/** Builds About and every window it leads to. Call once, at startup. */
export function setupAbout(opts: AboutOptions): About {
  const licenseName = opts.licenseName ?? DEFAULT_LICENSE_NAME;
  const seenKey = opts.whatsNewSeenKey ?? DEFAULT_WHATS_NEW_SEEN_KEY;
  const log = opts.log ?? ((what, err) => console.error(what, err));
  const btnOf = (id: string): HTMLElement => document.getElementById(id)!;

  /* ── About ──────────────────────────────────────────────────────────── */

  const link = (id: string, text: string): HTMLElement => h("a", { id, text, attrs: { href: "#" } });
  const versionEl = h("span", { id: "appVersion" });
  const nameLine = h("strong");
  nameLine.append(`${opts.appName} `, versionEl);
  const versionLine = h("p");
  versionLine.append(nameLine, " (", link("changelogLink", "What's New"), ")");
  const docsLine = h("p");
  docsLine.append(link("readmeLink", "Readme"), NBSP_DOT, link("licensingLink", "Licensing & Attributions"));
  const policyLine = h("p");
  policyLine.append(link("securityLink", "Security"), NBSP_DOT, link("contributingLink", "Contributing"));
  const aboutBody = h(
    "div",
    { class: "modal-body" },
    versionLine,
    h("span", { text: "\u00a0" }),
    h("p", { text: opts.copyright }),
    h("span", { text: "\u00a0" }),
    docsLine,
    policyLine,
    h("p", {}, h("a", { text: "GitHub", attrs: { href: opts.repoUrl } })),
  );
  const aboutBackdrop = h(
    "div",
    { id: "aboutBackdrop", class: "modal-backdrop", style: "display: none;" },
    h("div", { id: "aboutModal", class: "modal" }, header("About", "aboutClose"), aboutBody),
  );
  document.body.appendChild(aboutBackdrop);
  const aboutModal = new Modal(aboutBackdrop);
  btnOf("aboutClose").addEventListener("click", () => aboutModal.close());

  /** The About links that open a window here, by id. */
  const aboutLinks: Record<string, () => void> = {
    changelogLink: () => openWhatsNew(),
    licensingLink: () => openLicensing(),
    readmeLink: () => readme.open(),
    securityLink: () => security.open(),
    contributingLink: () => contributing.open(),
  };

  // About's own links replace it with their window; any other link in it
  // (GitHub, the update notice's release) opens in the browser.
  aboutBackdrop.addEventListener("click", (e) => {
    const anchor = (e.target as HTMLElement).closest?.("a") as HTMLAnchorElement | null;
    if (!anchor) return;
    e.preventDefault();
    const own = aboutLinks[anchor.id];
    if (own) {
      aboutModal.close();
      own();
      return;
    }
    const href = anchor.getAttribute("href");
    if (href && href !== "#") opts.openLink(href);
  });

  /** Back arrows return to About. */
  const backToAbout = (modal: Modal) => () => {
    modal.close();
    aboutModal.open();
  };

  /* ── What's New ─────────────────────────────────────────────────────── */

  const changelogBody = docBody("changelogBody", "What's New");
  const changelogBackdrop = docWindow("changelog", "What's New", changelogBody, "Back to About");
  let changelogLoaded = false;
  let whenWhatsNewCloses: (() => void) | null = null;
  const whatsNewModal = new Modal(changelogBackdrop, {
    onOpen: () => void loadChangelog(),
    onClosed: () => {
      resetChangelog(changelogBody);
      const done = whenWhatsNewCloses;
      whenWhatsNewCloses = null;
      done?.();
    },
  });
  btnOf("changelogBack").addEventListener("click", backToAbout(whatsNewModal));
  btnOf("changelogClose").addEventListener("click", () => whatsNewModal.close());

  async function loadChangelog(): Promise<void> {
    if (changelogLoaded) return;
    try {
      const res = await fetch("/CHANGELOG.json");
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      renderChangelog(changelogBody, (await res.json()) as ChangelogRelease[]);
      changelogLoaded = true;
    } catch (err) {
      log("Changelog load failed:", err);
      changelogBody.replaceChildren(loading("Failed to load changelog."));
    }
  }

  function openWhatsNew(): void {
    whatsNewModal.open();
  }

  function whatsNewIfNew(version: string): Promise<boolean> {
    if (localStorage.getItem(seenKey) === version) return Promise.resolve(false);
    localStorage.setItem(seenKey, version);
    return new Promise<boolean>((resolve) => {
      whenWhatsNewCloses = () => resolve(true);
      openWhatsNew();
    });
  }

  /* ── Licensing & Attributions ───────────────────────────────────────── */

  const licensingBody = docBody("licensingBody", "Licensing & Attributions");
  const tab = (id: LicensingTab, text: string, active = false): HTMLElement =>
    h("button", { class: `modal-tab${active ? " active" : ""}`, text, attrs: { type: "button", "data-tab": id, "aria-pressed": String(active) } });
  const licensingTabStrip = h(
    "div",
    { class: "modal-tabs licensing-tabs", attrs: { role: "group", "aria-label": "Licensing sections" } },
    tab("license", "Licensing", true),
    tab("attribution", "Attributions"),
    tab("thirdparty", "Third-Party"),
  );
  const licensingBackdrop = docWindow("licensing", "Licensing & Attributions", licensingBody, "Back to About", "licensing-modal", licensingTabStrip);

  const LICENSING_FILES: Record<LicensingTab, string> = {
    license: "/LICENSING.md",
    attribution: "/ATTRIBUTION.md",
    thirdparty: "/THIRD_PARTY_LICENSES.md",
  };
  const licensingCache: Partial<Record<LicensingTab, string>> = {};
  let activeTab: LicensingTab = "license";

  // All three tabs load into the one body, so they share a pane.
  const licensingTabs = new ModalTabs<LicensingTab>({
    scope: "#licensingBackdrop",
    key: "tab",
    panes: { license: "licensingBody", attribution: "licensingBody", thirdparty: "licensingBody" },
    onActivate: (t) => {
      activeTab = t;
      licensingBackdrop.querySelectorAll<HTMLElement>(".modal-tab").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.tab === t)));
      void loadLicensingTab(t);
    },
  });
  const licensingModal = new Modal(licensingBackdrop, { tabs: licensingTabs });
  btnOf("licensingBack").addEventListener("click", backToAbout(licensingModal));
  btnOf("licensingClose").addEventListener("click", () => licensingModal.close());

  function openLicensing(t: LicensingTab = "license"): void {
    licensingTabs.select(t);
    licensingModal.open();
  }

  async function loadLicensingTab(t: LicensingTab): Promise<void> {
    const cached = licensingCache[t];
    if (cached === undefined) {
      licensingBody.replaceChildren(loading());
      try {
        const html = renderMarkdown(await fetchText(LICENSING_FILES[t]), isDoc);
        licensingCache[t] = html;
        if (activeTab !== t) return; // another tab was chosen while this loaded
        licensingBody.innerHTML = html;
      } catch {
        if (activeTab !== t) return;
        licensingBody.replaceChildren(loading("Could not load file."));
      }
    } else {
      licensingBody.innerHTML = cached;
    }
    if (t === "license") addFullLicenseButton();
    licensingBody.scrollTop = 0;
  }

  /** "View Full License Text", under the Licensing tab. */
  function addFullLicenseButton(): void {
    licensingBody.querySelector(".full-license-btn")?.remove();
    const btn = h("button", { class: "modal-cancel-btn full-license-btn", text: `View Full License Text (${licenseName})`, attrs: { type: "button" } });
    btn.addEventListener("click", () => {
      const from = activeTab;
      licensingModal.close();
      fullLicenseReturn = () => openLicensing(from);
      fullLicense.open();
    });
    licensingBody.appendChild(btn);
  }

  /* ── Full license text ──────────────────────────────────────────────── */

  const fullLicenseBody = docBody("fullLicenseBody", `${licenseName}: Full License Text`, "full-license-body");
  const fullLicenseBackdrop = docWindow("fullLicense", `${licenseName}: Full License Text`, fullLicenseBody, "Back to Licensing");
  let fullLicenseLoaded = false;
  /** Reopens whichever window led to the full license (README, Licensing...). */
  let fullLicenseReturn: (() => void) | null = null;
  const fullLicenseModal = new Modal(fullLicenseBackdrop, {
    onOpen: async () => {
      if (fullLicenseLoaded) return;
      try {
        const text = await fetchText("/LICENSE");
        fullLicenseBody.replaceChildren(h("pre", { class: "full-license-text", text }));
        fullLicenseLoaded = true;
      } catch {
        fullLicenseBody.replaceChildren(loading("Could not load LICENSE file."));
      }
    },
  });
  const fullLicense = { open: () => fullLicenseModal.open() };
  btnOf("fullLicenseBack").addEventListener("click", () => {
    const ret = fullLicenseReturn;
    fullLicenseReturn = null;
    fullLicenseModal.close();
    ret?.();
  });
  btnOf("fullLicenseClose").addEventListener("click", () => {
    fullLicenseReturn = null;
    fullLicenseModal.close();
  });

  /* ── README, Security, Contributing ─────────────────────────────────── */

  type DocWindow = { open(): void; close(): void; modal: Modal; body: HTMLElement };

  /** One single-document window: fetched once (a failed load tries again on
   *  the next open), Back to About, and its links routed onward. */
  function simpleDoc(name: string, title: string, file: string, label: string): DocWindow {
    const body = docBody(`${name}Body`, title);
    const backdrop = docWindow(name, title, body, "Back to About");
    let loaded = false;
    const modal = new Modal(backdrop, {
      onOpen: async () => {
        if (loaded) return;
        try {
          body.innerHTML = renderMarkdown(await fetchText(file), isDoc);
          loaded = true;
        } catch {
          body.replaceChildren(loading(`Could not load ${label}.`));
        }
      },
    });
    const win: DocWindow = { open: () => modal.open(), close: () => modal.close(), modal, body };
    btnOf(`${name}Back`).addEventListener("click", backToAbout(modal));
    btnOf(`${name}Close`).addEventListener("click", () => modal.close());
    return win;
  }

  const readme = simpleDoc("readme", "README", "/README.md", "README.md");
  const security = simpleDoc("security", "Security Policy", "/SECURITY.md", "SECURITY.md");
  const contributing = simpleDoc("contributing", "Contributing", "/CONTRIBUTING.md", "CONTRIBUTING.md");

  /* ── Links between the docs ─────────────────────────────────────────── */

  const DOCS: Record<string, () => void> = {
    "LICENSING.md": () => openLicensing("license"),
    LICENSE: () => fullLicense.open(),
    "ATTRIBUTION.md": () => openLicensing("attribution"),
    "THIRD_PARTY_LICENSES.md": () => openLicensing("thirdparty"),
    "README.md": () => readme.open(),
    "SECURITY.md": () => security.open(),
    "CONTRIBUTING.md": () => contributing.open(),
  };
  function isDoc(file: string): boolean {
    return Object.prototype.hasOwnProperty.call(DOCS, file);
  }

  /** A "#section" link in `body`: scrolls it. True when it was one. */
  function handleAnchor(e: Event, body: HTMLElement): boolean {
    const jump = (e.target as HTMLElement).closest?.("a.md-anchor-link") as HTMLAnchorElement | null;
    if (!jump) return false;
    e.preventDefault();
    scrollToDocAnchor(body, jump.getAttribute("href") ?? "");
    return true;
  }

  /** The doc a link inside a body names, or null for any other link. */
  function docLinkTarget(e: Event): string | null {
    const anchor = (e.target as HTMLElement).closest?.("a.md-internal-link") as HTMLAnchorElement | null;
    if (!anchor) return null;
    e.preventDefault();
    const doc = anchor.dataset.doc ?? "";
    return isDoc(doc) ? doc : null;
  }

  // Licensing: LICENSE replaces it (and Back returns to the same tab); the
  // other licensing docs just switch the tab.
  licensingBody.addEventListener("click", (e) => {
    if (handleAnchor(e, licensingBody)) return;
    const doc = docLinkTarget(e);
    if (!doc) return;
    if (doc === "LICENSE") {
      const from = activeTab;
      licensingModal.close();
      fullLicenseReturn = () => openLicensing(from);
      fullLicense.open();
    } else {
      DOCS[doc]();
    }
  });

  /** A simple doc's links: close it, open the target, and make the full
   *  license's Back come back here. */
  function routeDocLinks(win: DocWindow, before?: (e: Event) => boolean): void {
    win.body.addEventListener("click", (e) => {
      if (before?.(e)) return;
      if (handleAnchor(e, win.body)) return;
      const doc = docLinkTarget(e);
      if (!doc) return;
      win.close();
      if (doc === "LICENSE") fullLicenseReturn = win.open;
      DOCS[doc]();
    });
  }
  routeDocLinks(security);
  routeDocLinks(contributing);

  /* ── The screenshot viewer ──────────────────────────────────────────── */

  // README wraps each screenshot in a link to the file, so GitHub can open it
  // full size. In the installed app that address is the app's own and no
  // browser can load it, so a click on a screenshot (or anywhere in its link:
  // the spaces around the <img> are text inside the <a>) opens it here.
  routeDocLinks(readme, (e) => {
    const target = e.target as HTMLElement;
    const img =
      (target.closest?.("img.md-img") as HTMLImageElement | null) ??
      ((target.closest?.("a") as HTMLElement | null)?.querySelector("img.md-img") as HTMLImageElement | null) ??
      null;
    if (!img) return false;
    e.preventDefault();
    showScreenshot(img);
    lightboxModal.open();
    return true;
  });

  const lightboxTitle = h("span", { id: "imageLightboxTitle" });
  const lightboxImg = h("img", { id: "imageLightboxImg", attrs: { alt: "" } }) as HTMLImageElement;
  const prev = h("button", { id: "imageLightboxPrev", class: "image-lightbox-nav", text: "\u2039", attrs: { type: "button", title: "Previous image", "aria-label": "Previous image" } }) as HTMLButtonElement;
  const next = h("button", { id: "imageLightboxNext", class: "image-lightbox-nav", text: "\u203a", attrs: { type: "button", title: "Next image", "aria-label": "Next image" } }) as HTMLButtonElement;
  const lightboxHead = header(lightboxTitle, "imageLightboxClose", { id: "imageLightboxBack", label: "Back to README" });
  lightboxHead.querySelector("#imageLightboxClose")?.setAttribute("title", "Close");
  const lightboxBackdrop = h(
    "div",
    { id: "imageLightboxBackdrop", class: "modal-backdrop", style: "display: none;" },
    h("div", { id: "imageLightboxModal", class: "modal image-lightbox-modal" }, lightboxHead, h("div", { class: "modal-body image-lightbox-body" }, prev, lightboxImg, next)),
  );
  document.body.appendChild(lightboxBackdrop);

  let shownScreenshot: HTMLImageElement | null = null;
  const lightboxModal = new Modal(lightboxBackdrop, {
    replaceModal: readme.modal,
    onClosed: () => {
      shownScreenshot = null;
      // A closed window is only hidden, and an <img> that keeps its source
      // keeps a full-size screenshot decoded (megabytes) for as long as the
      // app runs. Dropping it hands the memory back.
      lightboxImg.removeAttribute("src");
    },
  });

  /** Every README screenshot, in reading order (read fresh: the README is
   *  redrawn on open). */
  const screenshots = (): HTMLImageElement[] => Array.from(readme.body.querySelectorAll<HTMLImageElement>("img.md-img"));

  function showScreenshot(img: HTMLImageElement): void {
    shownScreenshot = img;
    lightboxImg.src = img.src;
    lightboxImg.alt = img.alt || "Screenshot";
    lightboxTitle.textContent = img.alt || "Screenshot";
    lightboxTitle.removeAttribute("title");
    const alone = screenshots().length < 2;
    prev.disabled = alone;
    next.disabled = alone;
  }

  /** Previous (-1) or next (+1), going round from the last to the first. */
  function step(direction: -1 | 1): void {
    if (!shownScreenshot) return;
    const all = screenshots();
    const at = all.indexOf(shownScreenshot);
    if (at < 0 || all.length < 2) return;
    showScreenshot(all[(at + direction + all.length) % all.length]);
  }

  prev.addEventListener("click", () => step(-1));
  next.addEventListener("click", () => step(1));
  document.addEventListener("keydown", (e) => {
    if (!lightboxModal.isOpen) return;
    const k = e as KeyboardEvent;
    if (k.key === "ArrowLeft") {
      k.preventDefault();
      step(-1);
    } else if (k.key === "ArrowRight") {
      k.preventDefault();
      step(1);
    }
  });

  // The title shows a tooltip only when it's cut off. Checked on hover, once
  // the window is laid out.
  lightboxTitle.addEventListener("mouseenter", () => {
    if (lightboxTitle.scrollWidth > lightboxTitle.clientWidth) lightboxTitle.title = lightboxTitle.textContent ?? "";
    else lightboxTitle.removeAttribute("title");
  });

  btnOf("imageLightboxClose").addEventListener("click", () => lightboxModal.close());
  btnOf("imageLightboxBack").addEventListener("click", () => {
    const source = shownScreenshot;
    lightboxModal.close();
    readme.open();
    // Opening resets the README's scroll inside its own two frames; two more
    // put this scroll after that, instead of racing it.
    requestAnimationFrame(() => requestAnimationFrame(() => source?.scrollIntoView({ block: "center" })));
  });

  return {
    open: () => aboutModal.open(),
    setVersion: (version) => {
      versionEl.textContent = `v${version}`;
    },
    addNotice: (el) => {
      aboutBody.insertBefore(el, versionLine.nextSibling);
    },
    openWhatsNew,
    whatsNewIfNew,
    openDoc: (file) => {
      if (!isDoc(file)) return false;
      DOCS[file]();
      return true;
    },
    docFiles: Object.keys(DOCS),
    modal: aboutModal,
    whatsNewModal,
  };
}
