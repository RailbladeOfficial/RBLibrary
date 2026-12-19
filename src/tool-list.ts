/* =============================================================================
   THE TOOL LIST: what an app's sidebar and Home are drawn from
   -----------------------------------------------------------------------------
   Each app hands RBLibrary one list of its tools (ToolDef), in its "Classic"
   order, and the groups they fall under. Everything here is plain logic on
   that list and on what the user has made of it (SidebarItemState: shown or
   hidden, and how often and how lately each tool was opened). No page is
   touched, so all of it is tested on its own; src/sidebar.ts draws it.

   Moved from Swiss RB Knife's shell.ts and sidebar-edit.ts in RBLibrary
   0.12.0, unchanged in behavior. The stored shape and its key names are
   SRBK's ("sidebarItems", with "pinned" meaning shown), so no settings file
   needs migrating.

   A tool's key is "<group>/<tool>". The group half is the tool's group id,
   which is how SRBK has always named its tools, and the key is what every
   stored setting uses, so it never changes for a tool that stays where it is.
============================================================================= */

/** One tool, as the app describes it. */
export interface ToolDef {
  /** "<group>/<tool>". Stored in settings, so never renamed lightly. */
  key: string;
  /** The tool's name, on the sidebar, Home and in the editor. */
  label: string;
  /** The icon, as SVG markup. Drawn at 18px on the sidebar. */
  icon: string;
  /** The line under the name on its Home card. No card text without it. */
  description?: string;
  /** The sidebar row's tooltip, where it should say more than the name
   *  (RNGesus: "RNGesus (random number generator)"). Defaults to the label. */
  title?: string;
}

/** A heading the tools can be grouped under. Its id is the first half of a
 *  tool's key. Listed in the order the headings appear. */
export interface ToolGroup {
  id: string;
  label: string;
}

/** What the user has made of one tool. Array order is the display order of
 *  the shown ones; hidden ones keep an order nobody sees. */
export interface SidebarItemState {
  key: string;
  /** Shown on the sidebar and Home. (SRBK's name for it, kept.) */
  pinned: boolean;
  /** When it was last opened, epoch ms. Feeds Most Recent. */
  lastUsedAt?: number;
  /** How many times it has been opened. Feeds Most Used. */
  useCount?: number;
}

export type SidebarSortMode = "classic" | "az" | "za" | "recent" | "used" | "custom";

export const SIDEBAR_SORT_MODES: SidebarSortMode[] = ["classic", "az", "za", "recent", "used", "custom"];

/** The sort modes as menu rows, in the order the editor lists them. Custom is
 *  missing on purpose: it is reached by dragging, never picked. */
export const SIDEBAR_SORT_MENU: { mode: SidebarSortMode; label: string }[] = [
  { mode: "classic", label: "Classic Order" },
  { mode: "az", label: "Sort A-Z" },
  { mode: "za", label: "Sort Z-A" },
  { mode: "recent", label: "Sort by Most Recent" },
  { mode: "used", label: "Sort by Most Used" },
];

/** What the editor's Sort select calls each mode. */
export const SIDEBAR_SORT_LABELS: Record<SidebarSortMode, string> = {
  classic: "Classic",
  az: "A-Z",
  za: "Z-A",
  recent: "Most Recent",
  used: "Most Used",
  custom: "Custom (dragged)",
};

/** The toast after a sort is picked. */
export const SIDEBAR_SORT_TOASTS: Record<SidebarSortMode, string> = {
  classic: "Classic order",
  az: "Sorted A-Z",
  za: "Sorted Z-A",
  recent: "Sorted by most recent",
  used: "Sorted by most used",
  custom: "Sidebar sorted",
};

/** How many colors the Blades theme cycles through. Matches the five blade
 *  blocks in its sidebar layer. */
export const BLADE_COUNT = 5;

/** A tool's group id: the first half of its key. */
export function groupOf(key: string): string {
  return key.split("/")[0];
}

/** A fresh list: every tool shown, in Classic order. A new array each time,
 *  so a later change can never alter what "default" means. */
export function freshSidebarItems(tools: ToolDef[]): SidebarItemState[] {
  return tools.map((t) => ({ key: t.key, pinned: true }));
}

