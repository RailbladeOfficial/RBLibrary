/* =============================================================================
   THE LAST RIGHT-CLICK HANDLER
   -----------------------------------------------------------------------------
   The webview's own right-click menu (Back, Reload, Save as, Inspect, View
   source) is all browser concepts that mean nothing in a desktop app, and
   several of them can visibly break it, so it never appears. This handler is
   what replaces it. Moved from Swiss RB Knife's shell.ts in RBLibrary 0.6.0.

   Deliberately a BUBBLING listener on window, which makes it the LAST thing
   the event reaches. Any element that wants its own menu uses attachMenu
   (menu.ts); that one runs first on the way up and stops the event, so this
   never sees the clicks it claimed. What is left here is exactly "a
   right-click nothing else wanted". Two menus come out of that:

     a text field   Cut / Copy / Paste / Select All / Undo / Redo (edit-menu.ts)
     anywhere else  the app's background menu, if it gives one: whatever
                    `background` returns. An app built on the global rows
                    ends it with globalMenu.items() (global-menu.ts).

   The Menu key and Shift+F10 fire the same event, so both menus open from the
   keyboard too, under whatever has focus.
============================================================================= */

import { openEditMenu } from "./edit-menu.ts";
import { contextAnchor, openMenu, watchInputForMenus, type MenuItems } from "./menu.ts";
import { isTextEntry } from "./text-entry.ts";

export interface RightClickOptions {
  /** The rows for a right-click on anything without its own menu, or null for
   *  no menu there (a lock screen, a modal that wants none). Runs per click. */
  background?: (e: MouseEvent) => MenuItems | null;
}

let installed = false;

/** Takes over the right-click everywhere. Call once, at startup. */
export function installRightClick(opts: RightClickOptions = {}): void {
  if (installed) return;
  installed = true;
  watchInputForMenus();
  window.addEventListener("contextmenu", (e: MouseEvent) => {
    e.preventDefault();

    if (isTextEntry(e.target)) {
      openEditMenu(e.target as HTMLElement, contextAnchor(e));
      return;
    }

    const items = opts.background?.(e);
    if (!items) return;
    openMenu(contextAnchor(e), items);
  });
}
