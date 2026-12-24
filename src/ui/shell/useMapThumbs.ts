import { useEffect, useState, type RefObject } from 'react';
import type { Editor, EditorState } from '../../editor/Editor';
import type { MapView } from '../../render/MapView';

/**
 * Miniaturas dos mapas da campanha. Só o mapa aberto pode ser desenhado, então
 * cada mapa ganha a sua quando é aberto e ela se atualiza um pouco depois de cada edição.
 */
export function useMapThumbs(view: RefObject<MapView | null>, editor: Editor, state: EditorState) {
  const [thumbs, setThumbs] = useState<Record<string, string>>({});

  // Edições não mudam docVersion (só trocar de mapa muda), então quem avisa é onDocChange.
  useEffect(() => {
    let timer = 0;
    const draw = () => {
      if (editor.isStroking) { timer = window.setTimeout(draw, 800); return; }
      const { id } = editor.doc;
      const url = view.current?.renderThumbnail(160);
      if (url) setThumbs((all) => (all[id] === url ? all : { ...all, [id]: url }));
    };
    const schedule = (delay: number) => {
      window.clearTimeout(timer);
      timer = window.setTimeout(draw, delay);
    };
    schedule(1200);
    const off = editor.onDocChange(() => schedule(1500));
    return () => { off(); window.clearTimeout(timer); };
  }, [view, editor]);

  // Mapas que saíram da campanha (ou campanha nova) não guardam miniatura velha.
  useEffect(() => {
    const ids = new Set(editor.maps.map((m) => m.id));
    setThumbs((all) => {
      const keep = Object.entries(all).filter(([id]) => ids.has(id));
      return keep.length === Object.keys(all).length ? all : Object.fromEntries(keep);
    });
  }, [editor, state.campaignVersion]);

  return thumbs;
}
