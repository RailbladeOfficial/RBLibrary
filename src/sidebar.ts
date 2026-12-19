/* =============================================================================
   THE SIDEBAR AND HOME'S TOOL CARDS
   -----------------------------------------------------------------------------
   createSidebar() draws an app's sidebar and Home cards from its tool list
   (src/tool-list.ts) and keeps them in step with what the user has made of
   it: which tools are shown, in what order, grouped or not. Moved from Swiss
   RB Knife's index.html, shell.ts and sidebar-edit.ts in RBLibrary 0.12.0.

   WHAT IT DRAWS, into the <nav> the app gives it:

     ul#navList    the toggle (show or hide the tools' names), Home, then a
                   row per tool, with group headings when grouping is on
     ul#navBottom  the app's own rows that stay at the bottom (About,
                   Settings), never sorted or hidden

   and into Home's card grid, if the app has one, a card per tool. Every row
   and card is drawn once, then moved and hidden as the list changes, so a
   class a tool puts on its own row (a "busy" dot) is never lost.

   The ids and classes are Swiss RB Knife's (#sidebar, .nav-item, .tool-card,
   data-section and data-tool), because every theme's layer and some tools
   style them. sidebar/sidebar.css has the look.

   KEYBOARD AND SCREEN READERS. Each row and card keeps its look, with a real
   button stretched over it (.nav-item-btn, .tool-card-btn), because the
   themes style every <button> and a row drawn as one would change in most of
   them. The button carries the name; the icon and words under it are hidden
   from screen readers so nothing is read twice. Tab reaches every row, and
   Up and Down move between rows too. The open tool's row says it is current.
   The sidebar is a navigation landmark.
============================================================================= */

import { attachMenu, type MenuItem } from "./menu.ts";
import { flash } from "./toast.ts";
import { h } from "./dom.ts";
import {
  BLADE_COUNT,
  SIDEBAR_SORT_MENU,
  SIDEBAR_SORT_MODES,
  SIDEBAR_SORT_TOASTS,
  bladeFor,
  bladeOrderedKeys,
  shownGroups,
  sortSidebarItems,
  withAllShown,
  withMove,
  withShown,
  withUsage,
  type SidebarItemState,
  type SidebarSortMode,
  type ToolDef,
  type ToolGroup,
} from "./tool-list.ts";

/** What the sidebar keeps between runs. The app stores it; SRBK keeps these
 *  in its settings as sidebarItems, sidebarSort and toolCategories. */
export interface SidebarState {
  items: SidebarItemState[];
  sort: SidebarSortMode;
  /** Tools grouped under their group headings. */
  grouped: boolean;
}

/** A row at the bottom of the sidebar (About, Settings). */
export interface SidebarButton {
  /** The row's id. Kept on the row, so the app can find it (a pulse on About). */
  id: string;
  label: string;
  icon: string;
  /** The tooltip. Defaults to the label. */
  title?: string;
  onClick: () => void;
}

export interface SidebarOptions {
  /** The <nav> to draw into. Emptied first. */
  root: HTMLElement;
  /** Home's card grid, if the app has a Home. Emptied first. */
  homeGrid?: HTMLElement | null;
  /** Every tool, in Classic order. */
  tools: ToolDef[];
  /** The groups, in heading order. Without them there is no grouping. */
  groups?: ToolGroup[];
  load: () => SidebarState;
  save: (state: SidebarState) => void;
  /** A tool's row or card was used to open it. */
  onOpen: (key: string) => void;
  /** The Home row. Leave out for an app with no Home: there is no row then. */
  onHome?: () => void;
  /** Rows kept at the bottom. */
  bottom?: SidebarButton[];
  /** The landmark's name. */
  label?: string;
  /** Opens the Customize Home/Sidebar window (a menu row asks for it). Leave
   *  out to drop that row from the menus. */
  onCustomize?: () => void;
  /** Runs after every change, for counts and lists elsewhere (SRBK's hidden
   *  badge and its On Startup choices). */
  onChange?: () => void;
  /** A tool was hidden while it was the one open. SRBK goes Home. */
  onHiddenWhileOpen?: (key: string) => void;
  /** The words, for an app that names things differently. */
  text?: Partial<SidebarText>;
}

