/* =============================================================================
   SCROLLBARS
   -----------------------------------------------------------------------------
   Every scrollbar is hidden by default (controls/controls.css), with scrolling
   still working. An app shows them per AREA: the whole app, modals, menus,
   text boxes, and any areas of its own. This file puts the app's choice on
   the page, as one `scrollbars-<area>` class on body per area that is shown.
   What a scrollbar LOOKS like is not here: that is controls.css, and a
   theme's control layer when the theme draws its own.

   How an area works, for an app adding one (Swiss RB Knife adds "columns"
   for its Kanban board and "whiteboard"):
     body { --sb-columns: none; }
     body.scrollbars-columns { --sb-columns: auto; }
     .kanban-columns { --sb: var(--sb-columns); }
   and passes its full area list to setScrollbars(). --sb is inherited, so the
   innermost area decides for everything inside it.

   Where the choice is stored, and the screen that changes it, stay in the
   app for now.
   ========================================================================== */

/** The areas RBLibrary knows, outermost first. An app with areas of its own
 *  passes `[...SCROLLBAR_AREAS, "its-area"]` to setScrollbars(). */
export const SCROLLBAR_AREAS = ["app", "modals", "menus", "text"] as const;

export type ScrollbarArea = (typeof SCROLLBAR_AREAS)[number];

/** The part of an element setScrollbars() touches. document.body in an app;
 *  anything with a classList in a test. */
type HasClassList = { classList: { toggle(token: string, force?: boolean): boolean } };

/**
 * Shows scrollbars in the areas named in `shown` and hides them in every
 * other area in `areas`. A name in `shown` that isn't in `areas` is ignored,
 * so a stale stored choice can't add a class nothing reads. Safe to call any
 * time, as often as the choice changes.
 */
export function setScrollbars(
  shown: Iterable<string>,
  areas: readonly string[] = SCROLLBAR_AREAS,
  body: HasClassList = document.body,
): void {
  const on = new Set(shown);
  for (const area of areas) body.classList.toggle(`scrollbars-${area}`, on.has(area));
}
