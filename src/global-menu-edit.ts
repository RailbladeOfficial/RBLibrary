/* =============================================================================
   EDIT GLOBAL RIGHT CLICK MENU ACTIONS: the screen that edits the global rows
   -----------------------------------------------------------------------------
   Which rows every background right-click ends with, and in what order. The
   rows and their rules are global-menu.ts; this file is only the screen.
   Moved from Swiss RB Knife's core/menu-edit.ts and its markup in index.html
   in RBLibrary 0.6.0. It is built here, in code, so an app has nothing to
   write in its page: createGlobalMenuEditor() makes it, and the app opens it
   from wherever its settings are.

   Shaped like Swiss RB Knife's Edit Home/Sidebar on purpose, and drawn with
   the same edit-list styles (menus/menus.css): drag to reorder (which
   switches the sort to Custom), the eye to show or hide, a Sort select over
   the top. Two rows break the pattern, and each is shown as such rather than
   refused after the fact:

     the pinned row   always last, so it has no drag handle.
     a tool's row     grayed, undraggable and unswitchable while its tool is
                      turned off, with a line saying so.

   NO TOASTS. Everything done here shows in the list as it happens.

   KEYBOARD AND SCREEN READERS. A row's drag handle is also a button: Up and
   Down move the row, the same as a drag. Each eye is named for its row. A
   move or a show/hide is said aloud through a live region, and focus stays on
   the control that was used, though the list is drawn again around it.

   Uses Swiss RB Knife's settings-row, settings-label-col and
   settings-status-badge styles for its Sort and keep rows, which are still the
   app's (docs/menus.md).
============================================================================= */

import { announceIn, makeLiveRegion } from "./a11y.ts";
import {
  GLOBAL_MENU_SORTS,
  freshGlobalMenu,
  orderGlobalMenu,
  type GlobalMenu,
  type GlobalMenuItemState,
  type GlobalMenuSort,
  type GlobalMenuState,
} from "./global-menu.ts";
import { Modal } from "./modal.ts";

export interface GlobalMenuEditorOptions {
  /** The window's title. */
  title?: string;
  /** The line over the list. */
  hint?: string;
  /** The pinned row's handle's tooltip. */
  lastNote?: string;
  /** Gives the window a Back arrow, for one opened from somewhere it should
   *  return to (Settings). Runs after the window has closed. */
  onBack?: () => void;
  /** The Back arrow's name. */
  backTitle?: string;
  /** Runs after every change the user makes, for a count shown elsewhere. */
  onChange?: () => void;
}

export interface GlobalMenuEditor {
  readonly modal: Modal;
  open(): void;
  close(): void;
}

/** The live region the editor speaks through. */
export const GLOBAL_MENU_EDIT_STATUS_ID = "rbGlobalMenuEditStatus";

const DRAG_HANDLE_SVG = `
  <svg viewBox="0 0 24 24" fill="currentColor" stroke="none">
    <circle cx="8" cy="6" r="1.6" /><circle cx="16" cy="6" r="1.6" />
    <circle cx="8" cy="12" r="1.6" /><circle cx="16" cy="12" r="1.6" />
    <circle cx="8" cy="18" r="1.6" /><circle cx="16" cy="18" r="1.6" />
  </svg>`;
const EYE_SVG_ATTRS = 'viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"';
const EYE_SHOWN_SVG = `<svg ${EYE_SVG_ATTRS}><path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/><circle cx="12" cy="12" r="3"/></svg>`;
const EYE_HIDDEN_SVG = `<svg ${EYE_SVG_ATTRS}><path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94"/><path d="M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19"/><line x1="1" y1="1" x2="23" y2="23"/></svg>`;
const BACK_SVG = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><polyline points="15 18 9 12 15 6" /></svg>`;
const CLOSE_SVG = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round"><line x1="18" y1="6" x2="6" y2="18" /><line x1="6" y1="6" x2="18" y2="18" /></svg>`;

const SORT_LABELS: Record<GlobalMenuSort, string> = {
  classic: "Classic",
  az: "A-Z",
  za: "Z-A",
  custom: "Custom (dragged)",
};

