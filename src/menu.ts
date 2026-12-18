/* =============================================================================
   MENUS: the small floating command list
   -----------------------------------------------------------------------------
   A column of labeled rows that opens next to something, runs one action, and
   dismisses itself: right-click menus, and the drop-down a three-dot button
   opens. Moved from Swiss RB Knife's src/menu/menu.ts in RBLibrary 0.6.0, and
   made usable by keyboard and screen reader on the way (docs/menus.md).

   Not a Modal, and deliberately so. A Modal is a destination: it dims the app
   behind it, stacks, and is closed on purpose. A menu is a passing choice,
   pinned to the thing it acts on and dismissed by looking away. Different
   lifecycle, different primitive.

   Only ONE menu is open at a time, app-wide. Opening a second closes the
   first, which is what makes the dismissal bookkeeping a single pair of
   module-level variables rather than a stack.

   -----------------------------------------------------------------------------
   USAGE

     openMenu(anchorElement, [
       { label: "Card Stats", onClick: () => openCardStats(card) },
       { label: "Duplicate", onClick: () => duplicate(card) },
       { label: "Delete", onClick: () => confirmDelete(card), danger: true },
     ]);

   The first argument is where to put it, and takes either form:

     an element   the menu hangs below it, left edges aligned. This is the
                  dropdown case: a three-dot button, a header action.
     a point      { x, y } in viewport coordinates. This is the right-click
                  case, where the cursor is the anchor and there is no element
                  to measure. Pass a MouseEvent's clientX/clientY straight in.

   Either way the menu is kept fully on screen; see positionMenu().

   The SECOND argument takes a function as well as an array. Pass a function
   when any row is marked keepOpen: that row leaves the menu up, and the panel
   is then built again from the function so its ticks, counts and grayed-out
   rows describe what the click just did. attachMenu already does this for its
   callers. An array is still right for a menu whose every row closes it.

   -----------------------------------------------------------------------------
   KEYBOARD AND SCREEN READERS

   A menu opened from the keyboard (the Menu key, Shift+F10, Enter on a
   three-dot button, or a screen reader's own activation) takes focus on its
   first row. One opened by the mouse doesn't, so a text field keeps its
   selection for Cut and Copy, exactly as before; an arrow key moves focus
   into it. With focus in the menu:

     Up / Down      the previous or next row, round the ends
     Home / End     the first or last row
     a letter       the next row starting with it
     Right          into a submenu
     Left           back out of one (Backspace too)
     Enter / Space  runs the row
     Escape / Tab   closes the menu, and focus goes back where it was

   Focus also goes back where it was when a row runs, before its action, so a
   window the action opens returns focus there when it closes.

   The panel is role="menu" with role="menuitem" rows. A grayed-out row is
   aria-disabled rather than disabled, so a screen reader still finds it and
   says it's unavailable. A submenu row says it opens a submenu, and each
   level is named after the row that opened it.

   -----------------------------------------------------------------------------
   WIRING A RIGHT-CLICK MENU

   installRightClick() (right-click.ts) cancels the webview's own menu
   everywhere, on the bubbling phase at window level, so an element's own
   handler runs first and this is all a caller needs:

     attachMenu(el, () => [ ...items ]);

   A right-click no element claimed opens the app's background menu, and one
   in a text field opens the editing menu in edit-menu.ts.

   Styling is menus/menus.css, imported as "rblibrary/menus.css".
============================================================================= */

import { isTextEntry } from "./text-entry.ts";

/** One row of a menu.
 *
 *  A row is either a command (a `label`, plus an `onClick` or a `submenu`) or
 *  a `separator`, never both. */
