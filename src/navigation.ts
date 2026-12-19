/* =============================================================================
   GETTING AROUND: which view is open, back and forward, where to start
   -----------------------------------------------------------------------------
   createNavigator() keeps track of the open view and everything that hangs
   off moving between views. Moved from Swiss RB Knife's shell.ts in
   RBLibrary 0.12.0, unchanged in behavior:

     - the sidebar's marking and the "you opened this" count
     - the mouse's back and forward buttons, with a tool's own sub-pages
       asked first (setSubNavHandler)
     - each view's scroll place: a jump somewhere new starts at the top,
       coming back lands where you left off
     - where the app opens: Last View, Last Tool, Home or a set tool

   A VIEW is named by one string: "home", a tool's key ("<section>/<tool>"),
   or a bare section (a section's own page, which SRBK keeps for later). The
   app shows and hides its views itself, in `show`, because each app lays its
   views out its own way; everything else is here.

   The F11 view modes are setupViewModes(), at the end.
============================================================================= */

import type { Sidebar } from "./sidebar.ts";

/** What is saved between runs, in SRBK's shell-state.json shape. */
export interface NavState {
  activeSection: string | null;
  activeTool: string | null;
  lastTool: string | null;
  lastToolSection: string | null;
  lastCategory: string | null;
}

/** Where the app opens: "lastView", "lastTool", "lastCategory", "home", a
 *  set tool as "<section>:<tool>", or a bare section. */
export type StartupTarget = string;

export interface NavigatorOptions {
  sidebar: Sidebar;
  /** Shows a view and hides the rest. `view` is "home", a tool key, or a
   *  bare section (its own page). */
  show: (view: string) => void;
  /** Whether a bare section has a page to show. Without one, Home is shown.
   *  Defaults to Home only. */
  hasSection?: (section: string) => boolean;
  /** A section that opens straight to one tool (its tool's name), or null. */
  defaultToolOf?: (section: string) => string | null;
  /** Runs before the view changes, with the view being left and the one
   *  arriving. For tools that must save something on the way out. */
  onLeave?: (from: string, to: string) => void;
  /** Runs once a tool is on screen, however it got there. */
  onEnter?: (key: string) => void;
  /** Runs after a tool is opened by an explicit click (a sidebar row, a Home
   *  card), never by back, forward or a restore. */
  onClicked?: (key: string) => void;
  /** Runs after every view change, for anything that follows the view (a
   *  palette that changes with it). */
  onViewChange?: (view: string) => void;
  /** Stores where the app is. */
  saveState?: (state: NavState) => void;
  /** The element that scrolls the views. Its place is kept per view. */
  scroller?: () => HTMLElement | null;
  /** Listens for the mouse's back and forward buttons. Default true. */
  mouseButtons?: boolean;
}

export type SubNavHandler = { back: () => boolean; forward: () => boolean };

export interface Navigator {
  /** The open view, as "<section>/<tool>", or "<section>/" for a section's
   *  page and Home ("home/"). SRBK's own form, kept. */
  readonly activeViewKey: string;
  /** Opens a tool, as a click does: starts at the top. */
  openTool(key: string): void;
  /** Opens Home or a section, as a click does: starts at the top. */
  openSection(section: string): void;
  /** Opens a section and keeps its scroll place: what a Back button does. */
  showSection(section: string): void;
  back(): void;
  forward(): void;
  setSubNavHandler(handler: SubNavHandler | null): void;
  /** Opens the view the startup target names, given what was saved. */
  restore(target: StartupTarget, saved: Partial<NavState> | null): void;
}

