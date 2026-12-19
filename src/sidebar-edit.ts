/* =============================================================================
   CUSTOMIZE HOME/SIDEBAR: the window that edits the tool list
   -----------------------------------------------------------------------------
   Which tools the sidebar and Home show, in what order, sorted how, grouped
   or not. Moved from Swiss RB Knife's sidebar-edit.ts and its markup in
   index.html in RBLibrary 0.12.0, and built here in code with SRBK's ids, so
   an app has nothing to write in its page.

   Drawn with the edit-list styles the global menu editor shares
   (menus/menus.css): drag to reorder (which switches the sort to Custom), the
   eye to show or hide, a Sort select and the Categories switch over the top.
   With categories on, the shown list is split by group, and a tool can't be
   dragged or moved out of its own.

   KEYBOARD AND SCREEN READERS. A row's drag handle is also a button: Up and
   Down move the row, the same as a drag. Each eye is named for its tool. A
   move or a show/hide is said aloud through a live region, and focus stays on
   the control that was used, though the list is drawn again around it. The
   sort and categories changes are said by their toasts, so not twice.

   Uses the app's settings-row, settings-label-col and settings-select styles
   for its Sort and Categories rows, which are still the app's until the
   Settings screen moves (docs/sidebar.md).
============================================================================= */

import { announceIn, makeLiveRegion } from "./a11y.ts";
import { BACK_SVG, CLOSE_SVG, h } from "./dom.ts";
import { Modal } from "./modal.ts";
import type { Sidebar } from "./sidebar.ts";
import { SIDEBAR_SORT_LABELS, SIDEBAR_SORT_MODES, groupOf, placeOf, type SidebarItemState, type SidebarSortMode } from "./tool-list.ts";

export interface SidebarEditorOptions {
  /** The window's title. */
  title?: string;
  /** The line over the list. */
  hint?: string;
  /** The Categories switch's (i) text. */
  groupsInfo?: string;
  /** Gives the window a Back arrow, for one opened from somewhere it should
   *  return to (Settings). Runs after the window has closed. */
  onBack?: () => void;
  /** The Back arrow's name. */
  backTitle?: string;
}

export interface SidebarEditor {
  readonly modal: Modal;
  open(): void;
  close(): void;
  /** Draws the list again, if the window is open. */
  refresh(): void;
}

/** The live region the editor speaks through. */
export const SIDEBAR_EDIT_STATUS_ID = "rbSidebarEditStatus";

const DRAG_HANDLE_SVG = `
  <svg viewBox="0 0 24 24" fill="currentColor" stroke="none">
    <circle cx="8" cy="6" r="1.6" /><circle cx="16" cy="6" r="1.6" />
    <circle cx="8" cy="12" r="1.6" /><circle cx="16" cy="12" r="1.6" />
    <circle cx="8" cy="18" r="1.6" /><circle cx="16" cy="18" r="1.6" />
  </svg>`;
const EYE_SVG_ATTRS = 'viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"';
const EYE_SHOWN_SVG = `<svg ${EYE_SVG_ATTRS}><path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/><circle cx="12" cy="12" r="3"/></svg>`;
const EYE_HIDDEN_SVG = `<svg ${EYE_SVG_ATTRS}><path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94"/><path d="M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19"/><line x1="1" y1="1" x2="23" y2="23"/></svg>`;