export interface MenuItem {
  /** The row's text. Plain text, never markup. Ignored on a separator. */
  label?: string;
  /** Runs after the menu has closed, so the action can open a modal of its
   *  own without the menu still sitting over it. Ignored when `submenu` is
   *  set: that row's job is to open the submenu. */
  onClick?: () => void;
  /** Leaves the menu up after `onClick`, and builds it again from the
   *  caller so the row's own state is current.
   *
   *  For rows reached for several at a time (putting three tags on a card).
   *  A row that opens a screen of its own, moves the thing somewhere else, or
   *  destroys something must NOT set this: the menu would be left describing
   *  something that is no longer in front of you.
   *
   *  Only meaningful when the caller passed its rows as a function; see
   *  MenuItems. With a plain array there is nothing to rebuild from. */
  keepOpen?: boolean;
  /** Turns the row into a drill-down into these items. See DRILL-DOWN below. */
  submenu?: MenuItem[];
  /** What the menu remembers this submenu row BY, when its label is not
   *  stable. Defaults to the label.
   *
   *  A keepOpen click rebuilds the whole tree and walks back to where you were
   *  by matching rows. A label that carries a live count, like "Types (2)",
   *  changes on exactly the click that triggered the rebuild, so the walk
   *  would find nothing and the menu would close. Give such a row a key that
   *  does not change, such as the id of the thing it stands for. */
  key?: string;
  /** Renders in the danger color. For destructive rows (Delete, Remove). */
  danger?: boolean;
  /** A color chip before the label, as #rrggbb. For rows that stand for
   *  something the user has already given a color to. Omit for rows that
   *  have no color; an invented one would read as meaning something. */
  swatch?: string;
  /** Grays the row out and makes it do nothing. Prefer this over omitting a
   *  row that is sometimes available: a menu whose length changes is harder
   *  to build muscle memory for than one with a grayed-out entry. */
  disabled?: boolean;
  /** A ruled gap instead of a row. Leading, trailing and doubled separators
   *  are dropped when the level is rendered, so a caller can splice one in
   *  between two lists without first checking either is non-empty. */
  separator?: boolean;
}

/* -----------------------------------------------------------------------------
   DRILL-DOWN, NOT FLYOUT

   A row with a `submenu` replaces the menu's contents in place and grows a
   "‹ Back" row at the top, rather than opening a panel off the side.

   That is a deliberate choice, not a shortcut. A side flyout needs hover
   intent, its own edge-flipping when it would open off-screen, and a
   dismissal model where the parent stays open while the child has the
   pointer. Drill-down needs none of that: there is still exactly one panel,
   one set of dismissal listeners, and nothing to chase.
----------------------------------------------------------------------------- */

/** Where a menu should open. An element to hang beneath, or a viewport point
 *  (a cursor position) to open at. */
export type MenuAnchor = HTMLElement | { x: number; y: number };

/** How a caller hands its rows over: a plain array, or a function that builds
 *  them, which a menu with `keepOpen` rows needs (see MenuItem.keepOpen). */
export type MenuItems = MenuItem[] | (() => MenuItem[]);

export interface OpenMenuOptions {
  /** Opens already drilled down, as the row keys to follow from the top
   *  (each row's `key`, else its label). For a flow that leaves the menu for
   *  a modal and comes back to the list it left from. A trail that no longer
   *  leads anywhere opens at the top instead. */
  trail?: string[];
  /** Whether focus goes into the menu. Left out, it does when the menu was
   *  opened from the keyboard or by a screen reader, and not when it was
   *  opened by the mouse. See KEYBOARD AND SCREEN READERS. */
  focus?: boolean;
  /** What a screen reader calls the top level ("Card actions"). Optional:
   *  a menu is still announced as a menu without it. */
  label?: string;
}

/** The class every menu panel carries. */
export const MENU_CLASS = "menu";

/** How much clearance to leave between the menu and the window edge. */
const EDGE_GAP = 8;

/** The gap between an element anchor and the menu hanging off it. */
const ANCHOR_GAP = 4;

