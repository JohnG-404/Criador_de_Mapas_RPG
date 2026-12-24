import type { MapSound, SoundId } from '../core/doc/sound';

/** Endereço de cada som; o arquivo só é baixado quando toca. */
const FILES = import.meta.glob<string>('../../assets/sons/*.mp3', { eager: true, query: '?url', import: 'default' });

/**
 * Os arquivos se repetem a cada PERIOD segundos e têm uma sobra em cada ponta
 * (ver tools/sons.py). Repetir só o miolo evita o silêncio que o MP3 põe nas pontas.
 */
const PERIOD = 40;
const LOOP_START = 0.25;
const FADE_S = 1.5;
/** Sons já decodificados que ficam na memória (uns 14 MB cada). */
const KEEP = 2;

/** Volume da barra (0 a 100) para ganho: o ouvido percebe os baixos melhor numa curva. */
export const volumeGain = (v: number) => (v / 100) ** 1.5;

export type AmbienceStatus = 'off' | 'loading' | 'playing' | 'blocked' | 'error';

interface Voice { id: SoundId; gain: GainNode; source: AudioBufferSourceNode }

/** Toca um som em volta, trocando de um para outro aos poucos. */
export class AmbiencePlayer {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private voice: Voice | null = null;
  private wanted: SoundId | null = null;
  private volume = 0;
  private buffers = new Map<SoundId, Promise<AudioBuffer>>();
  private sleepTimer = 0;
  private failed = false;
  private destroyed = false;
  private listeners = new Set<() => void>();
  status: AmbienceStatus = 'off';

  subscribe = (fn: () => void) => {
    this.listeners.add(fn);
    return () => { this.listeners.delete(fn); };
  };
  getStatus = () => this.status;

  /** `level` é o volume deste aparelho (0 a 100), aplicado por cima do volume do mapa. */
  play(sound: MapSound, level = 100) {
    const id = sound.volume > 0 && level > 0 ? sound.id : null;
    this.volume = volumeGain(sound.volume) * volumeGain(level);
    // Cada pedido tenta de novo um som que não tinha baixado.
    this.failed = false;
    this.wanted = id;
    if (id && !this.ctx) this.open();
    if (id && this.ctx && this.master) {
      window.clearTimeout(this.sleepTimer);
      if (this.ctx.state === 'suspended') void this.ctx.resume().catch(() => {});
      this.master.gain.setTargetAtTime(this.volume, this.ctx.currentTime, 0.05);
    }
    if (this.voice && this.voice.id !== id) this.release();
    if (id && !this.voice) void this.start(id);
    this.update();
  }

  destroy() {
    this.destroyed = true;
    window.clearTimeout(this.sleepTimer);
    for (const type of GESTURES) window.removeEventListener(type, this.unlock, true);
    this.listeners.clear();
    void this.ctx?.close().catch(() => {});
    this.ctx = null;
    this.voice = null;
  }

  private open() {
    if (typeof AudioContext === 'undefined') return;
    this.ctx = new AudioContext();
    this.master = this.ctx.createGain();
    this.master.gain.value = this.volume;
    this.master.connect(this.ctx.destination);
    this.ctx.onstatechange = () => this.update();
    // O navegador só libera o áudio depois de um clique, toque ou tecla.
    for (const type of GESTURES) window.addEventListener(type, this.unlock, true);
  }

  private unlock = () => {
    if (this.wanted && this.ctx?.state !== 'running') void this.ctx?.resume().catch(() => {});
  };

  private async start(id: SoundId) {
    const { ctx, master } = this;
    if (!ctx || !master) return;
    let buffer: AudioBuffer;
    try {
      buffer = await this.load(ctx, id);
    } catch {
      this.buffers.delete(id);
      if (this.wanted === id) { this.failed = true; this.update(); }
      return;
    }
    // Enquanto baixava, o mapa pode ter mudado de som, ou outro pedido já ter começado este.
    if (this.destroyed || this.wanted !== id || this.voice) return;
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0, ctx.currentTime);
    gain.gain.linearRampToValueAtTime(1, ctx.currentTime + FADE_S);
    const source = ctx.createBufferSource();
    source.buffer = buffer;
    source.loop = true;
    source.loopStart = LOOP_START;
    source.loopEnd = LOOP_START + PERIOD;
    source.connect(gain).connect(master);
    source.start(0, LOOP_START + Math.random() * PERIOD);
    this.voice = { id, gain, source };
    this.update();
  }

  private load(ctx: AudioContext, id: SoundId) {
    let p = this.buffers.get(id);
    this.buffers.delete(id);
    p ??= fetch(FILES[`../../assets/sons/${id}.mp3`]).then(async (r) => {
      if (!r.ok) throw new Error(`Som ${id}: ${r.status}`);
      return ctx.decodeAudioData(await r.arrayBuffer());
    });
    this.buffers.set(id, p);
    for (const old of this.buffers.keys()) if (this.buffers.size > KEEP) this.buffers.delete(old);
    return p;
  }

  /** Some aos poucos com o som atual. Sem outro no lugar, o áudio dorme depois. */
  private release() {
    const { ctx, voice } = this;
    this.voice = null;
    if (!ctx || !voice) return;
    const now = ctx.currentTime;
    voice.gain.gain.cancelScheduledValues(now);
    voice.gain.gain.setTargetAtTime(0, now, FADE_S / 4);
    voice.source.stop(now + FADE_S * 1.5);
    if (!this.wanted) {
      this.sleepTimer = window.setTimeout(() => { if (!this.wanted) void this.ctx?.suspend().catch(() => {}); }, FADE_S * 1500 + 200);
    }
  }

  private update() {
    const next: AmbienceStatus = !this.wanted ? 'off'
      : this.failed || !this.ctx ? 'error'
      : this.ctx.state !== 'running' ? 'blocked'
      : this.voice ? 'playing' : 'loading';
    if (next === this.status) return;
    this.status = next;
    this.listeners.forEach((fn) => fn());
  }
}

const GESTURES = ['pointerdown', 'pointerup', 'keydown'] as const;
