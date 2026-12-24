import {
  Color, CylinderGeometry, DataTexture, DataUtils, DoubleSide, GLSL3, Group, HalfFloatType, InstancedBufferAttribute, InstancedBufferGeometry,
  LinearFilter, LinearMipmapLinearFilter, Mesh, PlaneGeometry, RedFormat, RepeatWrapping, RGFormat, ShaderMaterial, Vector2, Vector3,
  type BufferGeometry, type IUniform, type PerspectiveCamera, type Texture,
} from 'three';
import { glowSeed, mapGlows, type GlowSource } from '../core/doc/effects';
import type { MapDocument } from '../core/doc/MapDocument';
import { GLOW_FRAGMENT } from '../render/effectsShader';
import type { SceneLightmap } from './lightmap';
import { weatherCover } from './sceneData';

/** Gotas e respingos com chuva forte enchendo a tela; a fraca usa menos da metade. */
const MAX_DROPS = 9000;
const MAX_SPLASHES = 3500;
/** Camadas empilhadas que dão volume à névoa. */
const MIST_LAYERS = 7;
/** Divisões da malha da névoa quando o mapa tem relevo. */
const MIST_SEGMENTS = 128;
const GLOW_SPARKS = 28;

/**
 * Trecho do mapa coberto pela chuva, em células: segue a distância da câmera,
 * em degraus de 2×, para a chuva ter sempre a mesma densidade na tela.
 */
export function rainArea(distance: number, target: { x: number; z: number }, width: number, depth: number) {
  const size = 2 ** Math.ceil(Math.log2(Math.max(8, distance * 1.5)));
  const w = Math.min(size, width), d = Math.min(size, depth);
  const mid = (v: number, len: number, total: number) => Math.min(total - len / 2, Math.max(len / 2, v));
  return { size, w, d, x: mid(target.x, w, width), z: mid(target.z, d, depth), share: (w * d) / (size * size) };
}

const COMMON = /* glsl */ `
uniform float uTime;
uniform vec2 uLightSize;
uniform sampler2D uHeights;
uniform vec2 uHeightRes;
uniform sampler2D uCover;
uniform float uIndoors;

float hash(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}
float ground(vec2 p) {
  vec2 k = clamp(p / uLightSize, 0.0, 1.0);
  return texture(uHeights, (k * (uHeightRes - 1.0) + 0.5) / uHeightRes).r;
}
/** 1 = o clima chega aqui, 0 = sala fechada. */
float cover(vec2 p) { return max(uIndoors, texture(uCover, p / uLightSize).r); }
`;

/** Cor (em sRGB, como no 2D) escurecida pela luz do mapa e pré-multiplicada. */
const LIT = /* glsl */ `
uniform sampler2D uLightmap;
vec4 lit(vec3 color, float alpha, vec2 at) {
  return vec4(color * sRGBTransferOETF(vec4(texture(uLightmap, at).rgb, 1.0)).rgb * alpha, alpha);
}
`;

/** Posição de uma gota: repete no trecho visível, presa ao mapa, e muda a cada queda. */
const DROP = /* glsl */ `
uniform vec2 uArea;
uniform vec2 uCenter;
vec2 dropAt(vec4 seed, float n) {
  vec2 a = fract(seed.xy + vec2(hash(vec2(n, seed.z)), hash(vec2(seed.w, n))));
  return uCenter + (fract(a - uCenter / uArea + 0.5) - 0.5) * uArea;
}
`;