/** How many rows a menu shows before it scrolls.
 *
 *  The HALF is the whole point. Cutting a menu off at a whole number of rows
 *  produces a panel that looks complete and is not. Half a row hanging off
 *  the bottom edge is the only thing on screen that says keep going, which is
 *  why the scrollbar can be hidden without leaving the list a trap. */
export const MAX_ROWS = 8.5;

/** How recent a mouse press has to be for an opening to count as the mouse's. */
const POINTER_WINDOW_MS = 1000;

/* -----------------------------------------------------------------------------
   WHO OPENED IT

   The mouse, or the keyboard? A right-click always comes straight after a
   mouse press; the Menu key, Enter on a button and a screen reader's own
   activation don't. So the last press is timed, and an opening with no
   press just before it is taken as the keyboard's.
----------------------------------------------------------------------------- */

let lastPointerAt = -Infinity;
let lastKeyAt = -Infinity;
let watching = false;

/** Starts timing presses. Called by everything that can open a menu, so it is
 *  running by the time a menu opens; safe to call again. */
export function watchInputForMenus(): void {
  if (watching || typeof document === "undefined") return;
  watching = true;
  const pointer = (): void => {
    lastPointerAt = performance.now();
  };
  document.addEventListener("pointerdown", pointer, { capture: true });
  document.addEventListener("pointerup", pointer, { capture: true });
  document.addEventListener(
    "keydown",
    () => {
      lastKeyAt = performance.now();
    },
    { capture: true },
  );
}

/** True when the opening that is happening now came from the mouse. */
export function openedByPointer(): boolean {
  return lastPointerAt > lastKeyAt && performance.now() - lastPointerAt < POINTER_WINDOW_MS;
}

/* ----------------------------------------------------------------------------- */

/** The rows of a rendered level, in order: the panel's own menu-item children. */
function rowsOf(menu: HTMLElement): HTMLButtonElement[] {
  return Array.from(menu.children).filter((c): c is HTMLButtonElement =>
    (c as HTMLElement).classList.contains("menu-item"),
  );
}

/**
 * Caps a rendered level at MAX_ROWS and lets the rest scroll.
 *
 * MEASURED, not a fixed pixel figure: a row's height comes from theme-facing
 * CSS. And measured WHERE THE ROWS ACTUALLY ARE: separators take up height
 * too, so the cut is placed through the middle of the ninth row itself, and
 * whatever sits above it, the half row is always a half row.
 *
 * Also the one thing keeping a long menu inside the window. Called on every
 * draw, because each level has its own length.
 */
function capHeight(menu: HTMLElement): void {
  // Cleared first: a cap left over from the level just replaced is what the
  // rows would otherwise measure against.
  menu.style.maxHeight = "";

  const rows = rowsOf(menu);
  if (rows.length === 0) return;
  const style = getComputedStyle(menu);

  /** The panel's own padding and border: what surrounds the rows. */
  const frame =
    parseFloat(style.paddingTop) +
    parseFloat(style.paddingBottom) +
    parseFloat(style.borderTopWidth) +
    parseFloat(style.borderBottomWidth);

  /* Read rather than assumed, because a global reset could turn up later.
     Under border-box, max-height is measured from the outer edge, which is
     where the cut below is measured from; under content-box the top padding
     and border sit outside it. */
  const borderBox = style.boxSizing === "border-box";

  /* The row the cut goes through: the ninth, for eight and a half. A level
     with no such row is short enough to show whole, so only the window caps
     it. Back counts as a row here, because it takes a row's space. */
  const whole = Math.floor(MAX_ROWS);
  const cutRow = rows[whole];
  let budget = Infinity;
  if (cutRow) {
    const box = menu.getBoundingClientRect();
    const at = cutRow.getBoundingClientRect();
    // scrollTop because a rebuilt level may still be scrolled when measured.
    const cut = at.top - box.top + menu.scrollTop + at.height * (MAX_ROWS - whole);
    budget = borderBox ? cut : cut - parseFloat(style.paddingTop) - parseFloat(style.borderTopWidth);
  }
  const rowHeight = rows[0].getBoundingClientRect().height;
  const ceiling = window.innerHeight - EDGE_GAP * 2 - (borderBox ? 0 : frame);

  // One row is the floor. A window too short for even that is better scrolled
  // than collapsed to nothing.
  menu.style.maxHeight = `${Math.max(rowHeight, Math.min(budget, ceiling))}px`;
}