export interface SidebarText {
  home: string;
  toggle: string;
  open: string;
  hide: string;
  customize: string;
  sort: string;
  /** "{n} tools unhidden" */
  unhidden: (n: number) => string;
  groupsOn: string;
  groupsOff: string;
}

const DEFAULT_TEXT: SidebarText = {
  home: "Home",
  toggle: "Show tool names",
  open: "Open",
  hide: "Hide from Home & Sidebar",
  customize: "Customize Home/Sidebar…",
  sort: "Sort",
  unhidden: (n) => (n === 1 ? "1 tool unhidden" : `${n} tools unhidden`),
  groupsOn: "Tool categories on",
  groupsOff: "Tool categories off",
};

export interface Sidebar {
  readonly tools: ToolDef[];
  readonly groups: ToolGroup[];
  readonly text: SidebarText;
  state(): SidebarState;
  /** Draws the stored state. Call after loading settings, and after anything
   *  outside the sidebar changes the state. */
  apply(): void;
  /** Marks the open tool ("home" for Home, null for neither). */
  setActive(key: string | null): void;
  /** Notes a tool was opened, for Most Recent and Most Used. */
  recordUse(key: string): void;
  isShown(key: string): boolean;
  setShown(key: string, shown: boolean): void;
  showAll(): number;
  sort(mode: SidebarSortMode): void;
  setGrouped(on: boolean): void;
  /** Moves a shown tool among the shown ones (or within its group). True if
   *  it moved. */
  move(key: string, step: number): boolean;
  /** Puts the whole shown order down at once, as a drag does. */
  setShownOrder(keys: string[]): void;
  /** The Blades color for a tool, 1 to 5. */
  bladeFor(key: string): number;
  /** Raises or clears a tool's "wants something" pulse, on its row and card. */
  setAttention(key: string, on: boolean): void;
  /** The tool's row and card, for a tool that marks them itself. */
  rowFor(key: string): HTMLElement | null;
  cardFor(key: string): HTMLElement | null;
  /** Shows or hides the tools' names. */
  setExpanded(on: boolean): void;
  isExpanded(): boolean;
  /** The sort rows for a menu, the active one grayed. */
  sortMenu(): MenuItem[];
}

/* ----- Shared pieces ------------------------------------------------------ */

const TOGGLE_ICON = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><line x1="3" y1="6" x2="21" y2="6" /><line x1="3" y1="12" x2="21" y2="12" /><line x1="3" y1="18" x2="21" y2="18" /></svg>`;
const HOME_ICON = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 9l9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" /><polyline points="9 22 9 12 15 12 15 22" /></svg>`;

/** Length of one attention pulse. Matches the animations in sidebar.css. */
export const ATTENTION_PULSE_MS = 2000;

/** Toggles a pulse class and locks its phase to one clock every pulsing
 *  element shares, so two things pulsing at once peak together however far
 *  apart they started. Does nothing if the class is already as asked. */
export function setAttentionPulse(el: HTMLElement, className: string, on: boolean): void {
  if (el.classList.contains(className) === on) return;
  el.classList.toggle(className, on);
  el.style.animationDelay = on ? `-${performance.now() % ATTENTION_PULSE_MS}ms` : "";
}

/** A sidebar row: the li the themes style, holding the icon, the name, and
 *  the button over them. */
function navRow(opts: { id?: string; title: string; icon: string; label: string | null; ariaLabel: string }): { li: HTMLElement; btn: HTMLButtonElement } {
  const li = h("li", { class: "nav-item", attrs: { title: opts.title } });
  if (opts.id) li.id = opts.id;
  const icon = h("span", { class: "nav-icon", attrs: { "aria-hidden": "true" } });
  icon.innerHTML = opts.icon;
  li.appendChild(icon);
  if (opts.label !== null) li.appendChild(h("span", { class: "nav-label", text: opts.label, attrs: { "aria-hidden": "true" } }));
  const btn = h("button", { class: "nav-item-btn", attrs: { type: "button", "aria-label": opts.ariaLabel } }) as HTMLButtonElement;
  li.appendChild(btn);
  return { li, btn };
}

/* ----- The sidebar -------------------------------------------------------- */

