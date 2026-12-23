import { useEffect, useRef, useState, type RefObject } from 'react';
import type { Editor, EditorState } from '../../editor/Editor';
import type { MapView } from '../../render/MapView';

/**
 * Miniaturas dos mapas da campanha. Só o mapa aberto pode ser desenhado, então
 * cada mapa ganha a sua quando é aberto e ela se atualiza um pouco depois de cada edição.
 */
export function useMapThumbs(view: RefObject<MapView | null>, editor: Editor, state: EditorState) {
  const [thumbs, setThumbs] = useState<Record<string, string>>({});
  const docId = editor.doc.id;
  const first = useRef(true);

  useEffect(() => {
    const delay = first.current ? 1200 : 1500;
    first.current = false;
    const t = window.setTimeout(function draw() {
      if (editor.isStroking) { window.setTimeout(draw, 800); return; }
      const v = view.current;
      const url = v?.renderThumbnail(160);
      if (!url || editor.doc.id !== docId) return;
      setThumbs((all) => (all[docId] === url ? all : { ...all, [docId]: url }));
    }, delay);
    return () => window.clearTimeout(t);
  }, [view, editor, docId, state.docVersion]);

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