/** Drops separators that would rule off nothing: one at either end of a
 *  level, and any run of them collapsed to a single line. */
export function tidySeparators(level: MenuItem[]): MenuItem[] {
  const out: MenuItem[] = [];
  for (const item of level) {
    if (!item.separator) {
      out.push(item);
      continue;
    }
    if (out.length > 0 && !out[out.length - 1].separator) out.push(item);
  }
  while (out.length > 0 && out[out.length - 1].separator) out.pop();
  return out;
}

let openMenuEl: HTMLElement | null = null;

/** Where focus was when the open menu opened, to go back to when it closes. */
let menuOpener: HTMLElement | null = null;

/** Aborting this tears down every dismissal listener the open menu
 *  registered, in one call. */
let menuDismiss: AbortController | null = null;

/** Puts focus back where it was before the menu opened, if that is still on
 *  the page and can take it. */
function returnFocus(to: HTMLElement | null): void {
  if (!to || to === document.body || !to.isConnected || to.closest("[inert]")) return;
  to.focus({ preventScroll: true });
}

/** Closes whatever menu is open. Safe to call when none is. Worth calling
 *  from the onClosed hook of any modal a menu can be opened from, so the menu
 *  does not outlive the surface it belongs to.
 *
 *  If focus was in the menu, it goes back where it was before the menu
 *  opened, so it never falls to the page with nothing focused. */
export function closeMenu(): void {
  const menu = openMenuEl;
  const opener = menuOpener;
  const hadFocus = menu !== null && menu.contains(document.activeElement);
  openMenuEl = null;
  menuOpener = null;
  menuDismiss?.abort();
  menuDismiss = null;
  menu?.remove();
  if (hadFocus) returnFocus(opener);
}

/** True while a menu is on screen. For callers that need to suppress a
 *  competing gesture (a drag, a hover preview) while one is up. */
export function isMenuOpen(): boolean {
  return openMenuEl !== null;
}

