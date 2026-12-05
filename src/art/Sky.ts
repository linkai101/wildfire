/**
 * Sky dome: a shader sphere that follows the camera. 4-stop gradient from the
 * active preset, sun glow and disc, flat painted cloud bands lit from the sun
 * side, and stars that fade in at night.
 */
import { BackSide, Mesh, ShaderMaterial, SphereGeometry, type Camera } from 'three';
import { artUniforms } from './uniforms';
import { NOISE_GLSL, SKY_PARS } from './glsl';

const vert = /* glsl */ `
varying vec3 vDir;
void main() {
  vDir = normalize((modelMatrix * vec4(position, 0.0)).xyz);
  vec4 p = projectionMatrix * viewMatrix * modelMatrix * vec4(position, 1.0);
  gl_Position = p.xyww; // pin to the far plane
}
`;

const frag = /* glsl */ `
uniform float uTime;
uniform vec3 uSunColor;
uniform vec2 uSunDisc;
uniform vec3 uCloudLit;
uniform vec3 uCloudShade;
uniform vec3 uCloud;
uniform float uStars;
varying vec3 vDir;
${SKY_PARS}
${NOISE_GLSL}

float cloudDensity(vec2 uv) {
  // Big puffy masses: low-frequency base with a little billow on the edges.
  float base = stValueNoise(uv * 0.5) * 0.62 + stValueNoise(uv * 1.1 + 7.3) * 0.25;
  float billow = stValueNoise(uv * 3.1 - 2.7) * 0.09 + stValueNoise(uv * 6.7 + 1.9) * 0.04;
  return base + billow;
}

void main() {
  vec3 dir = normalize(vDir);
  vec3 col = skyGradient(dir, 1.0);

  // Sun disc.
  float s = dot(dir, uSunDir);
  col += uSunColor * smoothstep(uSunDisc.x, uSunDisc.x + 0.0002, s) * uSunDisc.y;

  // Flat painted clouds projected onto a high plane.
  if (dir.y > 0.0 && uCloud.y > 0.0) {
    vec2 uv = dir.xz / (dir.y + 0.18) * 1.1 * uCloud.z + vec2(uTime * 0.004, uTime * 0.0015);
    float d = cloudDensity(uv);
    float cover = 1.0 - uCloud.x;
    float mask = smoothstep(cover, cover + 0.035, d);
    // Sample toward the sun: thinner there means a lit edge.
    vec2 toSun = normalize(uSunDir.xz + vec2(1e-5)) * 0.18;
    float dSun = cloudDensity(uv + toSun);
    // Thick interiors shade toward uCloudShade; edges facing the sun light up.
    float lit = clamp(0.6 + (d - dSun) * 4.0 - (d - cover) * 1.2, 0.0, 1.0);
    // Lower clouds near the horizon also pick up the horizon colour.
    vec3 cc = mix(uCloudShade, uCloudLit, lit);
    float horizonT = 1.0 - smoothstep(0.0, 0.35, dir.y);
    cc = mix(cc, skyGradient(dir, 0.6), horizonT * 0.55);
    // Clouds near the sun glow.
    cc += uSunGlowColor * pow(max(s, 0.0), 6.0) * 0.35;
    col = mix(col, cc, mask * uCloud.y * smoothstep(0.0, 0.08, dir.y));
  }

  // Stars.
  if (uStars > 0.0) {
    vec3 cell = floor(dir * 260.0);
    float h = stHash12(cell.xy + cell.z * 17.0);
    float star = step(0.9965, h) * (0.4 + 0.6 * stHash12(cell.zy));
    col += vec3(star) * uStars * smoothstep(0.02, 0.25, dir.y);
  }

  gl_FragColor = vec4(col, 1.0);
}
`;

export class Sky {
  readonly mesh: Mesh;

  constructor(radius: number) {
    const material = new ShaderMaterial({
      uniforms: artUniforms,
      vertexShader: vert,
      fragmentShader: frag,
      side: BackSide,
      depthWrite: false,
      depthTest: false,
    });
    this.mesh = new Mesh(new SphereGeometry(radius, 48, 24), material);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = -1000;
    this.mesh.name = 'sky';
  }

  follow(camera: Camera): void {
    this.mesh.position.copy(camera.position);
  }
}
