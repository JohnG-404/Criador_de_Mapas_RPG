import type { Command } from '../history/History';

/** Som ambiente do mapa: toca em volta no editor e nas telas dos jogadores (ver src/audio). */

/** O id é também o nome do arquivo em assets/sons. */
export const SOUNDS = [
  { id: 'chuva', name: 'Chuva' },
  { id: 'tempestade', name: 'Tempestade' },
  { id: 'vento', name: 'Vento' },
  { id: 'floresta', name: 'Floresta' },
  { id: 'noite', name: 'Noite' },
  { id: 'rio', name: 'Rio' },
  { id: 'mar', name: 'Mar' },
  { id: 'caverna', name: 'Caverna' },
  { id: 'fogueira', name: 'Fogueira' },
  { id: 'taverna', name: 'Taverna' },
] as const;

export type SoundId = (typeof SOUNDS)[number]['id'];

export interface MapSound {
  /** null = mapa em silêncio. */
  id: SoundId | null;
  /** 0 a 100. */
  volume: number;
}

export const NO_SOUND: Readonly<MapSound> = { id: null, volume: 60 };

export function clampVolume(v: unknown, fallback: number) {
  return typeof v === 'number' && Number.isFinite(v) ? Math.min(100, Math.max(0, Math.round(v))) : fallback;
}

/** Som vindo de um arquivo ou da rede. Um som que esta versão não conhece vira silêncio. */
export function cleanSound(raw: unknown): MapSound {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  return {
    id: SOUNDS.find((s) => s.id === r.id)?.id ?? null,
    volume: clampVolume(r.volume, NO_SOUND.volume),
  };
}

export const sameSound = (a: MapSound, b: MapSound) => a.id === b.id && a.volume === b.volume;

/** Guarda o som do documento e avisa quem toca. */
export class SoundStore {
  private value: MapSound = { ...NO_SOUND };
  private listeners = new Set<() => void>();
  get(): MapSound { return this.value; }
  set(v: MapSound) {
    this.value = v;
    this.listeners.forEach((fn) => fn());
  }
  onChange(fn: () => void) {
    this.listeners.add(fn);
    return () => { this.listeners.delete(fn); };
  }
}

export class SoundCommand implements Command {
  readonly label = 'Som do mapa';
  constructor(private store: SoundStore, private before: MapSound, private after: MapSound) {}
  apply() { this.store.set(this.after); }
  revert() { this.store.set(this.before); }
  isEmpty() { return sameSound(this.before, this.after); }
}
