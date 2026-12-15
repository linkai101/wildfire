/**
 * Campaign progress: which scene is current, which are done, and flags the
 * scenes set (answers given and the like). Saved in localStorage. Pure: the
 * storage is passed in.
 *
 * Scenes are built out of order, so each one runs on its own: progress only
 * decides where play starts and what the menu shows as done.
 */

export type FlagValue = string | number | boolean;

export interface CampaignSave {
  /** The scene to start in (the last one begun and not finished), or null. */
  current: string | null;
  completed: string[];
  flags: Record<string, FlagValue>;
}

export const SAVE_KEY = 'wildfire.campaign.v1';
/** Asks for free roam (`?scene=free`). */
export const FREE_ROAM = 'free';

type Store = Pick<Storage, 'getItem' | 'setItem'>;

export function emptySave(): CampaignSave {
  return { current: null, completed: [], flags: {} };
}

/** The saved progress (empty when there is none, or it is unreadable). */
export function loadSave(store: Store): CampaignSave {
  try {
    const raw = JSON.parse(store.getItem(SAVE_KEY) ?? 'null') as Partial<CampaignSave> | null;
    if (!raw || typeof raw !== 'object') return emptySave();
    return {
      current: typeof raw.current === 'string' ? raw.current : null,
      completed: Array.isArray(raw.completed) ? raw.completed.filter((c): c is string => typeof c === 'string') : [],
      flags: raw.flags && typeof raw.flags === 'object' ? { ...raw.flags } : {},
    };
  } catch {
    return emptySave();
  }
}

export function writeSave(store: Store, save: CampaignSave): void {
  store.setItem(SAVE_KEY, JSON.stringify(save));
}

/** A scene has begun: it is current. */
export function begin(save: CampaignSave, id: string): CampaignSave {
  return { ...save, current: id };
}

/** A scene is done: marked completed, and the next one in `order` not done yet becomes current (null when all are). */
export function complete(save: CampaignSave, order: string[], id: string): CampaignSave {
  const completed = save.completed.includes(id) ? save.completed : [...save.completed, id];
  const after = order.slice(order.indexOf(id) + 1).find((s) => !completed.includes(s));
  return { ...save, completed, current: after ?? order.find((s) => !completed.includes(s)) ?? null };
}

/**
 * The scene to play on this load, or null for free roam. In order: what was
 * asked for (the URL), the saved current scene, the first scene not done yet.
 * Unknown ids are passed over.
 */
export function pickScene(order: string[], save: CampaignSave, ...requests: (string | null)[]): string | null {
  for (const r of requests) {
    if (r === FREE_ROAM) return null;
    if (r && order.includes(r)) return r;
  }
  if (save.current && order.includes(save.current)) return save.current;
  return order.find((s) => !save.completed.includes(s)) ?? null;
}

/** Which scenes the menu lets the player pick: all of them (`unlockAll`), else those done and the current one. */
export function unlocked(order: string[], save: CampaignSave, unlockAll: boolean): string[] {
  if (unlockAll) return order.slice();
  const current = pickScene(order, save);
  return order.filter((s) => save.completed.includes(s) || s === current);
}

/** What the menu and the title card need to number a scene. */
export interface Chaptered {
  id: string;
  kind: 'mission' | 'scene' | 'extra';
}

/** The scenes of the story, in order (extras left out: they are not progress). */
export function storyOrder(scenes: Chaptered[]): string[] {
  return scenes.filter((s) => s.kind !== 'extra').map((s) => s.id);
}

/** What the menu and the title card say over a scene's title: "Chapter One", "Extra", or null (a prologue). */
export function sceneLabel(kind: Chaptered['kind'], chapter: number | null): string | null {
  return kind === 'extra' ? 'Extra' : chapterLabel(chapter);
}

/** Each scene's chapter number, in campaign order: missions counted 1, 2, 3…; other scenes (a prologue) none. */
export function chapterNumbers(scenes: Chaptered[]): Map<string, number | null> {
  let n = 0;
  return new Map(scenes.map((s) => [s.id, s.kind === 'mission' ? ++n : null]));
}

const WORDS = ['One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten', 'Eleven', 'Twelve'];

/** "Chapter One" (in words up to twelve, then figures), or null for no number. */
export function chapterLabel(n: number | null): string | null {
  return n === null ? null : `Chapter ${WORDS[n - 1] ?? n}`;
}