const RAIN_VERTEX = /* glsl */ `
${COMMON}${DROP}
in vec4 aSeed;
uniform float uSize;
uniform float uPixel;
out vec2 vLight;
out float vAlong;
out float vAlpha;

void main() {
  float clock = uTime * (1.5 + 0.7 * aSeed.w) + aSeed.z * 50.0;
  vec2 p = dropAt(aSeed, floor(clock));
  if (cover(p) < 0.5) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
  float len = uSize * (0.012 + 0.014 * aSeed.w);
  // Cai inclinada pelo vento e termina no chão.
  float up = (1.0 - fract(clock)) * uSize * 0.35 + (position.y + 0.5) * len;
  vec3 slant = vec3(0.13, 1.0, 0.04);
  vec4 view = viewMatrix * vec4(vec3(p.x, ground(p), p.y) + slant * up, 1.0);
  vec2 along = (viewMatrix * vec4(slant, 0.0)).xy;
  vec2 side = normalize(vec2(-along.y, along.x) + 1e-5);
  view.xy += side * position.x * -view.z * uPixel * 1.8;
  gl_Position = projectionMatrix * view;
  vLight = p / uLightSize;
  vAlong = position.y + 0.5;
  // Perto demais da câmera a gota vira um risco enorme.
  vAlpha = smoothstep(uSize * 0.03, uSize * 0.12, -view.z);
}
`;
const RAIN_FRAGMENT = /* glsl */ `
${LIT}
in vec2 vLight;
in float vAlong;
in float vAlpha;
out vec4 finalColor;
void main() { finalColor = lit(vec3(0.8, 0.88, 0.97), 0.55 * vAlpha * (1.0 - vAlong * 0.8), vLight); }
`;

const SPLASH_VERTEX = /* glsl */ `
${COMMON}${DROP}
in vec4 aSeed;
out vec2 vLight;
out vec2 vPos;
out float vAge;
void main() {
  float clock = uTime * (1.6 + 0.8 * aSeed.w) + aSeed.z * 50.0;
  vec2 p = dropAt(aSeed, floor(clock));
  if (cover(p) < 0.5) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
  vAge = fract(clock);
  vPos = position.xy * 2.0;
  vec2 q = p + position.xy * 0.27;
  gl_Position = projectionMatrix * viewMatrix * vec4(q.x, ground(p) + 0.04, q.y, 1.0);
  vLight = p / uLightSize;
}
`;
const SPLASH_FRAGMENT = /* glsl */ `
${LIT}
uniform float uFade;
in vec2 vLight;
in vec2 vPos;
in float vAge;
out vec4 finalColor;
void main() {
  float ring = smoothstep(0.16, 0.0, abs(length(vPos) - 0.15 - vAge * 0.65)) * (1.0 - vAge);
  finalColor = lit(vec3(0.85, 0.92, 1.0), ring * 0.42 * uFade, vLight);
}
`;

const MIST_VERTEX = /* glsl */ `
${COMMON}
in float aLayer;
out vec2 vCell;
out float vLayer;
void main() {
  vec2 p = (position.xy + 0.5) * uLightSize;
  float y = ground(p) + 0.12 + aLayer * 1.35;
  gl_Position = projectionMatrix * viewMatrix * vec4(p.x, y, p.y, 1.0);
  vCell = p;
  vLayer = aLayer;
}
`;
/** O mesmo desenho da névoa 2D, repartido em camadas que rareiam para cima. */
const MIST_FRAGMENT = /* glsl */ `
${COMMON}${LIT}
uniform sampler2D uNoise;
uniform float uMist;
in vec2 vCell;
in float vLayer;
out vec4 finalColor;
void main() {
  vec2 border = min(vCell, uLightSize - vCell);
  float open = cover(vCell) * smoothstep(0.0, 0.8, min(border.x, border.y));
  if (open < 0.004) discard;
  // A textura se repete a cada 32 unidades de ruído.
  vec2 drift = vec2(uTime * 0.09, uTime * 0.035) * (1.0 + vLayer * 0.5);
  vec2 q = vCell + vLayer * vec2(1.3, -0.9);
  vec2 warp = vec2(texture(uNoise, (q * 0.11 + drift * 0.7) / 32.0).g, texture(uNoise, (q * 0.11 - drift * 0.5 + 11.0) / 32.0).g);
  float n = texture(uNoise, (q * 0.17 - drift + warp * 2.2) / 32.0).r - vLayer * 0.1;
  float a = uMist < 1.5 ? smoothstep(0.38, 0.85, n) * 0.5 : 0.14 + smoothstep(0.25, 0.75, n) * 0.42;
  a = (1.0 - pow(1.0 - a, 1.6 / float(${MIST_LAYERS}))) * open * (1.2 - vLayer);
  finalColor = lit(mix(vec3(0.72, 0.76, 0.8), vec3(0.92, 0.94, 0.96), n), a, vCell / uLightSize);
}
`;

