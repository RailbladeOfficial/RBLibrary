# Menus: right-click, drop-down, and the global rows

The small floating command lists every app uses: right-click menus, the drop-down a three-dot button opens, the Cut/Copy/Paste menu in text fields, and the rows every background right-click ends with (About, Settings, Exit, and the user's quick actions), with the screen that edits them. Moved from Swiss RB Knife in RBLibrary 0.6.0.

## Using them in an app

Link the stylesheet right **after** the overlays, as its own sheet:

```css
/* src/menu/menu.css in Swiss RB Knife, linked right after modal.css */
@import "rblibrary/menus.css";
```

Menus open over modals, and their rules were written knowing the modal rules come first.

At startup, take over the right-click everywhere:

```ts
import { installRightClick } from "rblibrary";

installRightClick({
  // A right-click nothing else claimed. Return null for no menu (a lock screen).
  background: () => (locked ? null : [...toolRows(), { separator: true }, ...globalMenu.items()]),
});
```

A text field always gets Cut / Copy / Paste / Select All / Undo / Redo, run through the field's own undo history. If the webview refuses the clipboard, a toast says to use Ctrl+V.

## A menu of your own

```ts
import { attachMenu, attachMenuDelegated, openMenu, type MenuItem } from "rblibrary";

// Right-click on one element. The builder runs per click; null lets the
// right-click carry on to the background menu.
attachMenu(card, () => [
  { label: "Duplicate", onClick: duplicate },
  { label: "Tags", submenu: tags.map((t) => ({ label: t.name, swatch: t.color, keepOpen: true, onClick: () => toggle(t) })) },
  { separator: true },
  { label: "Delete", danger: true, onClick: confirmDelete },
]);

// One listener for every row of a list that's drawn again wholesale.
attachMenuDelegated(list, ".row", (row) => rowItems(row.dataset.id));

// A drop-down under a button.
moreBtn.addEventListener("click", () => openMenu(moreBtn, items, { label: "Card actions" }));
```

A row is a command (`label` plus `onClick` or `submenu`) or a `separator`. `disabled` grays it out but keeps it in the list. `keepOpen` leaves the menu up and builds it again from the builder, for rows picked several at a time; give a submenu row whose label changes on that click a stable `key`. Separators at the ends or in runs are dropped. A submenu replaces the menu's contents in place, with a Back row, rather than opening beside it. Only one menu is open at a time; `closeMenu()` closes it, and is worth calling when the surface it came from closes.

## The global rows

The app lists its rows; RBLibrary holds the rules (one row pinned last, the Classic / A-Z / Z-A / Custom sorts, a stored list made whole when rows are added) and the editor.

```ts
import { createGlobalMenu, createGlobalMenuEditor, freshGlobalMenu, normalizeGlobalMenu } from "rblibrary";

const DEFS = [
  { id: "about", label: "About…", defaultShown: true },
  { id: "add-task", label: "Add Task…", tool: "kanban", defaultShown: false },
  { id: "exit", label: "Exit My App…", defaultShown: true, last: true, danger: true },
];

const globalMenu = createGlobalMenu({
  defs: DEFS,
  actions: { about: openAbout, "add-task": quickAddTask, exit: openExit },
  load: () => ({ items: settings.menuItems, sort: settings.menuSort, keep: settings.keepView }),
  save: (s) => { settings.menuItems = s.items; settings.menuSort = s.sort; settings.keepView = s.keep; save(); },
  when: { "end-activity": () => running() },          // rows that only make sense some of the time
  toolOn: (tool) => isToolOn(tool),                   // a tool's row needs its tool
  toolLabel: (tool) => toolName(tool),                // for the editor
  keep: { id: "view", active: isImmersive, label: "Keep Toggle View While the Sidebar Is Hidden:", info: "…", note: "Still shows while the sidebar is hidden" },
});

// On load: settings.menuItems = normalizeGlobalMenu(DEFS, stored); a fresh install: freshGlobalMenu(DEFS).

const editor = createGlobalMenuEditor(globalMenu, {
  onBack: () => openSettings("preferences"),
  backTitle: "Back to Settings",
  onChange: () => (badge.textContent = globalMenu.shownText()),
});
customizeBtn.addEventListener("click", () => editor.open());
```

`keep` is for a row that must stay reachable while something has hidden every other way to it (Swiss RB Knife's Toggle View, in Fullscreen). Leave it out and the editor has no keep switch. The editor builds its own window on `<body>`; the app writes no markup for it.

The editor's Sort and keep rows use the app's `settings-row`, `settings-label-col` and `settings-select` styles, which are still Swiss RB Knife's. They move with the Settings screen.

## Keyboard and screen readers

- A menu is `role="menu"` with `role="menuitem"` rows, named by its `label` option, and each submenu level by the row that opened it. A submenu row has `aria-haspopup="menu"`. A grayed-out row is `aria-disabled`, not `disabled`, so it is still found and read as unavailable. The chevron, swatch and rules are hidden from screen readers.
- Opened from the keyboard (the Menu key, Shift+F10, Enter on a button) or by a screen reader, a menu takes focus on its first row. Opened by the mouse it doesn't, so a text field keeps its selection; an arrow key moves focus in. A right-click from the keyboard opens under the focused element, not at the corner of the window.
- Up and Down go round the rows, Home and End to the ends, a letter to the next row starting with it, Right into a submenu, Left or Backspace back out. Enter or Space runs a row. Escape or Tab closes the menu.
- Focus goes back where it was when the menu closes, and before a row's action runs, so a window the action opens returns there.
- Escape with a menu open closes only the menu, never the modal under it too.
- In the editor, each row's drag handle is a button: Up and Down move the row, the same as a drag. Each eye is named for its row ("Hide About from right-click menus"). Moves and show/hide are read out through a polite live region, and focus stays on the control used while the list is drawn again.

## Looks

`menus/menus.css` holds the menu (`.menu`, `.menu-item` and its kinds, `.menu-sep`) and the edit list (`.sidebar-edit-*`, `.sidebar-unhide-all-btn`, `.global-menu-edit-*`), named after the Swiss RB Knife screen it started on. A menu shows eight and a half rows and scrolls past that; the half row says there is more. Its scrollbar follows the Menus scrollbar setting. Four themes (Blades, Cartoon, Liminal, Nostalgia) draw the edit list their own way, in `menus/themes/`, served after their overlay layer; `rblibraryThemes({ menus: false })` leaves those layers out.

`.sidebar-edit-modal` stays the app's. In Swiss RB Knife it is meant to widen the editors' window, and loses to `.modal`'s width.

## Checking it

`npm test` runs `tests/menu.test.mjs`, `tests/menu-a11y.test.mjs`, `tests/right-click.test.mjs`, `tests/global-menu.test.mjs`, `tests/global-menu-edit.test.mjs` and `tests/menus-css.test.mjs`.