/** Opens a menu at `anchor`. Replaces any menu already open. */
export function openMenu(anchor: MenuAnchor, items: MenuItems, opts: OpenMenuOptions = {}): void {
  watchInputForMenus();
  // Read before closeMenu, which can move focus back to the last menu's opener.
  const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
  const priorOpener = menuOpener;
  const openerInMenu = openMenuEl !== null && opener !== null && openMenuEl.contains(opener);
  closeMenu();

  const build: () => MenuItem[] = typeof items === "function" ? items : () => items;

  const top = build();
  // Separators alone are not a menu.
  if (top.length === 0 || top.every((item) => item.separator === true)) return;

  /* The check above already built the tree, so the first draw uses that one
     rather than asking for another: a builder is allowed to have a side
     effect, and running it twice for one opening would run that twice. */
  let firstBuild: MenuItem[] | null = top;
  const buildOnce = (): MenuItem[] => {
    const tree = firstBuild ?? build();
    firstBuild = null;
    return tree;
  };

  const takeFocus = opts.focus ?? !openedByPointer();

  const menu = document.createElement("div");
  menu.className = MENU_CLASS;
  menu.setAttribute("role", "menu");
  // A menu can open over a modal. The modal's focus guard leaves alone what
  // carries this, so focus moving into the menu isn't pulled back.
  menu.setAttribute("data-rb-above-modal", "");

  /* WHERE WE ARE, HELD AS KEYS RATHER THAN AS THE ROWS THEMSELVES. A keepOpen
     row inside a submenu produces a whole new tree, so the path is re-walked
     by something the two trees have in common: each row's key, which is its
     label unless the label changes on the click itself (see MenuItem.key). */
  const trail: string[] = [...(opts.trail ?? [])];
  /** The label of each level drilled into, for naming the level. */
  const keyOf = (i: MenuItem): string => i.key ?? i.label ?? "";

  /** The level `trail` points at, and the row that opened it, built fresh
   *  from the caller each time. Null when a rebuild no longer has that
   *  submenu in it. */
  const levelAt = (): { level: MenuItem[]; parent: MenuItem | null } | null => {
    let level = buildOnce();
    let parent: MenuItem | null = null;
    for (const step of trail) {
      const row = level.find((i) => !i.separator && keyOf(i) === step && i.submenu);
      if (!row?.submenu || row.submenu.length === 0) return null;
      parent = row;
      level = row.submenu;
    }
    return { level, parent };
  };

  /** The keys of the rows as last drawn, in order, for keeping focus on the
   *  same row across a redraw. */
  let drawnKeys: string[] = [];
  /** Each drawn row's own words, for type-ahead. */
  let drawnNames = new Map<HTMLElement, string>();

  const focusRow = (row: HTMLElement | undefined): void => {
    row?.focus({ preventScroll: false });
  };
  /** The row focus lands on in a fresh level: the first after Back. */
  const firstRow = (): HTMLButtonElement | undefined => {
    const rows = rowsOf(menu);
    return rows[trail.length > 0 && rows.length > 1 ? 1 : 0];
  };

  /** Fills the panel with one level, growing a "‹ Back" row whenever there is
   *  somewhere to go back to. */
  const renderLevel = (level: MenuItem[], parent: MenuItem | null): void => {
    const nodes: HTMLElement[] = [];
    drawnKeys = [];
    drawnNames = new Map();

    const label = parent ? parent.label ?? "" : opts.label;
    if (label) menu.setAttribute("aria-label", label);
    else menu.removeAttribute("aria-label");

    const makeRow = (): HTMLButtonElement => {
      const btn = document.createElement("button") as HTMLButtonElement;
      btn.type = "button";
      btn.className = "menu-item";
      btn.setAttribute("role", "menuitem");
      // Rows are reached by the arrow keys, not Tab: Tab leaves the menu.
      btn.setAttribute("tabindex", "-1");
      return btn;
    };

    if (trail.length > 0) {
      const backBtn = makeRow();
      backBtn.classList.add("menu-item-back");
      backBtn.textContent = "‹ Back";
      // Said as "Back", not as the arrow character's name.
      backBtn.setAttribute("aria-label", "Back");
      backBtn.addEventListener("click", goBack);
      nodes.push(backBtn);
      drawnKeys.push("\u0000back");
      drawnNames.set(backBtn, "back");
    }

    for (const item of tidySeparators(level)) {
      if (item.separator) {
        const rule = document.createElement("div");
        rule.className = "menu-sep";
        // Presentational: a listener reading the rows in order already hears
        // where one group ends.
        rule.setAttribute("aria-hidden", "true");
        nodes.push(rule);
        continue;
      }

      const btn = makeRow();
      if (item.danger) btn.classList.add("menu-item-danger");
      if (item.disabled === true) btn.setAttribute("aria-disabled", "true");

      /** What clicking the row does, once its contents are in place. */
      const activate = (): void => {
        if (item.disabled === true) return;
        if (item.keepOpen) {
          // The panel is about to be built again, so the scroll position and
          // the focused row are carried across by hand.
          const scroll = menu.scrollTop;
          const focusedAt = rowsOf(menu).indexOf(document.activeElement as HTMLButtonElement);
          item.onClick?.();
          render(focusedAt >= 0 ? drawnKeys[focusedAt] : null);
          menu.scrollTop = scroll;
          return;
        }
        closeMenu();
        item.onClick?.();
      };

      if (item.submenu && item.submenu.length > 0) {
        btn.classList.add("menu-item-parent");
        btn.setAttribute("aria-haspopup", "menu");
        // The chevron is a separate element so it can be pushed to the right
        // edge whatever the label's length.
        const text = document.createElement("span");
        text.textContent = item.label ?? "";
        const chevron = document.createElement("span");
        chevron.className = "menu-item-chevron";
        chevron.textContent = "›";
        chevron.setAttribute("aria-hidden", "true");
        btn.append(text, chevron);
        btn.addEventListener("click", () => {
          if (item.disabled === true) return;
          drillInto(item);
        });
      } else if (item.swatch) {
        // Swatch then label, as two elements, so the color is a block rather
        // than a character and the labels below it still line up.
        const dot = document.createElement("span");
        dot.className = "menu-item-swatch";
        dot.style.background = item.swatch;
        dot.setAttribute("aria-hidden", "true");
        const text = document.createElement("span");
        text.textContent = item.label ?? "";
        btn.append(dot, text);
        btn.addEventListener("click", activate);
      } else {
        btn.textContent = item.label ?? "";
        btn.addEventListener("click", activate);
      }

      nodes.push(btn);
      drawnKeys.push(keyOf(item));
      drawnNames.set(btn, (item.label ?? "").trim().toLowerCase());
    }

    menu.replaceChildren(...nodes);
    capHeight(menu);
  };

  /** Draws whatever `trail` now points at, and places the panel again: a
   *  level reached by drilling in is a different height from the one it
   *  replaced. Closes instead when the path has gone.
   *
   *  `focusKey` is the row to give focus to afterwards, when the menu has
   *  focus: its key, or null for the first row after Back. */
  const render = (focusKey: string | null = null): void => {
    const hadFocus = menu.contains(document.activeElement);
    const found = levelAt();
    if (!found || found.level.length === 0) {
      closeMenu();
      return;
    }
    renderLevel(found.level, found.parent);
    positionMenu(menu, anchor);
    if (!hadFocus) return;
    const rows = rowsOf(menu);
    const at = focusKey === null ? -1 : drawnKeys.indexOf(focusKey);
    focusRow(at >= 0 ? rows[at] : firstRow());
  };

  function drillInto(item: MenuItem): void {
    trail.push(keyOf(item));
    render(null);
  }

  function goBack(): void {
    const from = trail.pop();
    render(from ?? null);
  }

  /** Moves focus to another row, by its place in the level. */
  const moveFocus = (to: (rows: HTMLButtonElement[], at: number) => number): void => {
    const rows = rowsOf(menu);
    if (rows.length === 0) return;
    const at = rows.indexOf(document.activeElement as HTMLButtonElement);
    focusRow(rows[(to(rows, at) + rows.length) % rows.length]);
  };

  const rowText = (row: HTMLElement): string => drawnNames.get(row) ?? "";

  menu.addEventListener("keydown", (e: KeyboardEvent) => {
    const rows = rowsOf(menu);
    const current = document.activeElement as HTMLButtonElement;
    let handled = true;
    switch (e.key) {
      case "ArrowDown":
        moveFocus((_, at) => at + 1);
        break;
      case "ArrowUp":
        moveFocus((r, at) => (at < 0 ? r.length - 1 : at - 1));
        break;
      case "Home":
        focusRow(rows[0]);
        break;
      case "End":
        focusRow(rows[rows.length - 1]);
        break;
      case "ArrowRight":
        if (current?.classList.contains("menu-item-parent")) current.click();
        break;
      case "ArrowLeft":
      case "Backspace":
        if (trail.length > 0) goBack();
        break;
      case "Escape":
      case "Tab":
        closeMenu();
        break;
      default:
        if (e.key.length === 1 && e.key !== " " && !e.ctrlKey && !e.altKey && !e.metaKey) {
          const letter = e.key.toLowerCase();
          const at = rows.indexOf(current);
          const next = [...rows.slice(at + 1), ...rows.slice(0, at + 1)].find((r) => rowText(r).startsWith(letter));
          focusRow(next);
        } else {
          handled = false;
        }
    }
    if (handled) {
      e.preventDefault();
      // The modal under a menu has its own Escape and Tab; this press was the
      // menu's.
      e.stopPropagation();
    }
  });

  // A press inside a menu never moves focus. Pressing a <button> focuses it,
  // which blurs whatever had focus before, and the text-field menu
  // (edit-menu.ts) acts on the field's live selection: losing it between the
  // right-click and the click on Copy would leave nothing to copy. A menu the
  // keyboard opened already has focus on a row, which keeps it.
  menu.addEventListener("mousedown", (e) => e.preventDefault());

  // Appended before the first draw: both the height cap and the placement
  // need the menu's real measured size.
  document.body.appendChild(menu);
  if (trail.length > 0) {
    // Checked on the tree the first draw will use, so the builder still runs
    // once per opening.
    const tree = buildOnce();
    firstBuild = tree;
    let level: MenuItem[] | undefined = tree;
    for (const step of trail) {
      level = level?.find((i) => !i.separator && keyOf(i) === step && i.submenu)?.submenu;
    }
    if (!level || level.length === 0) trail.length = 0;
  }

  openMenuEl = menu;
  // A menu opened from a row of the last one goes back where that one would have.
  menuOpener = openerInMenu ? priorOpener : opener;
  render(null);
  if (openMenuEl !== menu) return;
  if (takeFocus) focusRow(firstRow());

  menuDismiss = new AbortController();
  const signal = menuDismiss.signal;

  // Dismissal is registered on the NEXT frame. Registering it now would let
  // the very click (or right-click) that opened the menu carry on bubbling up
  // to the document and immediately close it again.
  requestAnimationFrame(() => {
    if (signal.aborted) return;
    document.addEventListener(
      "pointerdown",
      (e) => {
        if (!menu.contains(e.target as Node)) closeMenu();
      },
      { signal },
    );
    /* Keys for a menu the mouse opened, which doesn't have focus. Escape closes
       it, and closes only it: a modal underneath would otherwise take the same
       press and close as well. An arrow key moves focus into it. Captured, so
       it runs before anything else on the page sees the press. */
    document.addEventListener(
      "keydown",
      (e: KeyboardEvent) => {
        if (menu.contains(e.target as Node)) return;
        if (e.key === "Escape") {
          e.preventDefault();
          e.stopPropagation();
          closeMenu();
          return;
        }
        const rows = rowsOf(menu);
        const to =
          e.key === "ArrowDown" || e.key === "Home" ? rows[0] : e.key === "ArrowUp" || e.key === "End" ? rows[rows.length - 1] : null;
        if (!to) return;
        e.preventDefault();
        e.stopPropagation();
        focusRow(to);
      },
      { signal, capture: true },
    );
    // A menu is positioned in fixed viewport coordinates against a layout that
    // is about to change, so it is closed rather than chased.
    window.addEventListener("resize", closeMenu, { signal });
  });
}

