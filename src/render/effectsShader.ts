import { UniformGroup } from 'pixi.js';

/**
 * Relógio dos efeitos, um só para todos os shaders da janela (água, clima e
 * brilhos). `uFlow` 1 = água em movimento, 0 = água parada.
 */
export const effectsClock = new UniformGroup({
  uTime: { value: 0, type: 'f32' },
  uFlow: { value: 0, type: 'f32' },
});

/** Intervalo entre quadros quando só os efeitos se mexem (30 por segundo). */
export const EFFECTS_FRAME_MS = 33;
/** Volta do relógio dos efeitos, para o tempo não perder precisão no shader. */
const EFFECTS_LOOP_S = 3600;
/** Instante mostrado quando os efeitos estão parados (movimento reduzido e imagens exportadas). */
export const STILL_TIME_S = 12;

/** Hora dos efeitos num quadro (`now` em ms). */
export function effectsTime(now: number, still: boolean) {
  return still ? STILL_TIME_S : (now / 1000) % EFFECTS_LOOP_S;
}

export const EFFECTS_VERTEX = /* glsl */ `
in vec2 aPosition;
in vec2 aUV;
out vec2 vUV;
out vec2 vWorld;

uniform mat3 uProjectionMatrix;
uniform mat3 uWorldTransformMatrix;
uniform mat3 uTransformMatrix;

void main() {
  mat3 mvp = uProjectionMatrix * uWorldTransformMatrix * uTransformMatrix;
  gl_Position = vec4((mvp * vec3(aPosition, 1.0)).xy, 0.0, 1.0);
  vUV = aUV;
  vWorld = aPosition;
}
`;

const NOISE = /* glsl */ `
float hash(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}
float vnoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), u.x),
             mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x), u.y);
}
`;

/**
 * Chuva e névoa do clima sobre o mapa inteiro, em cor pré-multiplicada.
 * A posição vem do mundo, então o desenho acompanha o mapa ao arrastar.
 */
export const WEATHER_FRAGMENT = /* glsl */ `
precision highp float;
in vec2 vUV;
in vec2 vWorld;
out vec4 finalColor;

/** Branco = dentro de uma sala fechada, onde não chove. */
uniform sampler2D uShelter;
uniform float uTime;
uniform float uCell;
uniform float uRain;
uniform float uMist;
/** Pixels do mundo por unidade da chuva: segue o zoom, para o traço ter sempre o mesmo tamanho na tela. */
uniform float uRainUnit;
/** 0 com o mapa de longe: os respingos ficariam menores que um pixel. */
uniform float uSplash;
${NOISE}
float fbm(vec2 p) {
  return vnoise(p) * 0.54 + vnoise(p * 2.1 + 17.0) * 0.29 + vnoise(p * 4.3 + 31.0) * 0.17;
}

float streaks(vec2 p, float t, float seed, float density) {
  p.x += p.y * 0.2;
  vec2 g = vec2(p.x * 7.0, p.y * 0.5);
  float col = floor(g.x);
  float off = hash(vec2(col, seed));
  g.y += off * 37.0 - t * (1.7 + off);
  float h = hash(vec2(col + seed * 13.0, floor(g.y)));
  if (h > density) return 0.0;
  float r = fract(h * 91.7);
  vec2 f = fract(g);
  float along = (f.y - 0.1 - r * 0.4) / (0.2 + r * 0.25);
  if (along < 0.0 || along > 1.0) return 0.0;
  return along * smoothstep(0.17, 0.02, abs(f.x - 0.35 - r * 0.3));
}

float splashes(vec2 p, float t, float seed, float density) {
  vec2 id = floor(p);
  float clock = t * 1.5 + hash(id + seed) * 7.0;
  float n = floor(clock);
  float age = fract(clock);
  if (hash(id * 1.7 + n + seed) > density) return 0.0;
  vec2 at = vec2(hash(id + n * 0.37), hash(id.yx + n * 0.73)) * 0.5 + 0.25;
  float d = length(fract(p) - at);
  return smoothstep(0.045, 0.0, abs(d - age * 0.2)) * (1.0 - age);
}

void main() {
  float cover = 1.0 - texture(uShelter, vUV).r;
  if (cover < 0.004) { finalColor = vec4(0.0); return; }
  vec2 q = vWorld / uCell;
  vec4 c = vec4(0.0);
  if (uRain > 0.0) {
    float veil = 0.09 + 0.1 * (uRain - 1.0);
    c = vec4(vec3(0.07, 0.1, 0.17) * veil, veil);
  }
  if (uMist > 0.0) {
    vec2 drift = vec2(uTime * 0.09, uTime * 0.035);
    vec2 warp = vec2(vnoise(q * 0.11 + drift * 0.7), vnoise(q * 0.11 - drift * 0.5 + 40.0));
    float n = fbm(q * 0.17 - drift + warp * 2.2);
    float a = uMist < 1.5 ? smoothstep(0.38, 0.85, n) * 0.5 : 0.14 + smoothstep(0.25, 0.75, n) * 0.42;
    vec3 col = mix(vec3(0.72, 0.76, 0.8), vec3(0.9, 0.92, 0.94), n);
    c = c * (1.0 - a) + vec4(col * a, a);
  }
  if (uRain > 0.0) {
    vec2 p = vWorld / uRainUnit;
    float d = uRain < 1.5 ? 0.22 : 0.5;
    float s = streaks(p, uTime * 2.4, 1.0, d) * 0.5
            + streaks(p * 1.55 + 9.0, uTime * 2.9, 2.0, d) * 0.34
            + streaks(p * 2.3 + 23.0, uTime * 3.3, 3.0, d) * 0.22;
    if (uSplash > 0.0) s += (splashes(q * 1.2, uTime, 5.0, d) + splashes(q * 1.9 + 0.5, uTime, 9.0, d)) * 0.4 * uSplash;
    s = min(s, 0.7);
    c = c * (1.0 - s) + vec4(vec3(0.8, 0.88, 0.97) * s, s);
  }
  finalColor = c * cover;
}
`;