const GLOW_COMMON = /* glsl */ `
${COMMON}
uniform vec3 uAt;
uniform float uSeed;
`;
/** O brilho do 2D deitado no chão, acompanhando o relevo. */
const GLOW_VERTEX = /* glsl */ `
${GLOW_COMMON}
out vec2 vUV;
out vec2 vWorld;
void main() {
  vUV = position.xy;
  vWorld = uAt.xy + position.xy * uAt.z;
  gl_Position = projectionMatrix * viewMatrix * vec4(vWorld.x, ground(vWorld) + 0.05, vWorld.y, 1.0);
}
`;
/** Véu de luz que sobe em volta do dono do brilho. */
const VEIL_VERTEX = /* glsl */ `
${GLOW_COMMON}
out float vUp;
out float vAngle;
void main() {
  vUp = position.y;
  vAngle = atan(position.z, position.x);
  vec2 p = uAt.xy + position.xz * uAt.z * 0.7;
  float y = ground(p) + 0.03 + position.y * min(1.7, 0.5 + uAt.z * 0.35);
  gl_Position = projectionMatrix * viewMatrix * vec4(p.x, y, p.y, 1.0);
}
`;
const VEIL_FRAGMENT = /* glsl */ `
uniform float uTime;
uniform float uSeed;
uniform vec3 uGlow;
in float vUp;
in float vAngle;
out vec4 finalColor;
void main() {
  float t = uTime + uSeed * 20.0;
  float rays = 0.5 + 0.22 * sin(vAngle * 5.0 + t * 0.7) + 0.18 * sin(vAngle * 11.0 - t * 1.1) + 0.1 * sin(vAngle * 23.0 + t * 1.9);
  float light = pow(1.0 - vUp, 2.2) * rays * 0.42 * (0.85 + 0.15 * sin(t * 1.7));
  finalColor = vec4(uGlow * light, light * 0.35);
}
`;
const SPARK_VERTEX = /* glsl */ `
${GLOW_COMMON}
in vec4 aSeed;
out vec2 vPos;
out float vLight;
void main() {
  float clock = uTime * (0.16 + 0.2 * aSeed.w) + aSeed.z * 9.0;
  float age = fract(clock);
  float a = 6.2832 * hash(vec2(aSeed.x + uSeed, floor(clock))) + age * 1.4;
  vec2 p = uAt.xy + vec2(cos(a), sin(a)) * uAt.z * (0.25 + 0.6 * aSeed.y);
  float y = ground(p) + 0.05 + age * min(2.4, 0.8 + uAt.z * 0.5);
  vec4 view = viewMatrix * vec4(p.x, y, p.y, 1.0);
  view.xy += position.xy * 0.16;
  gl_Position = projectionMatrix * view;
  vPos = position.xy * 2.0;
  vLight = sin(age * 3.1416);
}
`;
const SPARK_FRAGMENT = /* glsl */ `
uniform vec3 uGlow;
in vec2 vPos;
in float vLight;
out vec4 finalColor;
void main() {
  float d = length(vPos);
  float s = (smoothstep(1.0, 0.0, d) * 0.35 + smoothstep(0.35, 0.1, d)) * vLight;
  finalColor = vec4(min(mix(uGlow, vec3(1.0), 0.6 * smoothstep(0.5, 0.0, d)) * s, vec3(1.0)), min(1.0, s * 0.6));
}
`;

type Uniforms = Record<string, IUniform>;