export function createNavigator(opts: NavigatorOptions): Navigator {
  const { sidebar } = opts;
  const hasSection = opts.hasSection ?? ((section: string) => section === "home");
  const split = (key: string): { section: string; tool: string } => {
    const [section, ...rest] = key.split("/");
    return { section, tool: rest.join("/") };
  };

  let activeViewKey = "";
  let history: string[] = [];
  let index = -1;
  let replaying = false;
  const last: Pick<NavState, "lastTool" | "lastToolSection" | "lastCategory"> = { lastTool: null, lastToolSection: null, lastCategory: null };

  /* ----- Scroll places --------------------------------------------------- */

  const scrollPlaces = new Map<string, number>();
  let scrollIntent: "top" | "restore" = "restore";

  function applyScroll(): void {
    const el = opts.scroller?.();
    const top = scrollIntent === "top" ? 0 : (scrollPlaces.get(activeViewKey) ?? 0);
    scrollIntent = "restore";
    if (el) el.scrollTop = top;
  }

  /* ----- Changing view --------------------------------------------------- */

  /** The part every change shares: leave hooks, the scroll place, the mark. */
  function switchTo(section: string, tool?: string): void {
    const next = `${section}/${tool ?? ""}`;
    if (activeViewKey && activeViewKey !== next) {
      opts.onLeave?.(activeViewKey, next);
      const el = opts.scroller?.();
      if (el) scrollPlaces.set(activeViewKey, el.scrollTop);
    }
    activeViewKey = next;
    sidebar.setActive(tool ? `${section}/${tool}` : section === "home" ? "home" : null);
    opts.onViewChange?.(tool ? `${section}/${tool}` : section);
  }

  function save(activeSection: string, activeTool?: string): void {
    if (activeTool) {
      last.lastTool = activeTool;
      last.lastToolSection = activeSection;
    }
    if (activeSection !== "home") last.lastCategory = activeSection;
    opts.saveState?.({ activeSection, activeTool: activeTool ?? null, ...last });
  }

  function push(view: string): void {
    if (replaying) return;
    if (index >= 0 && history[index] === view) return;
    history = history.slice(0, index + 1);
    history.push(view);
    index = history.length - 1;
  }

  function activateTool(key: string): void {
    const { section, tool } = split(key);
    switchTo(section, tool);
    opts.show(key);
    opts.onEnter?.(key);
    save(section, tool);
    push(key);
    sidebar.recordUse(key);
    applyScroll();
  }

  function activateLanding(section: string): void {
    switchTo(section);
    opts.show(section);
    push(section);
    applyScroll();
  }

  function activateSection(section: string): void {
    if (section !== "home" && !hasSection(section)) {
      activateSection("home");
      return;
    }
    const tool = opts.defaultToolOf?.(section) ?? null;
    if (tool) {
      activateTool(`${section}/${tool}`);
    } else {
      activateLanding(section);
      save(section);
    }
  }

  /** A tool, unless it is hidden: then Home. Every startup path goes here. */
  function activateToolIfShown(key: string): void {
    if (sidebar.isShown(key)) activateTool(key);
    else activateSection("home");
  }

  function replay(view: string): void {
    replaying = true;
    try {
      if (view.includes("/")) {
        activateTool(view);
      } else {
        activateLanding(view);
        save(view);
      }
    } finally {
      replaying = false;
    }
  }

  /* ----- Back and forward ------------------------------------------------ */

  const subNav: SubNavHandler[] = [];

  function back(): void {
    if (subNav.some((h) => h.back())) return;
    if (index <= 0) return;
    index--;
    replay(history[index]);
  }

  function forward(): void {
    if (subNav.some((h) => h.forward())) return;
    if (index >= history.length - 1) return;
    index++;
    replay(history[index]);
  }

  /* Mouse button 3 is back, 4 is forward. Caught at the window in the capture
     phase, so nothing under the pointer can swallow it, and the focused
     control is blurred first, so an edit it holds is kept against the view it
     was made in. */
  if (opts.mouseButtons !== false) {
    window.addEventListener(
      "mousedown",
      (e: MouseEvent) => {
        if (e.button !== 3 && e.button !== 4) return;
        e.preventDefault();
        const active = document.activeElement;
        if (active instanceof HTMLElement && active !== document.body) active.blur();
        if (e.button === 3) back();
        else forward();
      },
      true,
    );
  }

  /* ----- Where to start -------------------------------------------------- */

  function restore(target: StartupTarget, saved: Partial<NavState> | null): void {
    const s = saved ?? {};
    last.lastTool = s.lastTool ?? null;
    last.lastToolSection = s.lastToolSection ?? null;
    last.lastCategory = s.lastCategory ?? null;
    if (target === "lastView") {
      if (s.activeTool && s.activeSection) activateToolIfShown(`${s.activeSection}/${s.activeTool}`);
      else if (s.activeSection) activateSection(s.activeSection);
      else activateSection("home");
    } else if (target === "lastTool") {
      if (s.lastTool && s.lastToolSection) activateToolIfShown(`${s.lastToolSection}/${s.lastTool}`);
      else activateSection("home");
    } else if (target === "lastCategory") {
      activateSection(s.lastCategory ?? "home");
    } else if (target === "home") {
      activateSection("home");
    } else if (target.includes(":")) {
      activateToolIfShown(target.replace(":", "/"));
    } else {
      activateSection(target);
    }
  }

  return {
    get activeViewKey() {
      return activeViewKey;
    },
    openTool(key: string) {
      scrollIntent = "top";
      activateTool(key);
      opts.onClicked?.(key);
    },
    openSection(section: string) {
      scrollIntent = "top";
      activateSection(section);
    },
    showSection: activateSection,
    back,
    forward,
    setSubNavHandler(handler: SubNavHandler | null) {
      if (handler === null) subNav.length = 0;
      else if (!subNav.includes(handler)) subNav.push(handler);
    },
    restore,
  };
}

