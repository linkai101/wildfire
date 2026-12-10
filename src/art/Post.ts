/**
 * Post stack (pmndrs postprocessing), merged into one EffectPass: subtle
 * bloom, colour grade (lift/gamma/gain, saturation, contrast, warm highlights
 * and teal shadows), vignette and fine grain. No SSAO, no DOF.
 */
import { Color, HalfFloatType, Uniform, Vector3, type Camera, type Scene, type WebGLRenderer } from 'three';
import {
  BlendFunction,
  BloomEffect,
  Effect,
  EffectComposer,
  EffectPass,
  NoiseEffect,
  RenderPass,
  VignetteEffect,
} from 'postprocessing';
import type { ArtPreset } from './presetMath';

const gradeFrag = /* glsl */ `
uniform float uExposure;
uniform float uContrast;
uniform float uSaturation;
uniform vec3 uLift;
uniform vec3 uGammaG;
uniform vec3 uGain;
uniform vec3 uHiTint;
uniform float uHiAmt;
uniform vec3 uLoTint;
uniform float uLoAmt;

void mainImage(const in vec4 inputColor, const in vec2 uv, out vec4 outputColor) {
  vec3 c = max(inputColor.rgb * uExposure, 0.0);
  // Grade in a perceptual (gamma) space, then return to linear.
  c = pow(c, vec3(1.0 / 2.2));
  float l = dot(c, vec3(0.2126, 0.7152, 0.0722));
  c = mix(vec3(l), c, uSaturation);
  c = (c - 0.5) * uContrast + 0.5;
  // Split tone: warm highlights, teal shadows (tints normalised to keep luminance).
  vec3 hi = uHiTint / max(dot(uHiTint, vec3(0.3333)), 1e-3);
  vec3 lo = uLoTint / max(dot(uLoTint, vec3(0.3333)), 1e-3);
  float hw = smoothstep(0.4, 1.0, l) * uHiAmt;
  float lw = (1.0 - smoothstep(0.0, 0.55, l)) * uLoAmt;
  c = mix(c, c * hi, hw);
  c = mix(c, c * lo, lw);
  // Lift / gamma / gain.
  c = uGain * (c + uLift * (1.0 - c));
  c = pow(max(c, 0.0), 1.0 / max(uGammaG, vec3(0.01)));
  outputColor = vec4(pow(max(c, 0.0), vec3(2.2)), inputColor.a);
}
`;

export class GradeEffect extends Effect {
  constructor() {
    super('GradeEffect', gradeFrag, {
      blendFunction: BlendFunction.SRC,
      uniforms: new Map<string, Uniform>([
        ['uExposure', new Uniform(1)],
        ['uContrast', new Uniform(1)],
        ['uSaturation', new Uniform(1)],
        ['uLift', new Uniform(new Vector3())],
        ['uGammaG', new Uniform(new Vector3(1, 1, 1))],
        ['uGain', new Uniform(new Vector3(1, 1, 1))],
        ['uHiTint', new Uniform(new Color())],
        ['uHiAmt', new Uniform(0)],
        ['uLoTint', new Uniform(new Color())],
        ['uLoAmt', new Uniform(0)],
      ]),
    });
  }

  set(p: ArtPreset['post']): void {
    const u = this.uniforms;
    u.get('uExposure')!.value = p.exposure;
    u.get('uContrast')!.value = p.contrast;
    u.get('uSaturation')!.value = p.saturation;
    (u.get('uLift')!.value as Vector3).fromArray(p.lift);
    (u.get('uGammaG')!.value as Vector3).fromArray(p.gamma);
    (u.get('uGain')!.value as Vector3).fromArray(p.gain);
    (u.get('uHiTint')!.value as Color).set(p.highlightTint);
    u.get('uHiAmt')!.value = p.highlightAmount;
    (u.get('uLoTint')!.value as Color).set(p.shadowTint);
    u.get('uLoAmt')!.value = p.shadowAmount;
  }
}

export class Post {
  readonly composer: EffectComposer;
  readonly bloom: BloomEffect;
  readonly grade: GradeEffect;
  readonly vignette: VignetteEffect;
  readonly noise: NoiseEffect;
  private renderPass: RenderPass;
  /** The effect pass with bloom and the one without; the Graphics level picks one. */
  private withBloom: EffectPass;
  private noBloom: EffectPass;
  private bloomOn: boolean;

  constructor(renderer: WebGLRenderer, scene: Scene, camera: Camera, msaa: number, bloom: boolean) {
    this.composer = new EffectComposer(renderer, { frameBufferType: HalfFloatType, multisampling: msaa });
    this.renderPass = new RenderPass(scene, camera);
    this.bloom = new BloomEffect({ mipmapBlur: true, luminanceThreshold: 0.85, luminanceSmoothing: 0.2, intensity: 0.5, radius: 0.7 });
    this.grade = new GradeEffect();
    this.vignette = new VignetteEffect({ offset: 0.3, darkness: 0.4 });
    this.noise = new NoiseEffect({ premultiply: true, blendFunction: BlendFunction.ADD });
    this.composer.addPass(this.renderPass);
    this.withBloom = new EffectPass(camera, this.bloom, this.grade, this.vignette, this.noise);
    this.noBloom = new EffectPass(camera, this.grade, this.vignette, this.noise);
    this.bloomOn = bloom;
    this.composer.addPass(bloom ? this.withBloom : this.noBloom);
  }

  set camera(camera: Camera) {
    this.renderPass.mainCamera = camera;
  }

  /** MSAA samples and bloom on or off (the Graphics level). Rebuilds only what changed. */
  configure(msaa: number, bloom: boolean): void {
    if (this.composer.multisampling !== msaa) this.composer.multisampling = msaa;
    if (bloom === this.bloomOn) return;
    this.composer.removePass(this.bloomOn ? this.withBloom : this.noBloom);
    this.bloomOn = bloom;
    this.composer.addPass(bloom ? this.withBloom : this.noBloom);
  }

  apply(p: ArtPreset['post']): void {
    this.grade.set(p);
    this.bloom.intensity = p.bloomIntensity;
    this.bloom.luminanceMaterial.threshold = p.bloomThreshold;
    this.vignette.darkness = p.vignette;
    this.noise.blendMode.opacity.value = p.grain;
  }

  setSize(w: number, h: number): void {
    this.composer.setSize(w, h, false);
  }

  render(dt: number): void {
    this.composer.render(dt);
  }
}