/* =============================================================================
   RIGHT-CLICK WIRING
   -----------------------------------------------------------------------------
   Two helpers so a caller writes the menu's CONTENTS and nothing else. Both
   cancel the default and open at the cursor; the difference is only whether
   the rows are hung on one element or on many.

   Returning null (or an empty list) from the builder means "nothing specific
   to offer here", and the event is left to carry on up to installRightClick,
   which answers it with the app-wide background menu.
============================================================================= */

/** Where a right-click's menu opens: at the cursor for the mouse. Opened from
 *  the keyboard (the Menu key, Shift+F10), there is no cursor, so it hangs
 *  under the element that has focus instead. */
export function contextAnchor(e: MouseEvent): MenuAnchor {
  if (!openedByPointer() && e.target instanceof HTMLElement && e.target !== document.body) return e.target;
  return { x: e.clientX, y: e.clientY };
}

/** Right-click on `target` opens a menu at the cursor.
 *
 *  `build` runs per click, so the rows can reflect the state at that moment.
 *  Pass a plain array instead when the rows never change. */
export function attachMenu(
  target: HTMLElement,
  build: MenuItem[] | ((e: MouseEvent) => MenuItem[] | null),
  opts: { label?: string } = {},
): void {
  watchInputForMenus();
  target.addEventListener("contextmenu", (e: MouseEvent) => {
    // A text field inside the target keeps Cut/Copy/Paste; the event is left
    // to reach installRightClick, which opens the editing menu for it.
    if (isTextEntry(e.target)) return;
    const items = typeof build === "function" ? build(e) : build;
    if (!items || items.length === 0) return;
    e.preventDefault();
    // Rows nest (a card inside a column inside a board). Without this the
    // outer element's handler would fire next and replace the menu the inner
    // one just opened, so the most specific target always wins.
    e.stopPropagation();
    if (typeof build !== "function") {
      openMenu(contextAnchor(e), items, opts);
      return;
    }
    // The BUILDER goes in, not just the rows it produced, so a keepOpen row
    // can rebuild against the state its own click left behind. The rows in
    // hand are used for the first draw so the builder still runs once.
    let first: MenuItem[] | null = items;
    openMenu(
      contextAnchor(e),
      () => {
        const rows = first ?? build(e) ?? [];
        first = null;
        return rows;
      },
      opts,
    );
  });
}

