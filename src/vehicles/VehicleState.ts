/**
 * A vehicle's gameplay state: who is driving, which hose lines are coupled to
 * which ports, where its water comes from (its tank, a hydrant, or drafting
 * from open water) and how much is in the tank. Everything is gated by what
 * the vehicle currently allows (`setCapabilities`). Pure: no Three.js;
 * events go out through the `emit` callback (the game passes its EventBus).
 *
 * This is the base for later hose, pump and driving play: nothing in the game
 * calls the actions yet.
 */
import type { Capability, PortDef } from './vehicleTypes';

export type Supply = { kind: 'tank' } | { kind: 'hydrant'; port: string; hydrant: string } | { kind: 'draft'; port: string };

export type Refusal =
  /** The vehicle does not allow it now (see setCapabilities). */
  | 'not-allowed'
  | 'no-port'
  /** The port is the wrong kind (a hose line on an intake, drafting on an intake without suction). */
  | 'wrong-port'
  | 'port-busy'
  /** Someone is already driving. */
  | 'occupied'
  | 'no-driver'
  /** No hose line on that port (charging), or no draft to prime. */
  | 'nothing-to-do'
  /** Hose lines or a supply are still coupled: it cannot be driven off. */
  | 'coupled';

export type Result = { ok: true } | { ok: false; reason: Refusal };

export type VehicleEvents = {
  'vehicle:entered': { vehicle: string; who: string };
  'vehicle:exited': { vehicle: string; who: string };
  'vehicle:lineConnected': { vehicle: string; port: string; line: string };
  'vehicle:lineDisconnected': { vehicle: string; port: string; line: string };
  'vehicle:supplyChanged': { vehicle: string; supply: Supply };
  /** A line was charged (water to it) or shut. */
  'vehicle:lineCharged': { vehicle: string; port: string; charged: boolean };
  /** The pump was engaged or disengaged. */
  'vehicle:pump': { vehicle: string; engaged: boolean };
  /** Priming for a draft started, or it took (`primed`). */
  'vehicle:prime': { vehicle: string; primed: boolean };
  /** The vehicle was put somewhere on the map (at a `vehicleSpot` marker, or by hand), or taken away (`at` null). */
  'vehicle:placed': { vehicle: string; at: { x: number; z: number; yaw: number } | null; spot: string | null };
};

export type VehicleEmit = <K extends keyof VehicleEvents>(type: K, payload: VehicleEvents[K]) => void;

export interface VehicleStateOptions {
  id: string;
  ports: PortDef[];
  /** Litres. */
  tankCapacity: number;
  /** Litres per second from a hydrant or drafting. */
  refillRate: number;
  /** Seconds the primer needs before a draft runs. */
  primeTime?: number;
  emit?: VehicleEmit;
}

/** Serialisable state (for saves). */
export interface VehicleSnapshot {
  driver: string | null;
  lines: [string, string][];
  supply: Supply;
  tank: number;
  pump?: boolean;
  charged?: string[];
  prime?: Prime;
}

/** The draft's prime: none yet, the primer running (seconds left), or water up the suction. */
export type Prime = { kind: 'none' } | { kind: 'priming'; left: number } | { kind: 'primed' };

const ok: Result = { ok: true };
const no = (reason: Refusal): Result => ({ ok: false, reason });

export class VehicleState {
  readonly id: string;
  readonly ports: PortDef[];
  readonly tankCapacity: number;
  readonly refillRate: number;
  private caps = new Set<Capability>();
  driver: string | null = null;
  /** Port id -> hose line id (discharges and the reel). */
  readonly lines = new Map<string, string>();
  supply: Supply = { kind: 'tank' };
  /** Litres in the tank. */
  tank: number;
  /** The pump turns (engaged at the panel). */
  pumpEngaged = false;
  /** Ports whose discharge is open to their line. */
  readonly charged = new Set<string>();
  prime: Prime = { kind: 'none' };
  readonly primeTime: number;
  private emit: VehicleEmit;

  constructor(o: VehicleStateOptions) {
    this.id = o.id;
    this.ports = o.ports;
    this.tankCapacity = o.tankCapacity;
    this.refillRate = o.refillRate;
    this.tank = o.tankCapacity;
    this.primeTime = o.primeTime ?? 6;
    this.emit = o.emit ?? (() => {});
  }

