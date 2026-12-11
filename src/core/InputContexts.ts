/**
 * Input action map and context stack. Pure: no DOM, no Three.js.
 *
 * Actions are named intents (moveForward, sprint, pause...). Bindings map
 * actions to key codes (data only, so rebinding is a data change). A stack of
 * contexts (gameplay, driving, instrument, menu, cinematic) decides which actions are live:
 * only the top context's actions fire. Pushes return a token; pops must hand
 * the token back, so unbalanced pops are caught immediately.
 */

export type Action =
  | 'moveForward'
  | 'moveBack'
  | 'moveLeft'
  | 'moveRight'
  | 'sprint'
  | 'ascend'
  | 'descend'
  | 'look'
  | 'pause'
  | 'toggleDebugPanel'
  | 'toggleStats'
  | 'toggleFreeFly'
  | 'toggleMinimap'
  | 'debugSpotFire'
  | 'debugSuppress'
  | 'debugPlaceEngine'
  | 'interact'
  | 'spray'
  | 'nozzlePattern'
  | 'continue'
  | 'choice1'
  | 'choice2'
  | 'choice3'
  | 'choice4';

export type InputContext = 'gameplay' | 'driving' | 'instrument' | 'menu' | 'cinematic';

export type Bindings = Record<Action, string[]>;

export const defaultBindings: Bindings = {
  moveForward: ['KeyW', 'ArrowUp'],
  moveBack: ['KeyS', 'ArrowDown'],
  moveLeft: ['KeyA', 'ArrowLeft'],
  moveRight: ['KeyD', 'ArrowRight'],
  sprint: ['ShiftLeft', 'ShiftRight'],
  ascend: ['Space', 'KeyE'],
  descend: ['KeyQ', 'KeyC'],
  look: [],
  pause: ['Escape'],
  // Debug keys: only act when the page is opened with ?debug=1.
  toggleDebugPanel: ['KeyH'],
  toggleStats: ['F3'],
  toggleFreeFly: ['Backquote'],
  toggleMinimap: ['KeyM'],
  /** Wildfire testing: light a spot fire ahead (I), hold to put fire out ahead (F). */
  debugSpotFire: ['KeyI'],
  debugSuppress: ['KeyF'],
  /** Vehicles testing: put the fire engine where you look (G). */
  debugPlaceEngine: ['KeyG'],
  interact: ['KeyE'],
  /** The hose: hold to open the nozzle; switch straight stream and fog. Mouse buttons are Mouse0 (left), Mouse2 (right). */
  spray: ['Mouse0'],
  nozzlePattern: ['Mouse2', 'KeyR'],
  /** The radio: Space goes on past a line; at answers, a number key picks one and Space sends it. */
  continue: ['Space'],
  choice1: ['Digit1', 'Numpad1'],
  choice2: ['Digit2', 'Numpad2'],
  choice3: ['Digit3', 'Numpad3'],
  choice4: ['Digit4', 'Numpad4'],
};

/** The radio's keys: live on foot and at the wheel. */
const RADIO: Action[] = ['continue', 'choice1', 'choice2', 'choice3', 'choice4'];

/** Which actions each context lets through. Debug toggles stay live everywhere. */
export const contextActions: Record<InputContext, Action[]> = {
  gameplay: ['moveForward', 'moveBack', 'moveLeft', 'moveRight', 'sprint', 'ascend', 'descend', 'look', 'pause', 'toggleDebugPanel', 'toggleStats', 'toggleFreeFly', 'toggleMinimap', 'debugSpotFire', 'debugSuppress', 'debugPlaceEngine', 'interact', 'spray', 'nozzlePattern', ...RADIO],
  driving: ['moveForward', 'moveBack', 'moveLeft', 'moveRight', 'look', 'pause', 'interact', 'toggleDebugPanel', 'toggleStats', 'toggleMinimap', ...RADIO],
  /** At an instrument (the fire finder): the mouse turns it (left and right too), E takes a reading, S steps back. */
  instrument: ['moveLeft', 'moveRight', 'moveBack', 'look', 'pause', 'interact', 'toggleDebugPanel', 'toggleStats', 'toggleMinimap', ...RADIO],
  menu: ['pause', 'toggleDebugPanel', 'toggleStats', 'toggleMinimap'],
  cinematic: ['pause', 'toggleStats', 'toggleMinimap'],
};

export interface ContextToken {
  readonly id: number;
  readonly context: InputContext;
}

export class ContextStack {
  private stack: ContextToken[] = [];
  private nextId = 1;
  /** Counts every push and pop: a press made under an earlier context is stale once this moves on. */
  private gen = 0;

  constructor(base: InputContext = 'gameplay') {
    this.stack.push({ id: 0, context: base });
  }

  get top(): InputContext {
    return this.stack[this.stack.length - 1].context;
  }

  /** Bumped on every push and pop. */
  get generation(): number {
    return this.gen;
  }

  get depth(): number {
    return this.stack.length;
  }

  push(context: InputContext): ContextToken {
    const token = { id: this.nextId++, context };
    this.stack.push(token);
    this.gen++;
    return token;
  }

  /** Pop the given token. It must be the top of the stack. */
  pop(token: ContextToken): void {
    const top = this.stack[this.stack.length - 1];
    if (this.stack.length <= 1 || top.id !== token.id) {
      throw new Error(`Unbalanced input context pop: expected ${top.context}#${top.id}, got ${token.context}#${token.id}`);
    }
    this.stack.pop();
    this.gen++;
  }

  allows(action: Action): boolean {
    return contextActions[this.top].includes(action);
  }
}

/** Reverse lookup: key code -> actions it triggers. */
export function actionsForCode(bindings: Bindings, code: string): Action[] {
  const out: Action[] = [];
  for (const a of Object.keys(bindings) as Action[]) if (bindings[a].includes(code)) out.push(a);
  return out;
}
