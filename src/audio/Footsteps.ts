/**
 * Procedural surface-aware footsteps: shaped noise bursts per surface (soft
 * swish on grass, crunch on dirt, click on rock, hollow knock on wood, splash
 * at the water's edge), with random variation so no two steps match.
 * Listens to `footstep` events.
 */
import { config } from '../config';
import type { EventBus, GameEvents } from '../core/EventBus';
import type { Surface } from '../physics/shapes';
import type { AudioBus } from './AudioBus';

interface Recipe {
  filter: BiquadFilterType;
  freq: number;
  q: number;
  attack: number;
  decay: number;
  gain: number;
  /** Optional low thump/knock (Hz) mixed under the noise. */
  tone?: number;
  toneGain?: number;
  /** A second, later burst (gravel crunch, splash tail). */
  tail?: number;
}

const RECIPES: Record<Surface, Recipe> = {
  grass: { filter: 'bandpass', freq: 2600, q: 0.7, attack: 0.012, decay: 0.16, gain: 0.5 },
  dirt: { filter: 'lowpass', freq: 1300, q: 0.9, attack: 0.004, decay: 0.1, gain: 0.75, tone: 90, toneGain: 0.25, tail: 0.045 },
  gravel: { filter: 'bandpass', freq: 1900, q: 0.8, attack: 0.003, decay: 0.12, gain: 0.7, tone: 110, toneGain: 0.15, tail: 0.05 },
  paved: { filter: 'highpass', freq: 1400, q: 1, attack: 0.002, decay: 0.045, gain: 0.5, tone: 120, toneGain: 0.35 },
  rock: { filter: 'highpass', freq: 1800, q: 1.2, attack: 0.002, decay: 0.05, gain: 0.55, tone: 140, toneGain: 0.3 },
  wood: { filter: 'bandpass', freq: 700, q: 1.6, attack: 0.002, decay: 0.08, gain: 0.5, tone: 170, toneGain: 0.55 },
  water: { filter: 'bandpass', freq: 1100, q: 0.6, attack: 0.02, decay: 0.28, gain: 0.7, tail: 0.09 },
};

export class Footsteps {
  constructor(
    private bus: AudioBus,
    events: EventBus<GameEvents>,
  ) {
    events.on('footstep', (e) => this.play(e.surface, e.sprint));
    events.on('player:landed', (e) => {
      if (e.speed > config.feel.landingMinSpeed) this.play('dirt', true, Math.min(1.8, e.speed / 4));
    });
  }

  play(surface: Surface, sprint: boolean, boost = 1): void {
    const ctx = this.bus.ctx;
    const noise = this.bus.noiseBuffer();
    if (!ctx || !noise || !this.bus.sfx || ctx.state !== 'running') return;
    const r = RECIPES[surface];
    const vary = () => 0.85 + Math.random() * 0.3;
    const vol = config.audio.footsteps * r.gain * (sprint ? 1.35 : 1) * boost * vary();
    const t0 = ctx.currentTime + 0.005;
    this.burst(ctx, noise, r, t0, vol, vary());
    if (r.tail) this.burst(ctx, noise, { ...r, decay: r.decay * 0.6 }, t0 + r.tail * vary(), vol * 0.45, vary());
    if (r.tone && r.toneGain) {
      const o = ctx.createOscillator();
      o.type = 'sine';
      o.frequency.setValueAtTime(r.tone * vary(), t0);
      o.frequency.exponentialRampToValueAtTime(r.tone * 0.6, t0 + r.decay);
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, t0);
      g.gain.exponentialRampToValueAtTime(vol * r.toneGain, t0 + 0.004);
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + r.decay * 1.2);
      o.connect(g).connect(this.bus.sfx);
      o.start(t0);
      o.stop(t0 + r.decay * 1.3);
    }
  }

  private burst(ctx: AudioContext, noise: AudioBuffer, r: Recipe, t0: number, vol: number, pitch: number): void {
    const src = ctx.createBufferSource();
    src.buffer = noise;
    src.playbackRate.value = pitch;
    const f = ctx.createBiquadFilter();
    f.type = r.filter;
    f.frequency.value = r.freq * pitch;
    f.Q.value = r.q;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(Math.max(0.0002, vol), t0 + r.attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + r.attack + r.decay);
    src.connect(f).connect(g).connect(this.bus.sfx!);
    const offset = Math.random() * 0.7;
    src.start(t0, offset, r.attack + r.decay + 0.02);
  }
}