/** Orders one run (shown or hidden) by a mode. Every usage sort falls back to
 *  A-Z, so tools never opened land in a steady order. */
export function sortSidebarGroup(tools: ToolDef[], items: SidebarItemState[], mode: SidebarSortMode): SidebarItemState[] {
  const label = (key: string): string => tools.find((t) => t.key === key)?.label ?? key;
  const byName = (a: SidebarItemState, b: SidebarItemState): number => label(a.key).localeCompare(label(b.key));
  const copy = [...items];
  switch (mode) {
    case "classic": {
      const rank = new Map(tools.map((t, i) => [t.key, i]));
      return copy.sort((a, b) => (rank.get(a.key) ?? 999) - (rank.get(b.key) ?? 999));
    }
    case "az":
      return copy.sort(byName);
    case "za":
      return copy.sort((a, b) => byName(b, a));
    case "recent":
      return copy.sort((a, b) => (b.lastUsedAt ?? 0) - (a.lastUsedAt ?? 0) || byName(a, b));
    case "used":
      return copy.sort((a, b) => (b.useCount ?? 0) - (a.useCount ?? 0) || byName(a, b));
    default:
      return copy;
  }
}

/** The whole list in a mode's order: shown ones first, then hidden, each run
 *  sorted on its own. Custom leaves the list as it is. */
export function sortSidebarItems(tools: ToolDef[], items: SidebarItemState[], mode: SidebarSortMode): SidebarItemState[] {
  if (mode === "custom") return items;
  return [
    ...sortSidebarGroup(tools, items.filter((it) => it.pinned), mode),
    ...sortSidebarGroup(tools, items.filter((it) => !it.pinned), mode),
  ];
}

/**
 * Brings a stored list up to date with the tools the app has now.
 *
 * - Anything malformed, unknown or repeated is dropped.
 * - `rename` maps an old key to its new one first, so a tool that moved to
 *   another group keeps everything the user set on it.
 * - A tool added since the list was saved lands after the nearest tool that
 *   comes before it in Classic order and is already shown, not at the end:
 *   someone who arranged their sidebar by hand gets the new tool beside its
 *   neighbors, and Blades' colors above it don't shift.
 */
export function normalizeSidebarItems(
  tools: ToolDef[],
  raw: unknown,
  rename: (key: string) => string = (key) => key,
): SidebarItemState[] {
  const candidates: SidebarItemState[] = Array.isArray(raw)
    ? raw
        .filter(
          (it): it is SidebarItemState =>
            it !== null &&
            typeof it === "object" &&
            typeof (it as SidebarItemState).key === "string" &&
            typeof (it as SidebarItemState).pinned === "boolean",
        )
        .map((it) => ({ ...it, key: rename(it.key) }))
        .filter((it) => tools.some((t) => t.key === it.key))
    : [];

  const deduped: SidebarItemState[] = [];
  const seen = new Set<string>();
  for (const it of candidates) {
    if (seen.has(it.key)) continue;
    seen.add(it.key);
    deduped.push(it);
  }

  const shown = deduped.filter((it) => it.pinned);
  const hidden = deduped.filter((it) => !it.pinned);
  for (const [rank, tool] of tools.entries()) {
    if (seen.has(tool.key)) continue;
    seen.add(tool.key);
    let at = 0;
    for (let i = rank - 1; i >= 0; i--) {
      const found = shown.findIndex((it) => it.key === tools[i].key);
      if (found !== -1) {
        at = found + 1;
        break;
      }
    }
    shown.splice(at, 0, { key: tool.key, pinned: true });
  }
  return [...shown, ...hidden];
}

/** Reads a stored sort mode, or Classic. */
export function normalizeSidebarSort(raw: unknown): SidebarSortMode {
  return SIDEBAR_SORT_MODES.includes(raw as SidebarSortMode) ? (raw as SidebarSortMode) : "classic";
}

/**
 * The shown tools, grouped the way they are drawn. With grouping off, one
 * group with no heading. With it on, one per group that has a shown tool, in
 * the groups' order; within each, the list's own order (a sort, or a hand
 * arrangement) still decides, so switching grouping off gives back the exact
 * list there was.
 */
