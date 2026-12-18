/* =============================================================================
   THE GLOBAL ROWS: what every background right-click ends with
   -----------------------------------------------------------------------------
   Every right-click on a background ends with the same rows (About, App
   Settings, Toggle View, Exit, and whichever quick actions the user switched
   on). Which rows show and in what order is the user's setting, edited on the
   screen global-menu-edit.ts builds. Moved from Swiss RB Knife's
   core/global-menu.ts in RBLibrary 0.6.0 (docs/menus.md).

   The APP supplies the rows. RBLibrary holds the rules for them:

     defs     every row there is, in Classic order: an id, a label, whether a
              fresh install shows it, and optionally the tool it belongs to.
              Plain data, so an app can build its settings' defaults from it
              without importing anything that touches the page.
     actions  what each row does, by id.

   ONE ROW CAN BE PINNED LAST (Exit, in Swiss RB Knife) with `last: true`. It
   can be hidden, but no sort and no drag moves it, because the one row that
   ends the app belongs where a hand reaching for it expects it, under
   everything else.

   The functions in the first half are pure and touch no page, so an app's
   settings code and plain Node tests can use them.
============================================================================= */

import type { MenuItem } from "./menu.ts";

export type GlobalMenuSort = "classic" | "az" | "za" | "custom";

export const GLOBAL_MENU_SORTS: GlobalMenuSort[] = ["classic", "az", "za", "custom"];

/** One row as stored: which, and whether it shows. Array order is the order
 *  under the Custom sort. */
export interface GlobalMenuItemState {
  id: string;
  shown: boolean;
}

/** One row there could be. */
export interface GlobalMenuDef {
  id: string;
  label: string;
  /** The tool this row belongs to, as the app names its tools. A row whose
   *  tool is turned off never shows, whatever its own switch says. */
  tool?: string;
  /** Whether a fresh install, or one that has never seen this row, shows it. */
  defaultShown: boolean;
  /** For a row that only shows some of the time, what the editor says about
   *  when. The condition itself is the app's (GlobalMenuConfig.when). */
  whenNote?: string;
  /** Always the last row when it shows (Exit). At most one row has this. */
  last?: boolean;
  /** Drawn in the danger color (Exit). */
  danger?: boolean;
}

export function freshGlobalMenu(defs: readonly GlobalMenuDef[]): GlobalMenuItemState[] {
  return defs.map((d) => ({ id: d.id, shown: d.defaultShown }));
}

function lastId(defs: readonly GlobalMenuDef[]): string | undefined {
  return defs.find((d) => d.last)?.id;
}

function pinLast(defs: readonly GlobalMenuDef[], items: GlobalMenuItemState[]): GlobalMenuItemState[] {
  const last = lastId(defs);
  if (last === undefined) return items;
  return [...items.filter((it) => it.id !== last), ...items.filter((it) => it.id === last)];
}

/** A stored list made whole: unknown ids dropped, duplicates dropped, a row
 *  this install has never seen slotted in after its Classic-order neighbor
 *  (not appended, the same rule the sidebar follows), and the pinned row
 *  moved last. Anything that isn't a list gives the fresh one. */
export function normalizeGlobalMenu(defs: readonly GlobalMenuDef[], raw: unknown): GlobalMenuItemState[] {
  if (!Array.isArray(raw)) return freshGlobalMenu(defs);
  const known = new Set(defs.map((d) => d.id));
  const seen = new Set<string>();
  const items: GlobalMenuItemState[] = [];
  for (const entry of raw) {
    if (!entry || typeof entry !== "object") continue;
    const { id, shown } = entry as Partial<GlobalMenuItemState>;
    if (typeof id !== "string" || !known.has(id) || seen.has(id)) continue;
    seen.add(id);
    items.push({ id, shown: shown !== false });
  }
  defs.forEach((def, i) => {
    if (seen.has(def.id)) return;
    const before = defs.slice(0, i).reverse().find((d) => seen.has(d.id));
    const at = before ? items.findIndex((it) => it.id === before.id) + 1 : 0;
    items.splice(at, 0, { id: def.id, shown: def.defaultShown });
    seen.add(def.id);
  });
  return pinLast(defs, items);
}

/** What A-Z reads: the label without the trailing ellipsis a row that opens
 *  something carries, so "About…" sorts as "About". */
function sortKey(defs: readonly GlobalMenuDef[], id: string): string {
  return (defs.find((d) => d.id === id)?.label ?? id).replace(/…$/, "").toLowerCase();
}