/** Builds an element: tag, class, attributes, then children. */
function h(
  tag: string,
  props: { id?: string; class?: string; text?: string; attrs?: Record<string, string>; style?: string } = {},
  ...children: HTMLElement[]
): HTMLElement {
  const el = document.createElement(tag);
  if (props.id) el.id = props.id;
  if (props.class) el.className = props.class;
  if (props.text !== undefined) el.textContent = props.text;
  for (const [k, v] of Object.entries(props.attrs ?? {})) el.setAttribute(k, v);
  if (props.style) el.setAttribute("style", props.style);
  children.forEach((c) => el.appendChild(c));
  return el;
}

/** A row's name as it is said: without the ellipsis a row that opens
 *  something carries, which a screen reader would read out. */
const spoken = (label: string): string => label.replace(/…$/, "");

/** Builds the editor's window on <body>, closed. Call once. */
export function createGlobalMenuEditor(menu: GlobalMenu, opts: GlobalMenuEditorOptions = {}): GlobalMenuEditor {
  const { config } = menu;
  const { defs, keep } = config;
  const lastId = defs.find((d) => d.last)?.id;
  const lastLabel = lastId ? spoken(defs.find((d) => d.id === lastId)!.label).split(" ")[0] : "";
  const def = (id: string) => defs.find((d) => d.id === id)!;
  const toolLabel = (key: string): string => config.toolLabel?.(key) ?? key;

  /* ----- The window ------------------------------------------------------ */

  const header = h("div", { class: "modal-header" });
  let backBtn: HTMLElement | null = null;
  if (opts.onBack) {
    backBtn = h("button", { id: "globalMenuEditBack", class: "nav-back-btn modal-header-left", attrs: { title: opts.backTitle ?? "Back" } });
    backBtn.innerHTML = BACK_SVG;
    header.appendChild(backBtn);
  }
  header.appendChild(h("span", { text: opts.title ?? "Edit Global Right Click Menu Actions" }));
  const closeBtn = h("button", { id: "globalMenuEditClose", class: "modal-close-btn modal-header-right", attrs: { title: "Close" } });
  closeBtn.innerHTML = CLOSE_SVG;
  header.appendChild(closeBtn);

  const sortSelect = h("select", { id: "globalMenuSortSelect", class: "settings-select", attrs: { "aria-label": "Sort" } }) as HTMLSelectElement;
  for (const sort of GLOBAL_MENU_SORTS) {
    const option = h("option", { text: SORT_LABELS[sort], attrs: { value: sort } }) as HTMLOptionElement;
    option.value = sort;
    // Custom is reached by dragging, never picked.
    if (sort === "custom") option.disabled = true;
    sortSelect.appendChild(option);
  }
  const controls = h("div", { class: "sidebar-edit-controls" }, h("div", { class: "settings-row" }, h("span", { text: "Sort:" }), sortSelect));

  let keepToggle: HTMLInputElement | null = null;
  let keepLabel: HTMLElement | null = null;
  let keepRow: HTMLElement | null = null;
  if (keep) {
    const info = h("button", { class: "info-trigger-btn", text: "\u2139", attrs: { type: "button", "data-tooltip": keep.info } });
    keepToggle = h("input", {
      id: "globalMenuKeepViewToggle",
      attrs: { type: "checkbox", "aria-label": keep.label.replace(/:\s*$/, "") },
    }) as HTMLInputElement;
    keepToggle.type = "checkbox";
    keepToggle.checked = true;
    // The switch says On or Off itself; the word beside it is for the eye.
    keepLabel = h("span", { id: "globalMenuKeepViewLabel", text: "On", attrs: { "aria-hidden": "true" } });
    keepRow = h(
      "div",
      { class: "settings-row" },
      h("div", { class: "settings-label-col" }, h("span", { text: keep.label }), info),
      h(
        "div",
        { class: "toggle-with-label" },
        keepLabel,
        h("label", { class: "toggle-switch" }, keepToggle, h("span", { class: "toggle-slider" })),
      ),
    );
    controls.appendChild(keepRow);
  }

  const listEl = h("div", { id: "globalMenuEditList", class: "sidebar-edit-list", attrs: { role: "list", "aria-label": "Shown" } });
  const hiddenListEl = h("div", { id: "globalMenuEditHiddenList", class: "sidebar-edit-list", attrs: { role: "list", "aria-label": "Hidden" } });
  const unhideAllBtn = h("button", {
    id: "globalMenuUnhideAllBtn",
    class: "sidebar-unhide-all-btn",
    text: "Unhide All",
    attrs: { title: "Show every hidden row whose tool is turned on" },
  });
  const hiddenSectionEl = h(
    "div",
    { id: "globalMenuEditHiddenSection", style: "display:none;" },
    h("div", { class: "sidebar-edit-section-divider" }, h("span", { text: "Hidden" }), unhideAllBtn),
    hiddenListEl,
  );
  const resetBtn = h("button", { id: "globalMenuResetBtn", class: "modal-cancel-btn", text: "Reset to Default" });

  const body = h(
    "div",
    { class: "modal-body", style: "text-align:left;" },
    controls,
    h("p", {
      class: "sidebar-edit-hint",
      text:
        opts.hint ??
        `The rows at the end of every right-click menu. Drag to reorder, which switches you to a custom order. Click the eye to show or hide a row.${lastLabel ? ` ${lastLabel} always stays last.` : ""}`,
    }),
    listEl,
    hiddenSectionEl,
    h("div", { class: "global-menu-edit-actions" }, resetBtn),
  );

  const backdrop = h(
    "div",
    { id: "globalMenuEditBackdrop", class: "modal-backdrop", style: "display: none;" },
    h("div", { class: "modal sidebar-edit-modal" }, header, body),
  );
  document.body.appendChild(backdrop);

  const status = makeLiveRegion(GLOBAL_MENU_EDIT_STATUS_ID, false);

  /* ----- The list -------------------------------------------------------- */

  const state = (): GlobalMenuState => config.load();
  const orderedRows = (): GlobalMenuItemState[] => menu.ordered();

  /** The control to give focus back to once the list is drawn again. */
  let refocus: { id: string; part: "handle" | "eye" } | null = null;

  /** Stores the change and draws it. Replaces the stored list rather than
   *  editing it in place: the default list is a shared object. */
  function commit(items: GlobalMenuItemState[], sort: GlobalMenuSort = state().sort, keepOn: boolean = state().keep): void {
    config.save({ items: items.map((it) => ({ ...it })), sort, keep: keepOn });
    render();
    opts.onChange?.();
  }

  let dragId: string | null = null;

  function buildRow(item: GlobalMenuItemState): HTMLElement {
    const d = def(item.id);
    const available = menu.available(item.id);
    const isLast = item.id === lastId;
    const draggable = available && !isLast && item.shown;
    const name = spoken(d.label);

    const row = h("div", { class: "sidebar-edit-item", attrs: { role: "listitem" } });
    if (!item.shown || !available) row.classList.add("sidebar-edit-item-hidden");
    row.dataset.key = item.id;

    const handle = h("span", {
      class: draggable ? "sidebar-edit-drag-handle" : "sidebar-edit-drag-handle sidebar-edit-drag-handle-disabled",
    });
    handle.innerHTML = DRAG_HANDLE_SVG;
    handle.title = isLast ? opts.lastNote ?? `${lastLabel} always stays last` : draggable ? "Drag to reorder" : "";
    if (draggable) {
      handle.setAttribute("role", "button");
      handle.setAttribute("tabindex", "0");
      handle.setAttribute("aria-label", `Move ${name}, with the up and down arrow keys`);
      handle.addEventListener("keydown", (e: KeyboardEvent) => {
        if (e.key !== "ArrowUp" && e.key !== "ArrowDown") return;
        e.preventDefault();
        moveBy(item.id, e.key === "ArrowUp" ? -1 : 1);
      });
    } else {
      handle.setAttribute("aria-hidden", "true");
    }
    row.appendChild(handle);

    row.appendChild(h("span", { class: "sidebar-edit-name", text: d.label }));

    // Hidden, but still in the menu while it is needed, if the keep switch is
    // on. Said here, or the row reads as off when it is not.
    if (keep && item.id === keep.id && !item.shown && state().keep) {
      row.appendChild(h("span", { class: "global-menu-edit-note", text: keep.note }));
    }
    if (available && d.whenNote) row.appendChild(h("span", { class: "global-menu-edit-note", text: d.whenNote }));
    if (!available && d.tool) {
      row.appendChild(h("span", { class: "global-menu-edit-note", text: `${toolLabel(d.tool)} is turned off` }));
    }
    // Which tool a quick action belongs to, beside the switch for it. Here
    // only: in the menu itself the row's own words are enough.
    if (d.tool) row.appendChild(h("span", { class: "global-menu-edit-tool", text: toolLabel(d.tool) }));

    const eye = h("button", { class: item.shown ? "sidebar-edit-visibility-btn" : "sidebar-edit-visibility-btn is-hidden" }) as HTMLButtonElement;
    eye.innerHTML = item.shown ? EYE_SHOWN_SVG : EYE_HIDDEN_SVG;
    eye.disabled = !available;
    eye.title = !available
      ? `Turn ${toolLabel(d.tool ?? "")} back on to use this`
      : item.shown
        ? "Hide from right-click menus"
        : "Show in right-click menus";
    eye.setAttribute(
      "aria-label",
      !available ? `${name}: ${eye.title}` : item.shown ? `Hide ${name} from right-click menus` : `Show ${name} in right-click menus`,
    );
    eye.addEventListener("click", () => {
      refocus = { id: item.id, part: "eye" };
      announceIn(status, `${name} ${item.shown ? "hidden" : "shown"}`);
      commit(state().items.map((it) => (it.id === item.id ? { ...it, shown: !it.shown } : it)));
    });
    row.appendChild(eye);

    if (draggable) attachDrag(row, item.id);
    return row;
  }

  /** Moves a shown row up or down one place, the keyboard's drag. */
  function moveBy(id: string, step: -1 | 1): void {
    const shown = orderedRows().filter((it) => it.shown);
    const hidden = orderedRows().filter((it) => !it.shown);
    const from = shown.findIndex((it) => it.id === id);
    const to = from + step;
    // Nothing goes below the pinned row, and nothing past either end.
    if (from < 0 || to < 0 || to >= shown.length || shown[to].id === lastId) return;
    const [moved] = shown.splice(from, 1);
    shown.splice(to, 0, moved);
    refocus = { id, part: "handle" };
    announceIn(status, `${spoken(def(id).label)} moved to ${to + 1} of ${shown.length}`);
    commit(orderGlobalMenu(defs, [...shown, ...hidden], "custom"), "custom");
  }

  function attachDrag(row: HTMLElement, id: string): void {
    row.draggable = true;
    row.addEventListener("dragstart", (e: DragEvent) => {
      dragId = id;
      row.classList.add("dragging");
      e.dataTransfer?.setData("text/plain", id);
    });
    // The order is read back off the DOM at dragend, so a release anywhere
    // lands it, the same as every other dragged list.
    row.addEventListener("dragend", () => {
      row.classList.remove("dragging");
      dragId = null;
      commitOrderFromDom();
    });
    row.addEventListener("dragover", (e: DragEvent) => {
      e.preventDefault();
      if (!dragId || dragId === id) return;
      const dragged = listEl.querySelector<HTMLElement>(`[data-key="${CSS.escape(dragId)}"]`);
      if (!dragged) return;
      const rect = row.getBoundingClientRect();
      const before = e.clientY - rect.top < rect.height / 2;
      listEl.insertBefore(dragged, before ? row : row.nextSibling);
    });
    row.addEventListener("drop", (e) => e.preventDefault());
  }

  /** Reads the shown list's order back after a drag. Only the shown rows move;
   *  the hidden ones keep their order and follow them. */
  function commitOrderFromDom(): void {
    const ids = Array.from(listEl.querySelectorAll<HTMLElement>("[data-key]")).map((el) => el.dataset.key!);
    const current = orderedRows().filter((it) => it.shown).map((it) => it.id);
    // A drag that moved nothing must not switch the sort to Custom.
    if (ids.length !== current.length || ids.every((id, i) => id === current[i])) {
      render();
      return;
    }
    const byId = new Map(state().items.map((it) => [it.id, it]));
    const shown = ids.map((id) => byId.get(id)).filter((it): it is GlobalMenuItemState => it !== undefined);
    const hidden = orderedRows().filter((it) => !it.shown);
    // Dropped whole if the list and the setting disagree about how many there are.
    if (shown.length + hidden.length !== state().items.length) {
      render();
      return;
    }
    // orderGlobalMenu puts the pinned row back last if the drag left something under it.
    commit(orderGlobalMenu(defs, [...shown, ...hidden], "custom"), "custom");
  }

  /* Shown rows on top, in menu order and draggable; hidden ones in a group of
     their own underneath. A hidden row has no place in the menu, so it has no
     order to drag. */
  function render(): void {
    const current = state();
    if (keep && keepToggle && keepLabel && keepRow) {
      /* The switch only has something to decide while the kept row is hidden.
         While it is shown, it is in the menu anyway, so the switch reads On and
         is locked. The stored choice is left as it is. */
      const keptShown = current.items.find((it) => it.id === keep.id)?.shown ?? true;
      const keepOn = keptShown || current.keep;
      keepToggle.checked = keepOn;
      keepToggle.disabled = keptShown;
      keepLabel.textContent = keepOn ? "On" : "Off";
      keepRow.classList.toggle("global-menu-edit-locked", keptShown);
    }
    const rows = orderedRows();
    const shown = rows.filter((it) => it.shown);
    const hidden = rows.filter((it) => !it.shown);
    listEl.replaceChildren(...shown.map(buildRow));
    hiddenListEl.replaceChildren(...hidden.map(buildRow));
    hiddenSectionEl.style.display = hidden.length > 0 ? "" : "none";
    sortSelect.value = current.sort;

    if (refocus) {
      const { id, part } = refocus;
      refocus = null;
      const row = [...listEl.querySelectorAll<HTMLElement>("[data-key]"), ...hiddenListEl.querySelectorAll<HTMLElement>("[data-key]")].find(
        (r) => r.dataset.key === id,
      );
      const target = row?.querySelector<HTMLElement>(part === "eye" ? ".sidebar-edit-visibility-btn" : ".sidebar-edit-drag-handle");
      if (target && target.getAttribute("aria-hidden") !== "true") target.focus();
      else row?.querySelector<HTMLElement>(".sidebar-edit-visibility-btn")?.focus();
    }
  }

  /* ----- Wiring ---------------------------------------------------------- */

  const modal = new Modal(backdrop, { closeOnEsc: true, onOpen: render });

  backBtn?.addEventListener("click", () => {
    modal.close();
    opts.onBack?.();
  });
  closeBtn.addEventListener("click", () => modal.close());

  sortSelect.addEventListener("change", () => {
    const sort = sortSelect.value as GlobalMenuSort;
    if (sort === "custom" || !GLOBAL_MENU_SORTS.includes(sort)) {
      render();
      return;
    }
    // The sorted order becomes the stored order, so a later drag starts from
    // what is on screen rather than from an order nobody can see.
    commit(orderGlobalMenu(defs, state().items, sort), sort);
  });

  /** Shows every hidden row whose tool is on. A row whose tool is off stays
   *  hidden: switching it on would change nothing in the menu. */
  unhideAllBtn.addEventListener("click", () => {
    const unhide = state().items.filter((it) => !it.shown && menu.available(it.id));
    if (unhide.length === 0) return;
    const ids = new Set(unhide.map((it) => it.id));
    announceIn(status, `${unhide.length} ${unhide.length === 1 ? "row" : "rows"} shown`);
    commit(state().items.map((it) => (ids.has(it.id) ? { ...it, shown: true } : it)));
    // The button has gone with the Hidden group, so focus goes to the list.
    listEl.querySelector<HTMLElement>(".sidebar-edit-visibility-btn")?.focus();
  });

  keepToggle?.addEventListener("change", () => {
    // Locked while the kept row is shown, so this is only ever a real choice.
    if (keepToggle!.disabled) return;
    commit(state().items, state().sort, keepToggle!.checked);
  });

  resetBtn.addEventListener("click", () => {
    announceIn(status, "Back to the default rows");
    commit(freshGlobalMenu(defs), "classic", true);
  });

  return {
    modal,
    open: () => modal.open(),
    close: () => modal.close(),
  };
}
