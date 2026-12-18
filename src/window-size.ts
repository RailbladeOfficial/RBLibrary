/* =============================================================================
   WINDOW SIZE MEMORY: the window opens the size it was left
   -----------------------------------------------------------------------------
   Moved from Swiss RB Knife (plan step 4.8), with Apollo Switchboard's
   measured height made an option rather than a second copy.

   Sizes are LOGICAL pixels, so a size saved on one display scale opens the same
   on another. They are saved a moment after a resize ends (debounced), and the
   app's back end writes them wherever it keeps them (Swiss RB Knife:
   app/window.json).

   MAXIMIZED is remembered with the last size the window had before it was
   maximized, and on the way back in that size is set FIRST, then the window is
   maximized, so un-maximizing lands on the right size.

   THE WINDOW HAS A FLOOR, AND BOTH ENDS HONOR IT. Tauri applies minWidth and
   minHeight to a drag-resize but not to a programmatic setSize, so a size below
   them could be written down and handed straight back on the next launch. That
   happened: a data folder held 787x392.5, and a dev one 144x17.5, which reopens
   as a window about the size of its own title bar. So a saved size is raised
   to the floor on BOTH the save and the restore: only the restore would leave
   the bad number on disk, only the save would not rescue a file that already
   has one.

   NOTHING IS SAVED WHILE MINIMIZED OR FULL SCREEN. A minimized window reports a
   tiny size, and a full-screen one the monitor's, and neither is a size anyone
   chose. (Swiss RB Knife's copy only skipped full screen; skipping minimized
   too came from Apollo Switchboard's.) skipSave lets an app add its own case.

   MEASURED HEIGHT (fitHeight). For a window that is a single screen of
   controls (Apollo Switchboard), the smallest useful height is the one where
   everything fits without scrolling. With fitHeight given, that height is
   measured at the minimum width (where text wraps most, so it is the tallest
   the content ever needs) and becomes both the default height and the floor.
   The saved file records the fit it was saved against, so a height the user
   CHOSE is kept while one that was only the old fit follows the new one.
   keepFitting() then follows the content as it grows and shrinks.

   It knows nothing about Tauri: the app passes its window and a way to make a
   logical size (getCurrentWindow() and `(w, h) => new LogicalSize(w, h)`).
============================================================================= */

export type Size = { width: number; height: number };

/** The window calls this needs. Tauri's getCurrentWindow() has all of them. */
export type SizedWindow = {
  innerSize(): Promise<Size>;
  scaleFactor(): Promise<number>;
  isMaximized(): Promise<boolean>;
  isMinimized(): Promise<boolean>;
  isFullscreen(): Promise<boolean>;
  setSize(size: never): Promise<void>;
  setMinSize(size: never): Promise<void>;
  maximize(): Promise<void>;
  onResized(handler: () => void): Promise<() => void>;
};

export type WindowSizeOptions = {
  window: SizedWindow;
  /** Makes a logical size the window's setSize takes. */
  logicalSize: (width: number, height: number) => unknown;
  /** Reads the saved sizes. Throws (or rejects) when there are none yet. */
  load: () => Promise<string>;
  /** Writes them. */
  save: (data: string) => Promise<void>;
  /** The floor. Mirror minWidth and minHeight in tauri.conf.json. */
  minWidth: number;
  minHeight: number;
  /** True while the size should not be saved (an app's own full-screen mode). */
  skipSave?: () => boolean;
  /** How long after the last resize the size is saved, in ms. */
  debounceMs?: number;
  /** Turns on the measured height: the height the content needs at the
   *  window's current width, in logical pixels. See the header. */
  fitHeight?: () => number;
};

export type WindowSizeMemory = {
  /** Puts the window back to its saved size. Run while it is still hidden. */
  restore(): Promise<void>;
  /** Starts saving the size after each resize. */
  watch(): void;
  /** Saves now (what watch does after a resize). Never throws. */
  saveNow(): Promise<void>;
  /** With fitHeight: keeps the floor, and a window at its fit, following the
   *  content when it changes height. `content` is the element to watch. */
  keepFitting(content: Element): void;
  /** The floor as it stands (the measured one, with fitHeight). */
  readonly floor: Size;
};

export const DEFAULT_WINDOW_SAVE_DEBOUNCE_MS = 300;

/** A saved size raised to the floor, or null if it is not a number this app
 *  would ever set. */
export function usableWindowSize(width: unknown, height: unknown, floor: Size): Size | null {
  if (typeof width !== "number" || typeof height !== "number") return null;
  if (!Number.isFinite(width) || !Number.isFinite(height)) return null;
  if (width <= 0 || height <= 0) return null;
  return { width: Math.max(width, floor.width), height: Math.max(height, floor.height) };
}