  can(c: Capability): boolean {
    return this.caps.has(c);
  }

  get capabilities(): Capability[] {
    return [...this.caps];
  }

  /**
   * Set what the vehicle allows. Whatever it no longer allows is undone: the
   * driver gets out, hose lines and the supply are uncoupled.
   */
  setCapabilities(caps: Iterable<Capability>): void {
    this.caps = new Set(caps);
    if (!this.can('drive') && this.driver !== null) this.exit();
    if (!this.can('hoses')) for (const port of [...this.lines.keys()]) this.disconnectLine(port);
    const s = this.supply;
    if ((s.kind === 'hydrant' && !this.can('hydrant')) || (s.kind === 'draft' && !this.can('draft'))) this.endSupply();
  }

  port(id: string): PortDef | undefined {
    return this.ports.find((p) => p.id === id);
  }

  /** Free ports of a kind (for picking where a line couples). */
  freePorts(kind: PortDef['kind']): PortDef[] {
    return this.ports.filter((p) => p.kind === kind && !this.lines.has(p.id) && !(kind === 'intake' && this.supplyPort === p.id));
  }

  private get supplyPort(): string | null {
    return this.supply.kind === 'tank' ? null : this.supply.port;
  }

  /** Driving off needs nothing coupled. */
  get canMove(): boolean {
    return this.lines.size === 0 && this.supply.kind === 'tank';
  }

  enter(who: string): Result {
    if (!this.can('drive')) return no('not-allowed');
    if (this.driver !== null) return no('occupied');
    this.driver = who;
    this.emit('vehicle:entered', { vehicle: this.id, who });
    return ok;
  }

  exit(): Result {
    if (this.driver === null) return no('no-driver');
    const who = this.driver;
    this.driver = null;
    this.emit('vehicle:exited', { vehicle: this.id, who });
    return ok;
  }

  /** Couple a hose line to a discharge or the reel. */
  connectLine(portId: string, line: string): Result {
    if (!this.can('hoses')) return no('not-allowed');
    const p = this.port(portId);
    if (!p) return no('no-port');
    if (p.kind === 'intake') return no('wrong-port');
    if (this.lines.has(portId)) return no('port-busy');
    this.lines.set(portId, line);
    this.emit('vehicle:lineConnected', { vehicle: this.id, port: portId, line });
    return ok;
  }

  disconnectLine(portId: string): Result {
    const line = this.lines.get(portId);
    if (line === undefined) return no('no-port');
    if (this.charged.has(portId)) this.shutLine(portId);
    this.lines.delete(portId);
    this.emit('vehicle:lineDisconnected', { vehicle: this.id, port: portId, line });
    return ok;
  }

  /** Take water from a hydrant through an intake (replaces any other supply). */
  connectHydrant(portId: string, hydrant: string): Result {
    if (!this.can('hydrant')) return no('not-allowed');
    const r = this.checkIntake(portId, false);
    if (!r.ok) return r;
    this.setSupply({ kind: 'hydrant', port: portId, hydrant });
    return ok;
  }

  /** Draft from open water through a suction intake (the caller checks there is water in reach: waterSources.draftSite). */
  startDraft(portId: string): Result {
    if (!this.can('draft')) return no('not-allowed');
    const r = this.checkIntake(portId, true);
    if (!r.ok) return r;
    this.setSupply({ kind: 'draft', port: portId });
    return ok;
  }

  /** Back to the tank alone (a draft loses its prime). */
  endSupply(): Result {
    if (this.supply.kind === 'tank') return no('no-port');
    this.prime = { kind: 'none' };
    this.setSupply({ kind: 'tank' });
    this.idlePump();
    return ok;
  }

  /** Engage the pump and open a line's discharge: water goes to it. */
  chargeLine(portId: string): Result {
    if (!this.lines.has(portId)) return no('nothing-to-do');
    if (this.charged.has(portId)) return no('port-busy');
    this.engagePump();
    this.charged.add(portId);
    this.emit('vehicle:lineCharged', { vehicle: this.id, port: portId, charged: true });
    return ok;
  }