/**
 * Chuva, névoa do ar e brilhos de magia na vista 3D. Tudo se move nos shaders:
 * a cada quadro só mudam o relógio e o trecho visível. As cores saem iguais às
 * do 2D, sem o ajuste de tom do resto da cena.
 */
export class Effects3D {
  readonly group = new Group();
  private heights: Texture = heightTexture(new Float32Array(4), 1, 1);
  private cover: Texture = maskTexture(new Uint8Array([255]), 1, 1);
  private noise: Texture | null = null;
  private common: Uniforms;
  private area = { uArea: { value: new Vector2(1, 1) }, uCenter: { value: new Vector2() }, uSize: { value: 1 }, uPixel: { value: 0.001 }, uFade: { value: 1 } };
  private rain: Mesh<InstancedBufferGeometry, ShaderMaterial>;
  private splashes: Mesh<InstancedBufferGeometry, ShaderMaterial>;
  private mist: Mesh<InstancedBufferGeometry, ShaderMaterial>;
  private glowGeos = {
    disc: new PlaneGeometry(2, 2, 40, 40) as BufferGeometry,
    veil: new CylinderGeometry(1, 1, 1, 48, 1, true).translate(0, 0.5, 0) as BufferGeometry,
    sparks: seeded(GLOW_SPARKS) as BufferGeometry,
  };
  private glows = new Map<string, { group: Group; at: Vector3; color: string }>();
  private ready = false;
  private flat = true;
  private coverStale = true;
  private strength = 0;

  constructor(light: SceneLightmap) {
    this.common = {
      ...light.uniforms,
      uTime: { value: 0 },
      uHeights: { value: this.heights },
      uHeightRes: { value: new Vector2(2, 2) },
      uCover: { value: this.cover },
      uIndoors: { value: 0 },
    };
    this.rain = this.mesh(seeded(MAX_DROPS), RAIN_VERTEX, RAIN_FRAGMENT, this.area, 4);
    this.splashes = this.mesh(seeded(MAX_SPLASHES), SPLASH_VERTEX, SPLASH_FRAGMENT, this.area, 3);
    this.mist = this.mesh(mistGeometry(1), MIST_VERTEX, MIST_FRAGMENT, { uNoise: { value: null }, uMist: { value: 0 } }, 1);
    this.rain.visible = this.splashes.visible = this.mist.visible = false;
    this.group.add(this.rain, this.splashes, this.mist);
  }

  /** Há algum efeito na cena? */
  get active() { return this.rain.visible || this.mist.visible || this.glows.size > 0; }

  /** Alturas onde os efeitos pousam, numa malha de segX × segZ sobre o mapa. */
  setSurface(heights: Float32Array, segX: number, segZ: number, width: number, depth: number) {
    this.heights.dispose();
    this.heights = heightTexture(heights, segX, segZ);
    this.common.uHeights.value = this.heights;
    (this.common.uHeightRes.value as Vector2).set(segX + 1, segZ + 1);
    (this.common.uLightSize.value as Vector2).set(width, depth);
    const flat = heights.every((h) => h === heights[0]);
    if (flat !== this.flat) {
      this.flat = flat;
      this.mist.geometry.dispose();
      this.mist.geometry = mistGeometry(flat ? 1 : MIST_SEGMENTS);
    }
    this.ready = true;
  }

  /** As salas fechadas precisam ser recalculadas. */
  wallsChanged() { this.coverStale = true; }

