import { clampVolume } from '../core/doc/sound';

/** Quem toca: o editor, a janela dos jogadores neste computador ou um jogador da sala online. */
export type SoundRole = 'mestre' | 'janela' | 'sala';

/** Som neste aparelho. Não muda o mapa nem o que os outros ouvem. */
export interface SoundPrefs { on: boolean; volume: number }

/**
 * A janela dos jogadores começa muda: ela fica no mesmo computador do editor,
 * e os dois tocando juntos dobrariam o som.
 */
export const defaultPrefs = (role: SoundRole): SoundPrefs => ({ on: role !== 'janela', volume: 100 });

const key = (role: SoundRole) => `atlas-board:som:${role}`;

export function parsePrefs(text: string | null, role: SoundRole): SoundPrefs {
  const base = defaultPrefs(role);
  try {
    const r = JSON.parse(text ?? 'null') as Partial<SoundPrefs> | null;
    return { on: typeof r?.on === 'boolean' ? r.on : base.on, volume: clampVolume(r?.volume, base.volume) };
  } catch {
    return base;
  }
}

export function loadPrefs(role: SoundRole): SoundPrefs {
  try { return parsePrefs(localStorage.getItem(key(role)), role); } catch { return defaultPrefs(role); }
}

export function savePrefs(role: SoundRole, prefs: SoundPrefs) {
  try { localStorage.setItem(key(role), JSON.stringify(prefs)); } catch { /* Vale só nesta sessão. */ }
}