/** The rows in the order the sort asks for, the pinned row last whatever it is. */
export function orderGlobalMenu(
  defs: readonly GlobalMenuDef[],
  items: GlobalMenuItemState[],
  sort: GlobalMenuSort,
): GlobalMenuItemState[] {
  const ordered = [...items];
  if (sort === "classic") {
    const rank = (id: string): number => defs.findIndex((d) => d.id === id);
    ordered.sort((a, b) => rank(a.id) - rank(b.id));
  } else if (sort === "az" || sort === "za") {
    ordered.sort((a, b) => sortKey(defs, a.id).localeCompare(sortKey(defs, b.id)));
    if (sort === "za") ordered.reverse();
  }
  return pinLast(defs, ordered);
}

/* =============================================================================
   THE ROWS IN USE
============================================================================= */

/** The user's choices, as the app stores them. */
export interface GlobalMenuState {
  items: GlobalMenuItemState[];
  sort: GlobalMenuSort;
  /** Whether the kept row (GlobalMenuConfig.keep) stays in the menu while it
   *  matters, even when hidden. Ignored when there is no kept row. */
  keep: boolean;
}

/** A row that can stay in the menu when hidden, while something about the
 *  app makes it the only way back. Swiss RB Knife keeps Toggle View while
 *  Spacious or Fullscreen view has hidden the sidebar and title bar: without
 *  it, nothing on screen leads back out. */
export interface GlobalMenuKeep {
  /** The row's id. */
  id: string;
  /** Whether the row is needed right now (the sidebar is hidden). */
  active: () => boolean;
  /** The editor's switch for it, with its colon: "Keep Toggle View While the
   *  Sidebar Is Hidden:". */
  label: string;
  /** What the switch's (i) says. */
  info: string;
  /** Said beside the row in the editor when it is hidden but kept. */
  note: string;
}

export interface GlobalMenuConfig {
  defs: readonly GlobalMenuDef[];
  /** What each row does, by id. A row with no entry does nothing. */
  actions: Record<string, () => void>;
  /** Reads the user's choices. Called on every use, so it is always current. */
  load: () => GlobalMenuState;
  /** Stores them. */
  save: (state: GlobalMenuState) => void;
  /** Rows that only make sense some of the time, by id. End Activity with
   *  nothing running would be a row whose only outcome is an error. */
  when?: Record<string, () => boolean>;
  /** Whether a tool is turned on. Left out, every tool is. */
  toolOn?: (tool: string) => boolean;
  /** A tool's name as the user sees it, for the editor. Left out, its key. */
  toolLabel?: (tool: string) => string;
  keep?: GlobalMenuKeep;
}

export interface GlobalMenu {
  readonly config: GlobalMenuConfig;
  /** The rows to end a menu with, as they stand right now. */
  items(): MenuItem[];
  /** Whether a row can show at all: a tool's row needs its tool turned on. */
  available(id: string): boolean;
  /** The rows in the order the menu draws them, shown and hidden. */
  ordered(): GlobalMenuItemState[];
  /** "4 of 6 shown", counting only the rows that can show at all. */
  shownText(): string;
}

/** The global rows for an app. Pure until items() is used, and that only
 *  calls the app's own functions. */
export function createGlobalMenu(config: GlobalMenuConfig): GlobalMenu {
  const { defs } = config;
  const def = (id: string): GlobalMenuDef | undefined => defs.find((d) => d.id === id);

  const available = (id: string): boolean => {
    const tool = def(id)?.tool;
    return tool === undefined || (config.toolOn?.(tool) ?? true);
  };

  const ordered = (): GlobalMenuItemState[] => {
    const state = config.load();
    return orderGlobalMenu(defs, state.items, state.sort);
  };

  const kept = (id: string): boolean =>
    config.keep !== undefined && id === config.keep.id && config.load().keep && config.keep.active();

  return {
    config,
    available,
    ordered,
    items(): MenuItem[] {
      return ordered()
        .filter((it) => def(it.id) !== undefined)
        .filter((it) => (it.shown || kept(it.id)) && available(it.id) && (config.when?.[it.id]?.() ?? true))
        .map((it) => {
          const d = def(it.id)!;
          return {
            label: d.label,
            danger: d.danger === true,
            onClick: () => config.actions[it.id]?.(),
          };
        });
    },
    shownText(): string {
      const rows = config.load().items.filter((it) => available(it.id));
      return `${rows.filter((it) => it.shown).length} of ${rows.length} shown`;
    },
  };
}