export function shownGroups(
  groups: ToolGroup[],
  items: SidebarItemState[],
  grouped: boolean,
): { label: string | null; id: string | null; keys: string[] }[] {
  const shownKeys = items.filter((it) => it.pinned).map((it) => it.key);
  if (!grouped) return [{ label: null, id: null, keys: shownKeys }];
  return groups
    .map((g) => ({ label: g.label as string | null, id: g.id as string | null, keys: shownKeys.filter((key) => groupOf(key) === g.id) }))
    .filter((g) => g.keys.length > 0);
}

/** The order the Blades colors are handed out in: the sidebar as it is drawn,
 *  then the hidden tools, then any tool the list doesn't know yet. */
export function bladeOrderedKeys(tools: ToolDef[], groups: ToolGroup[], items: SidebarItemState[], grouped: boolean): string[] {
  const ordered = [
    ...shownGroups(groups, items, grouped).flatMap((g) => g.keys),
    ...items.filter((it) => !it.pinned).map((it) => it.key),
  ];
  for (const t of tools) if (!ordered.includes(t.key)) ordered.push(t.key);
  return ordered;
}

/** One tool's Blades color, 1 to BLADE_COUNT. */
export function bladeFor(key: string, ordered: string[]): number {
  const at = ordered.indexOf(key);
  return (at === -1 ? 0 : at % BLADE_COUNT) + 1;
}

/** Shows or hides one tool. A tool shown again goes to the end of the shown
 *  run; a hidden one to the end of the hidden run. Returns a new list, or the
 *  same one when nothing changed. */
export function withShown(items: SidebarItemState[], key: string, shown: boolean): SidebarItemState[] {
  const item = items.find((it) => it.key === key);
  if (!item || item.pinned === shown) return items;
  const moved = { ...item, pinned: shown };
  const rest = items.filter((it) => it.key !== key);
  const shownRun = rest.filter((it) => it.pinned);
  const hiddenRun = rest.filter((it) => !it.pinned);
  return shown ? [...shownRun, moved, ...hiddenRun] : [...shownRun, ...hiddenRun, moved];
}

/** Every hidden tool shown again, after the shown ones, keeping their order. */
export function withAllShown(items: SidebarItemState[]): SidebarItemState[] {
  return [...items.filter((it) => it.pinned), ...items.filter((it) => !it.pinned).map((it) => ({ ...it, pinned: true }))];
}

/** Notes that a tool was opened. Returns a new list. */
export function withUsage(items: SidebarItemState[], key: string, now: number = Date.now()): SidebarItemState[] {
  return items.map((it) => (it.key === key ? { ...it, lastUsedAt: now, useCount: (it.useCount ?? 0) + 1 } : it));
}

/** Moves one shown tool by `step` places among the shown ones. With grouping
 *  on, a tool never leaves its group: a move past the group's edge does
 *  nothing. Returns a new list, or the same one when nothing moved. */
export function withMove(items: SidebarItemState[], key: string, step: number, grouped: boolean): SidebarItemState[] {
  const shown = items.filter((it) => it.pinned);
  const hidden = items.filter((it) => !it.pinned);
  const from = shown.findIndex((it) => it.key === key);
  if (from === -1) return items;
  // With grouping on, the place to swap with is the next shown tool of the
  // same group, which may not be the next one in the flat list.
  let to = from;
  let left = Math.abs(step);
  const dir = Math.sign(step);
  while (left > 0) {
    let next = to + dir;
    while (grouped && next >= 0 && next < shown.length && groupOf(shown[next].key) !== groupOf(key)) next += dir;
    if (next < 0 || next >= shown.length) break;
    to = next;
    left--;
  }
  if (to === from) return items;
  const [moved] = shown.splice(from, 1);
  shown.splice(to, 0, moved);
  return [...shown, ...hidden];
}

/** Where a shown tool sits, 1-based, among the tools it can move between
 *  (its group, with grouping on), and how many there are. For saying a move
 *  out loud. */
export function placeOf(items: SidebarItemState[], key: string, grouped: boolean): { at: number; of: number } {
  const run = items.filter((it) => it.pinned && (!grouped || groupOf(it.key) === groupOf(key)));
  return { at: run.findIndex((it) => it.key === key) + 1, of: run.length };
}