export function createSidebar(opts: SidebarOptions): Sidebar {
  const { root, tools } = opts;
  const groups = opts.groups ?? [];
  const text: SidebarText = { ...DEFAULT_TEXT, ...opts.text };
  const homeGrid = opts.homeGrid ?? null;
  const toolOf = (key: string): ToolDef | undefined => tools.find((t) => t.key === key);
  const split = (key: string): { section: string; tool: string } => {
    const [section, ...rest] = key.split("/");
    return { section, tool: rest.join("/") };
  };

  let activeKey: string | null = null;

  /* ----- Drawing, once --------------------------------------------------- */

  root.replaceChildren();
  if (!root.id) root.id = "sidebar";
  root.setAttribute("aria-label", opts.label ?? "Sidebar");

  const navList = h("ul", { id: "navList" });
  const navBottom = h("ul", { id: "navBottom" });
  root.append(navList, navBottom);

  const toggle = navRow({ id: "sidebarToggle", title: "Toggle menu", icon: TOGGLE_ICON, label: null, ariaLabel: text.toggle });
  toggle.btn.setAttribute("aria-pressed", "false");
  toggle.btn.addEventListener("click", () => setExpanded(!isExpanded()));
  navList.appendChild(toggle.li);
  // The list-level actions: the sort modes, and the way into the editor.
  attachMenu(toggle.li, () => [...customizeRow(), ...sortMenu()]);

  let homeRow: { li: HTMLElement; btn: HTMLButtonElement } | null = null;
  if (opts.onHome) {
    homeRow = navRow({ title: text.home, icon: HOME_ICON, label: text.home, ariaLabel: text.home });
    homeRow.li.dataset.section = "home";
    const onHome = opts.onHome;
    homeRow.btn.addEventListener("click", () => onHome());
    navList.appendChild(homeRow.li);
  }

  const rows = new Map<string, HTMLElement>();
  const cards = new Map<string, HTMLElement>();
  for (const tool of tools) {
    const { section, tool: name } = split(tool.key);
    const row = navRow({ title: tool.title ?? tool.label, icon: tool.icon, label: tool.label, ariaLabel: tool.label });
    row.li.dataset.section = section;
    row.li.dataset.tool = name;
    row.btn.addEventListener("click", () => opts.onOpen(tool.key));
    attachMenu(row.li, () => toolMenu(tool.key));
    rows.set(tool.key, row.li);
    navList.appendChild(row.li);

    if (homeGrid) {
      const card = h("div", { class: "tool-card" });
      card.dataset.section = section;
      card.dataset.tool = name;
      const icon = h("div", { class: "tool-card-icon", attrs: { "aria-hidden": "true" } });
      icon.innerHTML = tool.icon;
      card.append(icon, h("div", { class: "tool-card-name", text: tool.label, attrs: { "aria-hidden": "true" } }));
      const btn = h("button", { class: "tool-card-btn", attrs: { type: "button", "aria-label": tool.label } });
      if (tool.description) {
        const desc = h("div", { class: "tool-card-desc", text: tool.description, attrs: { "aria-hidden": "true" } });
        desc.id = `toolCardDesc-${section}-${name}`;
        card.appendChild(desc);
        btn.setAttribute("aria-describedby", desc.id);
      }
      card.appendChild(btn);
      btn.addEventListener("click", () => opts.onOpen(tool.key));
      attachMenu(card, () => toolMenu(tool.key));
      cards.set(tool.key, card);
    }
  }
  if (homeGrid) homeGrid.replaceChildren(...cards.values());

  for (const b of opts.bottom ?? []) {
    const row = navRow({ id: b.id, title: b.title ?? b.label, icon: b.icon, label: b.label, ariaLabel: b.label });
    row.btn.addEventListener("click", () => b.onClick());
    navBottom.appendChild(row.li);
  }

  /* Up and Down move between the rows' buttons, wrapping at neither end. */
  root.addEventListener("keydown", (e: KeyboardEvent) => {
    if (e.key !== "ArrowUp" && e.key !== "ArrowDown") return;
    const target = e.target as HTMLElement;
    if (!target.classList?.contains("nav-item-btn")) return;
    const btns = Array.from(root.querySelectorAll<HTMLElement>(".nav-item-btn")).filter(
      (b) => (b.parentElement as HTMLElement).style.display !== "none",
    );
    const at = btns.indexOf(target);
    const next = btns[at + (e.key === "ArrowUp" ? -1 : 1)];
    e.preventDefault();
    next?.focus();
  });

  /* ----- Menus ----------------------------------------------------------- */

  function customizeRow(): MenuItem[] {
    return opts.onCustomize ? [{ label: text.customize, onClick: opts.onCustomize }] : [];
  }

  function sortMenu(): MenuItem[] {
    const current = state().sort;
    return SIDEBAR_SORT_MENU.map((s) => ({ label: s.label, disabled: current === s.mode, onClick: () => sort(s.mode) }));
  }

  function toolMenu(key: string): MenuItem[] {
    return [
      { label: text.open, onClick: () => opts.onOpen(key) },
      { label: text.hide, onClick: () => setShown(key, false) },
      ...customizeRow(),
      { label: text.sort, submenu: sortMenu() },
    ];
  }

  /* ----- State ----------------------------------------------------------- */

  function state(): SidebarState {
    return opts.load();
  }

  function put(next: Partial<SidebarState>): void {
    opts.save({ ...state(), ...next });
  }

  function apply(): void {
    // Sorted here as well as when a sort is picked, so the usage sorts stay
    // live: opening a tool re-ranks the sidebar on the spot.
    const current = state();
    const sorted = sortSidebarItems(tools, current.items, current.sort);
    if (sorted.some((it, i) => it !== current.items[i])) put({ items: sorted });
    const { items, grouped } = state();
    const useGroups = grouped && groups.length > 0;

    navList.querySelectorAll(".nav-group-label").forEach((el) => el.remove());
    homeGrid?.querySelectorAll(".tool-card-group-head").forEach((el) => el.remove());

    const shownSet = new Set(items.filter((it) => it.pinned).map((it) => it.key));
    shownGroups(groups, items, useGroups).forEach((group, index) => {
      if (group.label !== null) {
        const navHead = h("li", { class: "nav-group-label" }, h("span", { class: "nav-group-rule", attrs: { "aria-hidden": "true" } }), h("span", { class: "nav-group-text", text: group.label }));
        const cardHead = h(
          "div",
          { class: "tool-card-group-head", attrs: { role: "heading", "aria-level": "2" } },
          h("span", { class: "tool-card-group-text", text: group.label }),
          h("span", { class: "tool-card-group-rule", attrs: { "aria-hidden": "true" } }),
        );
        if (index === 0) {
          navHead.classList.add("is-first");
          cardHead.classList.add("is-first");
        }
        navList.appendChild(navHead);
        homeGrid?.appendChild(cardHead);
      }
      for (const key of group.keys) {
        const row = rows.get(key);
        if (row) {
          row.style.display = "";
          navList.appendChild(row);
        }
        const card = cards.get(key);
        if (card) {
          card.style.display = "";
          homeGrid!.appendChild(card);
        }
      }
    });
    for (const tool of tools) {
      if (shownSet.has(tool.key)) continue;
      const row = rows.get(tool.key);
      if (row) row.style.display = "none";
      const card = cards.get(tool.key);
      if (card) card.style.display = "none";
    }

    applyBlades();
    window.dispatchEvent(new CustomEvent("sidebarchange"));
    opts.onChange?.();
  }

  /* Blades gives each tool one of five colors by where it is drawn, so the
     order is stamped as data-blade on the row, the card and the tool's view
     (#<section>-tool-<tool>), and on <body> for the open tool. */
  function bladeOrder(): string[] {
    const { items, grouped } = state();
    return bladeOrderedKeys(tools, groups, items, grouped && groups.length > 0);
  }

  function applyBlades(): void {
    const order = bladeOrder();
    order.forEach((key, i) => {
      const blade = String((i % BLADE_COUNT) + 1);
      const row = rows.get(key);
      if (row) row.dataset.blade = blade;
      const card = cards.get(key);
      if (card) card.dataset.blade = blade;
      const { section, tool } = split(key);
      const view = document.getElementById(`${section}-tool-${tool}`);
      if (view) view.dataset.blade = blade;
    });
    markBody();
  }

  function markBody(): void {
    if (activeKey && activeKey !== "home" && toolOf(activeKey)) {
      document.body.dataset.activeTool = activeKey;
      document.body.dataset.activeBlade = String(bladeFor(activeKey, bladeOrder()));
    } else {
      delete document.body.dataset.activeTool;
      delete document.body.dataset.activeBlade;
    }
  }

  function setActive(key: string | null): void {
    activeKey = key;
    const all: [string, HTMLElement][] = [...rows.entries()];
    if (homeRow) all.push(["home", homeRow.li]);
    for (const [k, li] of all) {
      const on = k === key;
      li.classList.toggle("active", on);
      const btn = li.querySelector<HTMLElement>(".nav-item-btn");
      if (on) btn?.setAttribute("aria-current", "page");
      else btn?.removeAttribute("aria-current");
    }
    markBody();
  }

  function recordUse(key: string): void {
    const { items, sort: mode } = state();
    if (!items.some((it) => it.key === key)) return;
    put({ items: withUsage(items, key) });
    if (mode === "recent" || mode === "used") apply();
  }

  function isShown(key: string): boolean {
    return state().items.find((it) => it.key === key)?.pinned ?? true;
  }

  function setShown(key: string, shown: boolean): void {
    const { items } = state();
    const next = withShown(items, key, shown);
    if (next === items) return;
    put({ items: next });
    apply();
    if (!shown && activeKey === key) opts.onHiddenWhileOpen?.(key);
  }

  function showAll(): number {
    const { items } = state();
    const count = items.filter((it) => !it.pinned).length;
    if (count === 0) return 0;
    put({ items: withAllShown(items) });
    apply();
    flash(text.unhidden(count), "success");
    return count;
  }

  function sort(mode: SidebarSortMode): void {
    if (!SIDEBAR_SORT_MODES.includes(mode)) return;
    put({ sort: mode });
    apply();
    flash(SIDEBAR_SORT_TOASTS[mode], "success");
  }

  function setGrouped(on: boolean): void {
    put({ grouped: on });
    apply();
    flash(on ? text.groupsOn : text.groupsOff, "success");
  }

  function move(key: string, step: number): boolean {
    const { items, grouped } = state();
    const next = withMove(items, key, step, grouped && groups.length > 0);
    if (next === items) return false;
    // A hand-placed order is the mode from here on, or the active sort would
    // undo it on the next draw.
    put({ items: next, sort: "custom" });
    apply();
    return true;
  }

  function setShownOrder(keys: string[]): void {
    const { items } = state();
    const current = items.filter((it) => it.pinned).map((it) => it.key);
    // A drag that moved nothing must not switch the sort to Custom.
    if (keys.length === current.length && keys.every((k, i) => k === current[i])) return;
    const byKey = new Map(items.map((it) => [it.key, it]));
    const shown = keys.map((k) => byKey.get(k)).filter((it): it is SidebarItemState => !!it && it.pinned);
    if (shown.length !== current.length) return;
    put({ items: [...shown, ...items.filter((it) => !it.pinned)], sort: "custom" });
    apply();
  }

  function setAttention(key: string, on: boolean): void {
    const row = rows.get(key);
    if (row) setAttentionPulse(row, "attention-pulse", on);
    // Every card for the tool: an app may draw a second one elsewhere.
    const { section, tool } = split(key);
    document
      .querySelectorAll<HTMLElement>(`.tool-card[data-section="${section}"][data-tool="${tool}"]`)
      .forEach((card) => setAttentionPulse(card, "attention-pulse", on));
  }

  function setExpanded(on: boolean): void {
    root.classList.toggle("expanded", on);
    toggle.btn.setAttribute("aria-pressed", String(on));
  }

  function isExpanded(): boolean {
    return root.classList.contains("expanded");
  }

  return {
    tools,
    groups,
    text,
    state,
    apply,
    setActive,
    recordUse,
    isShown,
    setShown,
    showAll,
    sort,
    setGrouped,
    move,
    setShownOrder,
    bladeFor: (key) => bladeFor(key, bladeOrder()),
    setAttention,
    rowFor: (key) => rows.get(key) ?? null,
    cardFor: (key) => cards.get(key) ?? null,
    setExpanded,
    isExpanded,
    sortMenu,
  };
}