/** What a saved file says, made safe. `fitted` is set only with a measured
 *  height: a saved height equal to the fit it was saved against was the app's
 *  own fit, not a choice, so the window follows the fit as measured now. A
 *  file without a recorded fit is treated the same way. Width is always kept. */
export function parseSavedWindow(
  raw: string,
  floor: Size,
  fitted = false,
): { size: Size | null; maximized: boolean } {
  let parsed: Record<string, unknown>;
  try {
    const value = JSON.parse(raw);
    if (!value || typeof value !== "object") return { size: null, maximized: false };
    parsed = value as Record<string, unknown>;
  } catch {
    return { size: null, maximized: false };
  }
  const maximized = typeof parsed.maximized === "boolean" ? parsed.maximized : false;
  let size = usableWindowSize(parsed.width, parsed.height, floor);
  if (size && fitted) {
    const fit = parsed.fitHeight;
    const chosen = typeof fit === "number" && Number.isFinite(fit) && Math.abs((parsed.height as number) - fit) >= 1;
    if (!chosen) size = { width: size.width, height: floor.height };
  }
  return { size, maximized };
}

const nextFrame = () =>
  new Promise<void>((r) => requestAnimationFrame(() => requestAnimationFrame(() => r())));

export function createWindowSizeMemory(opts: WindowSizeOptions): WindowSizeMemory {
  const win = opts.window;
  const sized = (s: Size) => opts.logicalSize(s.width, s.height) as never;
  let floor: Size = { width: opts.minWidth, height: opts.minHeight };
  /** Last size the window had before it was maximized, to save with the flag. */
  let lastNormal: Size | null = null;

  async function restore(): Promise<void> {
    try {
      if (opts.fitHeight) {
        await win.setSize(sized({ width: opts.minWidth, height: opts.minHeight }));
        await nextFrame();
        floor = { width: opts.minWidth, height: Math.max(opts.minHeight, opts.fitHeight()) };
        await win.setMinSize(sized(floor));
      }
      let raw: string | null = null;
      try {
        raw = await opts.load();
      } catch {
        /* nothing saved yet: the default size (or the fit) */
      }
      const saved = raw === null ? { size: null, maximized: false } : parseSavedWindow(raw, floor, !!opts.fitHeight);
      const size = saved.size ?? (opts.fitHeight ? floor : null);
      if (size) {
        // Set even when the window will be maximized, so Windows has the
        // right size to come back to.
        lastNormal = size;
        await win.setSize(sized(size));
      }
      if (saved.maximized) await win.maximize();
    } catch {
      /* the window keeps tauri.conf.json's size */
    }
  }

  async function saveNow(): Promise<void> {
    try {
      if (opts.skipSave?.() || (await win.isFullscreen()) || (await win.isMinimized())) return;
      const fit = opts.fitHeight ? { fitHeight: floor.height } : {};
      if (await win.isMaximized()) {
        await opts.save(
          JSON.stringify({ maximized: true, width: lastNormal?.width ?? null, height: lastNormal?.height ?? null, ...fit }),
        );
        return;
      }
      const inner = await win.innerSize();
      const factor = await win.scaleFactor();
      // Nothing below the floor is worth writing down, and a resize caught
      // mid-change is where the odd numbers come from.
      const usable = usableWindowSize(inner.width / factor, inner.height / factor, floor);
      if (!usable) return;
      lastNormal = usable;
      await opts.save(JSON.stringify({ width: usable.width, height: usable.height, maximized: false, ...fit }));
    } catch {
      /* not worth bothering anyone over: the next resize tries again */
    }
  }

  function watch(): void {
    let timer: ReturnType<typeof setTimeout> | null = null;
    void win.onResized(() => {
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => void saveNow(), opts.debounceMs ?? DEFAULT_WINDOW_SAVE_DEBOUNCE_MS);
    });
  }

  function keepFitting(content: Element): void {
    const measure = opts.fitHeight;
    if (!measure) return;
    let pending = false;
    const check = async () => {
      pending = false;
      const needed = Math.max(opts.minHeight, measure());
      if (needed === floor.height) return;
      // A window the user made taller is only grown, never shrunk, so their
      // choice survives a notice coming and going.
      const wasAtFit = Math.abs(window.innerHeight - floor.height) < 1.5;
      floor = { ...floor, height: needed };
      try {
        await win.setMinSize(sized(floor));
        if (window.innerHeight < needed || wasAtFit) await win.setSize(sized({ width: window.innerWidth, height: needed }));
      } catch {
        /* best effort: the next change tries again */
      }
    };
    new ResizeObserver(() => {
      if (!pending) {
        pending = true;
        requestAnimationFrame(() => void check());
      }
    }).observe(content);
  }

  return {
    restore,
    watch,
    saveNow,
    keepFitting,
    get floor() {
      return floor;
    },
  };
}