  /** Acerta os efeitos com o documento (`shown` = camada Efeitos visível). */
  sync(doc: MapDocument, shown: boolean) {
    const on = shown && this.ready;
    const w = doc.weather.get();
    this.strength = w.rain;
    this.rain.visible = this.splashes.visible = on && w.rain > 0;
    this.mist.visible = on && w.mist > 0;
    this.common.uIndoors.value = w.indoors ? 1 : 0;
    if ((this.rain.visible || this.mist.visible) && this.coverStale) {
      this.coverStale = false;
      const c = weatherCover(doc);
      this.cover.dispose();
      this.cover = c ? maskTexture(c.data, c.width, c.height) : maskTexture(new Uint8Array([255]), 1, 1);
      this.common.uCover.value = this.cover;
    }
    if (this.mist.visible) {
      this.noise ??= noiseTexture();
      this.mist.material.uniforms.uNoise.value = this.noise;
      this.mist.material.uniforms.uMist.value = w.mist;
    }
    this.syncGlows(on ? mapGlows(doc) : [], doc.grid.cellSize);
  }

  /** Antes de cada quadro. */
  update(time: number, camera: PerspectiveCamera, target: Vector3, viewHeight: number) {
    this.common.uTime.value = time;
    if (!this.rain.visible) return;
    const size = this.common.uLightSize.value as Vector2;
    const a = rainArea(camera.position.distanceTo(target), target, size.x, size.y);
    this.area.uArea.value.set(a.w, a.d);
    this.area.uCenter.value.set(a.x, a.z);
    this.area.uSize.value = a.size;
    this.area.uPixel.value = (2 * Math.tan((camera.fov * Math.PI) / 360)) / Math.max(1, viewHeight);
    // De longe os respingos ficariam menores que um pixel.
    this.area.uFade.value = Math.min(1, Math.max(0, (72 - a.size) / 40));
    const share = a.share * (this.strength > 1 ? 1 : 0.4);
    this.rain.geometry.instanceCount = Math.ceil(MAX_DROPS * share);
    this.splashes.geometry.instanceCount = this.area.uFade.value ? Math.ceil(MAX_SPLASHES * share) : 0;
  }

  dispose() {
    this.syncGlows([], 1);
    for (const m of [this.rain, this.splashes, this.mist]) { m.geometry.dispose(); m.material.dispose(); }
    for (const g of Object.values(this.glowGeos)) g.dispose();
    this.heights.dispose();
    this.cover.dispose();
    this.noise?.dispose();
  }

  private syncGlows(list: GlowSource[], cell: number) {
    const seen = new Set<string>();
    for (const g of list) {
      seen.add(g.id);
      let view = this.glows.get(g.id);
      if (view && view.color !== g.color) { this.removeGlow(g.id); view = undefined; }
      if (!view) { view = this.buildGlow(g); this.glows.set(g.id, view); }
      view.at.set(g.x / cell, g.y / cell, g.radius);
    }
    for (const id of [...this.glows.keys()]) if (!seen.has(id)) this.removeGlow(id);
  }

  private buildGlow(g: GlowSource) {
    const at = new Vector3();
    const { r, g: gg, b } = new Color(g.color).convertLinearToSRGB();
    const own = { uAt: { value: at }, uGlow: { value: new Vector3(r, gg, b) }, uSeed: { value: glowSeed(g.id) } };
    const group = new Group();
    const disc = this.mesh(this.glowGeos.disc, GLOW_VERTEX, GLOW_FRAGMENT, own, 2);
    // Evita que o chão, dividido em triângulos diferentes, fure o brilho nas encostas.
    disc.material.polygonOffset = true;
    disc.material.polygonOffsetFactor = disc.material.polygonOffsetUnits = -4;
    group.add(disc, this.mesh(this.glowGeos.veil, VEIL_VERTEX, VEIL_FRAGMENT, own, 5), this.mesh(this.glowGeos.sparks, SPARK_VERTEX, SPARK_FRAGMENT, own, 6));
    this.group.add(group);
    return { group, at, color: g.color };
  }

  private removeGlow(id: string) {
    const view = this.glows.get(id);
    if (!view) return;
    for (const m of view.group.children) ((m as Mesh).material as ShaderMaterial).dispose();
    this.group.remove(view.group);
    this.glows.delete(id);
  }

