/* =============================================================================
   TEXT ENTRY: "is the user typing here?"
   -----------------------------------------------------------------------------
   One answer to one question, asked by everything that treats a key or a
   click differently while someone is typing: the Modal's Escape (leave the
   field first, close the window on the next press), and in Swiss RB Knife the
   right-click menus and the Whiteboard's shortcuts. One copy, so they never
   disagree about what counts as a field.

   Moved from Swiss RB Knife's src/menu/menu.ts in RBLibrary 0.4.0.
   ========================================================================== */

/** True for anything that takes typed text: a textarea, a contenteditable
 *  element, and an input of a typing kind (text, search, url, tel, email,
 *  password, number, or no type at all). A checkbox, button or range is not:
 *  nothing is typed into those, so a key pressed on one is a shortcut.
 *  A readonly field still counts: Copy and Select All are the point there. */
export function isTextEntry(target: EventTarget | null): boolean {
  if (target instanceof HTMLTextAreaElement) return true;
  if (target instanceof HTMLElement && target.isContentEditable) return true;
  if (target instanceof HTMLInputElement) {
    return /^(text|search|url|tel|email|password|number|)$/.test(target.type);
  }
  return false;
}
