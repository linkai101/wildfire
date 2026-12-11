/**
 * Typed event bus. Gameplay publishes; narrative (and later tools) subscribe.
 * Pure: no Three.js.
 */
import type { FireEvents } from '../fire/FireDirector';
import type { VehicleEvents } from '../vehicles/VehicleState';

export type EventMap = Record<string, unknown>;
export type Handler<T> = (payload: T) => void;

export class EventBus<E extends EventMap> {
  private handlers = new Map<keyof E, Set<Handler<never>>>();

  on<K extends keyof E>(type: K, fn: Handler<E[K]>): () => void {
    let set = this.handlers.get(type);
    if (!set) this.handlers.set(type, (set = new Set()));
    set.add(fn as Handler<never>);
    return () => this.off(type, fn);
  }

  once<K extends keyof E>(type: K, fn: Handler<E[K]>): () => void {
    const off = this.on(type, (p) => {
      off();
      fn(p);
    });
    return off;
  }

  off<K extends keyof E>(type: K, fn: Handler<E[K]>): void {
    this.handlers.get(type)?.delete(fn as Handler<never>);
  }

  emit<K extends keyof E>(type: K, payload: E[K]): void {
    const set = this.handlers.get(type);
    if (!set) return;
    // Copy so handlers may unsubscribe while we iterate.
    for (const fn of [...set]) (fn as Handler<E[K]>)(payload);
  }

  clear(): void {
    this.handlers.clear();
  }
}

/** Game events. Extended per milestone. */
export interface GameEvents extends EventMap, FireEvents, VehicleEvents {
  'art:presetChanged': { name: string };
  'world:rebuilt': Record<string, never>;
  footstep: { surface: import('../physics/shapes').Surface; speed: number; sprint: boolean };
  'player:landed': { speed: number };
  /** The player used an interactable trigger (tags `interact`), and arrived at `to` if it had one. */
  interact: { trigger: string; to: string | null };
  /** A fire finder reading: the bearing the sights were on (whole degrees from north), from the finder at (x, z). */
  'finder:reading': { bearing: number; x: number; z: number };
}
