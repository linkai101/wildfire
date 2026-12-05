/**
 * Web Audio bus: master volume plus ambience, sfx and music channels. The
 * context starts on the first user gesture (browsers require it).
 */
import { config } from '../config';

export class AudioBus {
  ctx: AudioContext | null = null;
  master: GainNode | null = null;
  sfx: GainNode | null = null;
  ambience: GainNode | null = null;
  music: GainNode | null = null;
  private noise: AudioBuffer | null = null;

  /** Create/resume the context. Call from a user gesture. */
  ensure(): void {
    if (!this.ctx) {
      const ctx = new AudioContext();
      this.ctx = ctx;
      this.master = ctx.createGain();
      this.master.connect(ctx.destination);
      for (const k of ['sfx', 'ambience', 'music'] as const) {
        const g = ctx.createGain();
        g.connect(this.master);
        this[k] = g;
      }
      this.setMaster(config.audio.master);
    }
    if (this.ctx.state === 'suspended') void this.ctx.resume();
  }

  setMaster(v: number): void {
    config.audio.master = v;
    if (this.master) this.master.gain.value = v;
  }

  /** One second of white noise, shared by procedural sounds. */
  noiseBuffer(): AudioBuffer | null {
    if (!this.ctx) return null;
    if (!this.noise) {
      const b = this.ctx.createBuffer(1, this.ctx.sampleRate, this.ctx.sampleRate);
      const d = b.getChannelData(0);
      for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
      this.noise = b;
    }
    return this.noise;
  }
}