  private mesh<G extends BufferGeometry>(geometry: G, vertexShader: string, fragmentShader: string, uniforms: Uniforms, order: number) {
    const material = new ShaderMaterial({
      glslVersion: GLSL3, vertexShader, fragmentShader, uniforms: { ...this.common, ...uniforms },
      transparent: true, premultipliedAlpha: true, depthWrite: false, side: DoubleSide, forceSinglePass: true,
    });
    const mesh = new Mesh(geometry, material);
    // A posição final sai do shader: a caixa da geometria não serve para o corte da câmera.
    mesh.frustumCulled = false;
    mesh.renderOrder = order;
    return mesh;
  }
}

/** `count` quadrados, cada um com quatro números sorteados (sempre os mesmos). */
function seeded(count: number) {
  const g = instanced(new PlaneGeometry(1, 1), count);
  const seeds = new Float32Array(count * 4);
  let s = 1234567;
  for (let i = 0; i < seeds.length; i++) {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    seeds[i] = s / 2 ** 32;
  }
  g.setAttribute('aSeed', new InstancedBufferAttribute(seeds, 4));
  return g;
}

function mistGeometry(segments: number) {
  const g = instanced(new PlaneGeometry(1, 1, segments, segments), MIST_LAYERS);
  // De baixo para cima: a câmera quase sempre está por cima da névoa.
  g.setAttribute('aLayer', new InstancedBufferAttribute(Float32Array.from({ length: MIST_LAYERS }, (_, i) => i / (MIST_LAYERS - 1)), 1));
  return g;
}

function instanced(base: PlaneGeometry, count: number) {
  const g = new InstancedBufferGeometry();
  g.index = base.index;
  g.setAttribute('position', base.attributes.position);
  g.instanceCount = count;
  return g;
}

function heightTexture(h: Float32Array, segX: number, segZ: number) {
  const t = new DataTexture(Uint16Array.from(h, (v) => DataUtils.toHalfFloat(v)), segX + 1, segZ + 1, RedFormat, HalfFloatType);
  return linear(t);
}

function maskTexture(data: Uint8Array, width: number, height: number) {
  return linear(new DataTexture(data, width, height, RedFormat));
}

function linear(t: DataTexture) {
  t.minFilter = t.magFilter = LinearFilter;
  // Um byte por pixel: linhas de largura ímpar não ficam alinhadas em 4.
  t.unpackAlignment = 1;
  t.needsUpdate = true;
  return t;
}

/** Ruído que se repete sem emenda: R = três oitavas somadas (como no 2D), G = só a primeira. */
function noiseTexture() {
  const size = 256, cells = 32;
  const lattice = (n: number, seed: number) => {
    let s = seed;
    return Float32Array.from({ length: n * n }, () => (s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 2 ** 32);
  };
  const octaves = [1, 2, 4].map((k) => ({ n: cells * k, v: lattice(cells * k, 97 * k) }));
  const sample = ({ n, v }: { n: number; v: Float32Array }, x: number, y: number) => {
    const px = (x / size) * n, py = (y / size) * n;
    const i = Math.floor(px), j = Math.floor(py);
    const fx = px - i, fy = py - j;
    const u = fx * fx * (3 - 2 * fx), w = fy * fy * (3 - 2 * fy);
    const at = (a: number, b: number) => v[(b % n) * n + (a % n)];
    return (at(i, j) * (1 - u) + at(i + 1, j) * u) * (1 - w) + (at(i, j + 1) * (1 - u) + at(i + 1, j + 1) * u) * w;
  };
  const data = new Uint8Array(size * size * 2);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const [a, b, c] = octaves.map((o) => sample(o, x, y));
      data[(y * size + x) * 2] = Math.round((a * 0.54 + b * 0.29 + c * 0.17) * 255);
      data[(y * size + x) * 2 + 1] = Math.round(a * 255);
    }
  }
  const t = new DataTexture(data, size, size, RGFormat);
  t.wrapS = t.wrapT = RepeatWrapping;
  t.magFilter = LinearFilter;
  t.minFilter = LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  t.needsUpdate = true;
  return t;
}