/** One listener on `container` serving every descendant matching `selector`.
 *
 *  For lists that are re-rendered wholesale, where per-row listeners would
 *  either be thrown away on every render or number in the thousands. `build`
 *  receives the matched row element. */
export function attachMenuDelegated(
  container: HTMLElement,
  selector: string,
  build: (row: HTMLElement, e: MouseEvent) => MenuItem[] | null,
): void {
  watchInputForMenus();
  container.addEventListener("contextmenu", (e: MouseEvent) => {
    if (isTextEntry(e.target)) return;
    const row = (e.target as HTMLElement | null)?.closest<HTMLElement>(selector);
    if (!row || !container.contains(row)) return;
    const items = build(row, e);
    if (!items || items.length === 0) return;
    e.preventDefault();
    e.stopPropagation();
    let first: MenuItem[] | null = items;
    openMenu(contextAnchor(e), () => {
      const rows = first ?? build(row, e) ?? [];
      first = null;
      return rows;
    });
  });
}

/** Places `menu` against `anchor`, kept inside the window.
 *
 *  An element flips to sit ABOVE itself when the menu would run off the
 *  bottom, so the control that opened the menu stays visible; a point clamps
 *  upward instead, because a cursor has no height to flip around. */
function positionMenu(menu: HTMLElement, anchor: MenuAnchor): void {
  const size = menu.getBoundingClientRect();
  const maxLeft = window.innerWidth - size.width - EDGE_GAP;
  let left: number;
  let top: number;

  if (anchor instanceof HTMLElement) {
    const rect = anchor.getBoundingClientRect();
    left = Math.min(rect.left, maxLeft);
    top =
      rect.bottom + size.height + EDGE_GAP > window.innerHeight
        ? Math.max(EDGE_GAP, rect.top - size.height - ANCHOR_GAP)
        : rect.bottom + ANCHOR_GAP;
  } else {
    left = Math.min(anchor.x, maxLeft);
    top = Math.min(anchor.y, window.innerHeight - size.height - EDGE_GAP);
  }

  menu.style.left = `${Math.max(EDGE_GAP, left)}px`;
  menu.style.top = `${Math.max(EDGE_GAP, top)}px`;
}