/** The startup choices for a select: the fixed ones, then one per tool, in
 *  Classic order. A hidden tool's choice is left off (`shown` says which). */
export function startupToolChoices(sidebar: Sidebar): { value: string; label: string; shown: boolean }[] {
  return sidebar.tools.map((t) => ({ value: t.key.replace("/", ":"), label: t.label, shown: sidebar.isShown(t.key) }));
}

/* =============================================================================
   VIEW MODES (F11)
   -----------------------------------------------------------------------------
   F11 steps through three modes, so the frame comes off in the order you most
   likely want it gone:

     0  Standard    everything shown
     1  Spacious    full screen; the title bar and sidebar hidden, the tool
                    keeps its own header bar (Back, Setup, its tabs)
     2  Fullscreen  the tool's header bar hidden too

   The look is body.immersive (1 and 2) and body.immersive-headers (2) in
   sidebar/sidebar.css. Never saved: Spacious hides the title bar, the only
   close button and drag handle, so every run starts in Standard.
============================================================================= */

export type ViewMode = 0 | 1 | 2;

export interface ViewModesOptions {
  /** Puts the window into or out of full screen. Fullscreen being refused is
   *  not an error: the frame is hidden anyway. */
  setFullscreen?: (on: boolean) => Promise<void> | void;
  /** Runs after every change, for buttons that show the mode. */
  onChange?: (mode: ViewMode) => void;
  /** Listens for F11. Default true. */
  f11?: boolean;
}

export interface ViewModes {
  get(): ViewMode;
  set(mode: ViewMode): Promise<void>;
  /** The next mode, wrapping: what F11 does. */
  cycle(): Promise<void>;
  /** Whether any of the frame is hidden. */
  isImmersive(): boolean;
}

export function setupViewModes(opts: ViewModesOptions = {}): ViewModes {
  let mode: ViewMode = 0;

  async function set(next: ViewMode): Promise<void> {
    if (next === mode) return;
    const wasFull = mode > 0;
    mode = next;
    document.body.classList.toggle("immersive", mode > 0);
    document.body.classList.toggle("immersive-headers", mode === 2);
    opts.onChange?.(mode);
    const wantFull = mode > 0;
    if (wantFull === wasFull) return;
    try {
      await opts.setFullscreen?.(wantFull);
    } catch {
      // Refused, or no window (a browser). The frame is hidden either way.
    }
  }

  const cycle = (): Promise<void> => set(((mode + 1) % 3) as ViewMode);

  if (opts.f11 !== false) {
    // Capturing, so the app alone decides what F11 does.
    window.addEventListener(
      "keydown",
      (e: KeyboardEvent) => {
        if (e.key !== "F11") return;
        e.preventDefault();
        e.stopImmediatePropagation();
        void cycle();
      },
      { capture: true },
    );
  }

  return { get: () => mode, set, cycle, isImmersive: () => mode > 0 };
}
