import { useCallback, useEffect, useState, useSyncExternalStore } from 'react';
import type { MapSound } from '../core/doc/sound';
import type { Editor } from '../editor/Editor';
import { AmbiencePlayer, type AmbienceStatus } from './ambience';
import { loadPrefs, savePrefs, type SoundPrefs, type SoundRole } from './prefs';

export interface Ambience {
  sound: MapSound;
  prefs: SoundPrefs;
  setPrefs: (patch: Partial<SoundPrefs>) => void;
  status: AmbienceStatus;
}

/** Toca o som do mapa aberto neste editor (`active` = false: nada toca). */
export function useAmbience(editor: Editor, role: SoundRole, active = true): Ambience {
  const [player, setPlayer] = useState<AmbiencePlayer | null>(null);
  const [prefs, set] = useState(() => loadPrefs(role));
  const doc = useSyncExternalStore(editor.subscribe, () => editor.doc);
  const sound = useSyncExternalStore(
    useCallback((fn: () => void) => doc.sound.onChange(fn), [doc]),
    () => doc.sound.get(),
  );
  const status = useSyncExternalStore(player?.subscribe ?? noSubscribe, player?.getStatus ?? off);
  useEffect(() => {
    const p = new AmbiencePlayer();
    setPlayer(p);
    return () => p.destroy();
  }, []);
  useEffect(() => {
    player?.play(active && prefs.on ? sound : { ...sound, id: null }, prefs.volume);
  }, [player, sound, prefs, active]);
  const setPrefs = useCallback((patch: Partial<SoundPrefs>) => {
    set((p) => { const next = { ...p, ...patch }; savePrefs(role, next); return next; });
  }, [role]);
  return { sound, prefs, setPrefs, status };
}

const noSubscribe = () => () => {};
const off = (): AmbienceStatus => 'off';