/** Builds the editor's window on <body>, closed. Call once. */
export function createSidebarEditor(sidebar: Sidebar, opts: SidebarEditorOptions = {}): SidebarEditor {
  const { tools, groups } = sidebar;
  const hasGroups = groups.length > 0;
  const label = (key: string): string => tools.find((t) => t.key === key)?.label ?? key;
  const grouped = (): boolean => hasGroups && sidebar.state().grouped;

  /* ----- The window ------------------------------------------------------ */

  const header = h("div", { class: "modal-header" });
  let backBtn: HTMLElement | null = null;
  if (opts.onBack) {
    backBtn = h("button", { id: "sidebarEditBack", class: "nav-back-btn modal-header-left", attrs: { title: opts.backTitle ?? "Back" } });
    backBtn.innerHTML = BACK_SVG;
    header.appendChild(backBtn);
  }
  header.appendChild(h("span", { text: opts.title ?? "Edit Home/Sidebar" }));
  const closeBtn = h("button", { id: "sidebarEditClose", class: "modal-close-btn modal-header-right", attrs: { title: "Close" } });
  closeBtn.innerHTML = CLOSE_SVG;
  header.appendChild(closeBtn);

  const sortSelect = h("select", { id: "sidebarSortSelect", class: "settings-select", attrs: { "aria-label": "Sort" } }) as HTMLSelectElement;
  for (const mode of SIDEBAR_SORT_MODES) {
    const option = h("option", { text: SIDEBAR_SORT_LABELS[mode], attrs: { value: mode } }) as HTMLOptionElement;
    option.value = mode;
    // Custom is reached by dragging, never picked; shown so the select can
    // still say which order you are in.
    if (mode === "custom") option.disabled = true;
    sortSelect.appendChild(option);
  }
  const controls = h("div", { class: "sidebar-edit-controls" }, h("div", { class: "settings-row" }, h("span", { text: "Sort:" }), sortSelect));

  let groupsToggle: HTMLInputElement | null = null;
  let groupsLabel: HTMLElement | null = null;
  if (hasGroups) {
    const info = h("button", {
      class: "info-trigger-btn",
      text: "\u2139",
      attrs: {
        type: "button",
        "data-tooltip":
          opts.groupsInfo ??
          "Groups the sidebar and Home under category headings. Needs the sidebar expanded to show them. Order, pins and hidden tools are unaffected.",
      },
    });
    groupsToggle = h("input", { id: "toolCategoriesToggle", attrs: { type: "checkbox", "aria-label": "Categories" } }) as HTMLInputElement;
    groupsToggle.type = "checkbox";
    // The switch says On or Off itself; the word beside it is for the eye.
    groupsLabel = h("span", { id: "toolCategoriesLabel", text: "Disabled", attrs: { "aria-hidden": "true" } });
    controls.appendChild(
      h(
        "div",
        { class: "settings-row" },
        h("div", { class: "settings-label-col" }, h("span", { text: "Categories:" }), info),
        h("div", { class: "toggle-with-label" }, groupsLabel, h("label", { class: "toggle-switch" }, groupsToggle, h("span", { class: "toggle-slider" }))),
      ),
    );
  }

  const listEl = h("div", { id: "sidebarEditShownList", class: "sidebar-edit-list", attrs: { role: "list", "aria-label": "Shown" } });
  const hiddenListEl = h("div", { id: "sidebarEditHiddenList", class: "sidebar-edit-list", attrs: { role: "list", "aria-label": "Hidden" } });
  const unhideAllBtn = h("button", { id: "sidebarUnhideAllBtn", class: "sidebar-unhide-all-btn", text: "Unhide All", attrs: { title: "Show every hidden tool again" } });
  const hiddenSectionEl = h(
    "div",
    { id: "sidebarEditHiddenSection", style: "display:none;" },
    h("div", { class: "sidebar-edit-section-divider" }, h("span", { text: "Hidden" }), unhideAllBtn),
    hiddenListEl,
  );

  const body = h(
    "div",
    { class: "modal-body", style: "text-align:left;" },
    controls,
    h("p", {
      class: "sidebar-edit-hint",
      text: opts.hint ?? "Drag to reorder, which switches you to a custom order. Click the eye to show or hide a tool on the sidebar and Home dashboard.",
    }),
    listEl,
    hiddenSectionEl,
  );

  const backdrop = h(
    "div",
    { id: "sidebarEditBackdrop", class: "modal-backdrop", style: "display: none;" },
    h("div", { class: "modal sidebar-edit-modal" }, header, body),
  );
  document.body.appendChild(backdrop);

  const status = makeLiveRegion(SIDEBAR_EDIT_STATUS_ID, false);

  /* ----- The list -------------------------------------------------------- */

  /** The control to give focus back to once the list is drawn again. */
  let refocus: { key: string; part: "handle" | "eye" } | null = null;
  /** True while one of the editor's own controls is changing the list. The
   *  app's onChange often calls refresh(), which would draw the list a second
   *  time after the focus had been put back, and drop it. */
  let busy = false;
  /** Runs a change made here, then draws the list once. */
  function act(change: () => void): void {
    busy = true;
    try {
      change();
    } finally {
      busy = false;
    }
    render();
  }
  let dragKey: string | null = null;

  function buildRow(item: SidebarItemState, draggable: boolean): HTMLElement {
    const name = label(item.key);
    const row = h("div", { class: draggable ? "sidebar-edit-item" : "sidebar-edit-item sidebar-edit-item-hidden", attrs: { role: "listitem" } });
    row.dataset.key = item.key;

    const handle = h("span", { class: draggable ? "sidebar-edit-drag-handle" : "sidebar-edit-drag-handle sidebar-edit-drag-handle-disabled" });
    handle.innerHTML = DRAG_HANDLE_SVG;
    handle.title = "Drag to reorder";
    if (draggable) {
      handle.setAttribute("role", "button");
      handle.setAttribute("tabindex", "0");
      handle.setAttribute("aria-label", `Move ${name}, with the up and down arrow keys`);
      handle.addEventListener("keydown", (e: KeyboardEvent) => {
        if (e.key !== "ArrowUp" && e.key !== "ArrowDown") return;
        e.preventDefault();
        moveBy(item.key, e.key === "ArrowUp" ? -1 : 1);
      });
    } else {
      handle.setAttribute("aria-hidden", "true");
    }
    row.appendChild(handle);

    const iconWrap = h("span", { class: "sidebar-edit-icon", attrs: { "aria-hidden": "true" } });
    const icon = h("span", { class: "nav-icon" });
    icon.innerHTML = tools.find((t) => t.key === item.key)?.icon ?? "";
    iconWrap.appendChild(icon);
    row.appendChild(iconWrap);

    row.appendChild(h("span", { class: "sidebar-edit-name", text: name }));

    const eye = h("button", { class: item.pinned ? "sidebar-edit-visibility-btn" : "sidebar-edit-visibility-btn is-hidden" }) as HTMLButtonElement;
    eye.innerHTML = item.pinned ? EYE_SHOWN_SVG : EYE_HIDDEN_SVG;
    eye.title = item.pinned ? "Hide from sidebar and Home" : "Show on sidebar and Home";
    eye.setAttribute("aria-label", item.pinned ? `Hide ${name} from the sidebar and Home` : `Show ${name} on the sidebar and Home`);
    eye.addEventListener("click", () => {
      refocus = { key: item.key, part: "eye" };
      announceIn(status, `${name} ${item.pinned ? "hidden" : "shown"}`);
      act(() => sidebar.setShown(item.key, !item.pinned));
    });
    row.appendChild(eye);

    if (draggable) attachDrag(row, item.key);
    return row;
  }

  function moveBy(key: string, step: -1 | 1): void {
    let moved = false;
    busy = true;
    try {
      moved = sidebar.move(key, step);
    } finally {
      busy = false;
    }
    if (!moved) return;
    const { at, of } = placeOf(sidebar.state().items, key, grouped());
    refocus = { key, part: "handle" };
    announceIn(status, `${label(key)} moved to ${at} of ${of}`);
    render();
  }

  function attachDrag(row: HTMLElement, key: string): void {
    row.draggable = true;
    row.addEventListener("dragstart", (e: DragEvent) => {
      dragKey = key;
      row.classList.add("dragging");
      e.dataTransfer?.setData("text/plain", key);
      if (e.dataTransfer) e.dataTransfer.effectAllowed = "move";
    });
    // dragend fires wherever the drag ends, so the order is read back here.
    row.addEventListener("dragend", () => {
      row.classList.remove("dragging");
      dragKey = null;
      act(() => sidebar.setShownOrder(Array.from(listEl.querySelectorAll<HTMLElement>("[data-key]")).map((el) => el.dataset.key!)));
    });
    row.addEventListener("dragover", (e: DragEvent) => {
      e.preventDefault();
      if (!dragKey || dragKey === key) return;
      // With categories on, a tool stays in its own group.
      if (grouped() && groupOf(dragKey) !== groupOf(key)) return;
      const dragged = listEl.querySelector<HTMLElement>(`[data-key="${CSS.escape(dragKey)}"]`);
      if (!dragged) return;
      const rect = row.getBoundingClientRect();
      const before = e.clientY - rect.top < rect.height / 2;
      row.parentElement?.insertBefore(dragged, before ? row : row.nextSibling);
    });
    row.addEventListener("drop", (e) => e.preventDefault());
  }

  function groupLabel(text: string): HTMLElement {
    return h("div", { class: "sidebar-edit-group-label", attrs: { role: "presentation" } }, h("span", { text }), h("span", { class: "sidebar-edit-group-rule", attrs: { "aria-hidden": "true" } }));
  }

  function render(): void {
    const { items, sort } = sidebar.state();
    const shown = items.filter((it) => it.pinned);
    const hidden = items.filter((it) => !it.pinned);
    const rowsShown: HTMLElement[] = [];
    if (grouped()) {
      for (const g of groups) {
        const inGroup = shown.filter((it) => groupOf(it.key) === g.id);
        if (inGroup.length === 0) continue;
        rowsShown.push(groupLabel(g.label), ...inGroup.map((it) => buildRow(it, true)));
      }
    } else {
      rowsShown.push(...shown.map((it) => buildRow(it, true)));
    }
    listEl.replaceChildren(...rowsShown);
    hiddenListEl.replaceChildren(...hidden.map((it) => buildRow(it, false)));
    hiddenSectionEl.style.display = hidden.length > 0 ? "" : "none";
    sortSelect.value = sort;
    if (groupsToggle && groupsLabel) {
      groupsToggle.checked = grouped();
      groupsLabel.textContent = grouped() ? "Enabled" : "Disabled";
    }

    if (refocus) {
      const { key, part } = refocus;
      refocus = null;
      const row = [...listEl.querySelectorAll<HTMLElement>("[data-key]"), ...hiddenListEl.querySelectorAll<HTMLElement>("[data-key]")].find((r) => r.dataset.key === key);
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
    const mode = sortSelect.value as SidebarSortMode;
    if (mode === "custom" || !SIDEBAR_SORT_MODES.includes(mode)) {
      render();
      return;
    }
    act(() => sidebar.sort(mode));
  });

  groupsToggle?.addEventListener("change", () => {
    act(() => sidebar.setGrouped(groupsToggle!.checked));
  });

  unhideAllBtn.addEventListener("click", () => {
    let count = 0;
    act(() => (count = sidebar.showAll()));
    if (count === 0) return;
    // The button has gone with the Hidden group, so focus goes to the list.
    listEl.querySelector<HTMLElement>(".sidebar-edit-visibility-btn")?.focus();
  });

  return {
    modal,
    open: () => modal.open(),
    close: () => modal.close(),
    refresh: () => {
      if (!busy && backdrop.style.display !== "none") render();
    },
  };
}