/**
 * Brilho de magia num quadrado de -1 a 1 (o raio do brilho = 1): halo que
 * pulsa, fiapos girando, um anel e faíscas. O alfa é menor que a cor, então
 * clareia no escuro e ainda aparece sobre a neve.
 */
export const GLOW_FRAGMENT = /* glsl */ `
precision highp float;
in vec2 vUV;
in vec2 vWorld;
out vec4 finalColor;

uniform float uTime;
uniform vec3 uGlow;
uniform float uSeed;
${NOISE}
void main() {
  float r = length(vUV);
  if (r >= 1.0) { finalColor = vec4(0.0); return; }
  float t = uTime + uSeed * 20.0;
  float pulse = 0.85 + 0.15 * sin(t * 1.7);
  // O meio fica mais fraco, para o retrato do token continuar legível.
  float middle = mix(0.12, 1.0, smoothstep(0.15, 0.65, r));
  float halo = pow(1.0 - r, 1.3) * 0.75 * pulse;
  float ang = t * 0.35 + r * 3.0;
  mat2 rot = mat2(cos(ang), sin(ang), -sin(ang), cos(ang));
  float n = vnoise(rot * vUV * 4.0 + 9.0) * 0.65 + vnoise(rot * vUV * 9.0 - t * 0.4 + 60.0) * 0.35;
  float wisps = smoothstep(0.45, 0.8, n) * (1.0 - r) * r * 3.0;
  float ring = smoothstep(0.05, 0.0, abs(r - 0.7 - 0.03 * sin(t * 1.7))) * (0.35 + 0.65 * n) * 0.6;
  float light = (halo + wisps * 0.8) * middle + ring;
  float sparks = 0.0;
  for (int i = 0; i < 14; i++) {
    float k = float(i);
    float h = hash(vec2(k, uSeed + 3.0));
    float clock = t * (0.18 + 0.16 * h) + h * 9.0;
    float age = fract(clock);
    float a = 6.2832 * hash(vec2(k + 20.0, floor(clock) + uSeed)) + age * 0.9;
    vec2 at = vec2(cos(a), sin(a)) * (0.2 + 0.68 * age);
    vec2 d = vUV - at;
    sparks += sin(age * 3.1416) * 0.00035 / (dot(d, d) + 0.0002);
  }
  sparks = min(sparks, 1.0) * smoothstep(1.0, 0.85, r);
  light *= smoothstep(1.0, 0.8, r);
  vec3 col = uGlow * light + mix(uGlow, vec3(1.0), 0.65) * sparks;
  finalColor = vec4(min(col, vec3(1.0)), clamp(light * 0.45 + sparks * 0.6, 0.0, 1.0));
}
`;