  /** Close a line's discharge; the pump idles down when nothing needs it. */
  shutLine(portId: string): Result {
    if (!this.charged.delete(portId)) return no('nothing-to-do');
    this.emit('vehicle:lineCharged', { vehicle: this.id, port: portId, charged: false });
    this.idlePump();
    return ok;
  }

  /** Run the primer for a draft (engages the pump). It takes `primeTime` seconds. */
  startPriming(): Result {
    if (this.supply.kind !== 'draft') return no('nothing-to-do');
    if (this.prime.kind !== 'none') return no('port-busy');
    this.engagePump();
    this.prime = { kind: 'priming', left: this.primeTime };
    this.emit('vehicle:prime', { vehicle: this.id, primed: false });
    return ok;
  }

  /** Water is coming from outside the tank: a hydrant, or a primed draft. */
  get onSupply(): boolean {
    return this.supply.kind === 'hydrant' || (this.supply.kind === 'draft' && this.prime.kind === 'primed' && this.pumpEngaged);
  }

  /** Water out of a charged line (litres asked for this step); 0 when its discharge is shut or the pump is off. */
  flow(portId: string, litres: number): number {
    if (!this.pumpEngaged || !this.charged.has(portId)) return 0;
    return this.pump(litres);
  }

  private engagePump(): void {
    if (this.pumpEngaged) return;
    this.pumpEngaged = true;
    this.emit('vehicle:pump', { vehicle: this.id, engaged: true });
  }

  /** Disengage when no line is charged and no draft holds the pump. */
  private idlePump(): void {
    if (!this.pumpEngaged || this.charged.size || this.supply.kind === 'draft') return;
    this.pumpEngaged = false;
    this.emit('vehicle:pump', { vehicle: this.id, engaged: false });
  }

  /** Undo everything coupled: the driver out, lines in, the supply back to the tank. */
  uncoupleAll(): void {
    if (this.driver !== null) this.exit();
    for (const port of [...this.lines.keys()]) this.disconnectLine(port);
    if (this.supply.kind !== 'tank') this.endSupply();
  }

  private checkIntake(portId: string, suction: boolean): Result {
    const p = this.port(portId);
    if (!p) return no('no-port');
    if (p.kind !== 'intake' || (suction && !p.suction)) return no('wrong-port');
    if (this.supplyPort !== null && this.supplyPort !== portId) return no('port-busy');
    return ok;
  }

  private setSupply(s: Supply): void {
    this.supply = s;
    this.emit('vehicle:supplyChanged', { vehicle: this.id, supply: s });
  }

  /**
   * Water for the lines: up to `litres`, straight from the hydrant or the
   * draft when there is one, else from the tank. Returns what was delivered.
   */
  pump(litres: number): number {
    if (litres <= 0) return 0;
    if (this.onSupply) return litres;
    const out = Math.min(litres, this.tank);
    this.tank -= out;
    return out;
  }

  /** A fixed step: the primer runs; a hydrant or a primed draft tops the tank up. */
  update(dt: number): void {
    if (this.prime.kind === 'priming') {
      this.prime.left -= dt;
      if (this.prime.left <= 0) {
        this.prime = { kind: 'primed' };
        this.emit('vehicle:prime', { vehicle: this.id, primed: true });
      }
    }
    if (this.onSupply) this.tank = Math.min(this.tankCapacity, this.tank + this.refillRate * dt);
  }

  snapshot(): VehicleSnapshot {
    return { driver: this.driver, lines: [...this.lines], supply: { ...this.supply }, tank: this.tank, pump: this.pumpEngaged, charged: [...this.charged], prime: { ...this.prime } };
  }

  /** Restore a snapshot (no events; capabilities are set separately). */
  restore(s: VehicleSnapshot): void {
    this.driver = s.driver;
    this.lines.clear();
    for (const [k, v] of s.lines) this.lines.set(k, v);
    this.supply = { ...s.supply };
    this.tank = Math.max(0, Math.min(this.tankCapacity, s.tank));
    this.pumpEngaged = s.pump ?? false;
    this.charged.clear();
    for (const p of s.charged ?? []) this.charged.add(p);
    this.prime = s.prime ? { ...s.prime } : { kind: 'none' };
  }
}
