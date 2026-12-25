import { useEffect, useRef, useState } from 'react';
import type { Editor } from '../editor/Editor';
import type { MapView } from '../render/MapView';
import type { View3D } from '../render3d/View3D';
import { loadMiniStyle, saveMiniStyle, type MiniStyle } from '../render3d/miniModels';
import type { AreaMark } from '../render3d/overlays3d';
import { theme } from '../render/theme';
import { playerColor } from '../table/rolls';
import { WALL_HEIGHTS, type WallHeight } from '../render3d/sceneData';

const HEIGHT_LABELS: Record<WallHeight, string> = { baixa: 'Baixa', media: 'Média', alta: 'Alta' };
const MINI_LABELS: Record<MiniStyle, string> = { corpo: 'Com corpo', peao: 'Peão' };

/** As áreas de efeito que o mestre vê neste mapa: a da régua dele e as dos jogadores. */
function areasOnMap(editor: Editor): AreaMark[] {
  const { ruler } = editor.overlay;
  const own: AreaMark[] = ruler?.shape ? [{ shape: ruler.shape, a: ruler.a, b: ruler.b, color: `#${theme.hoverFill.toString(16)}`, ink: '#1b1e26' }] : [];
  return own.concat(editor.marks.flatMap(({ shape, map, a, b, name }) =>
    (shape && map === editor.doc.id ? [{ shape, a, b, name, color: playerColor(name, 'jogador'), ink: '#ffffff' }] : [])));
}

/** Vista 3D por cima da área do mapa. O three.js só é baixado quando ela abre. */
export function View3DPanel({ editor, view, showGrid, showEffects, showLabels, showTokens, docVersion, onClose }: {
  editor: Editor;
  view: MapView;
  showGrid: boolean;
  showEffects: boolean;
  showLabels: boolean;
  showTokens: boolean;
  docVersion: number;
  onClose: () => void;
}) {
  const host = useRef<HTMLDivElement>(null);
  const v3d = useRef<View3D | null>(null);
  const [wallHeight, setWallHeight] = useState<WallHeight>('media');
  const [minis, setMinis] = useState<MiniStyle>(loadMiniStyle);
  const [status, setStatus] = useState<'loading' | 'ready' | 'error'>('loading');
  const grid = useRef(showGrid);
  grid.current = showGrid;
  const effects = useRef(showEffects);
  effects.current = showEffects;

  const layers = useRef({ showLabels, showTokens });
  layers.current = { showLabels, showTokens };

  useEffect(() => {
    let alive = true;
    import('../render3d/View3D')
      .then(({ View3D }) => {
        if (!alive || !host.current) return;
        try {
          v3d.current = new View3D(host.current, editor.doc, {
            ground: () => view.renderGround(grid.current),
            lightmap: (doc) => view.renderLightmap(doc),
            wallHeight,
            minis,
            effects: effects.current,
            ...layers.current,
            areas: areasOnMap(editor),
            onReady: () => setStatus('ready'),
          });
          (window as unknown as { atlas: Record<string, unknown> }).atlas.view3d = v3d.current;
        } catch {
          setStatus('error');
        }
      })
      .catch(() => alive && setStatus('error'));
    return () => {
      alive = false;
      v3d.current?.destroy();
      v3d.current = null;
    };
    // Cria uma vez; as mudanças chegam pelos efeitos abaixo.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => { v3d.current?.setDoc(editor.doc); }, [editor, docVersion]);
  useEffect(() => { v3d.current?.setWallHeight(wallHeight); }, [wallHeight]);
  useEffect(() => { v3d.current?.setMinis(minis); saveMiniStyle(minis); }, [minis]);
  useEffect(() => { v3d.current?.refreshGround(); }, [showGrid]);
  useEffect(() => { v3d.current?.setEffects(showEffects); }, [showEffects]);

  useEffect(() => { v3d.current?.setVisible(showLabels, showTokens); }, [showLabels, showTokens]);
  useEffect(() => {
    // A régua do mestre e as áreas dos jogadores mudam ao vivo, com a vista aberta.
    let key = '';
    const sync = () => {
      const areas = areasOnMap(editor);
      const next = JSON.stringify(areas);
      if (next === key) return;
      key = next;
      v3d.current?.setAreas(areas);
    };
    sync();
    return editor.onOverlay(sync);
  }, [editor, docVersion]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  return (
    <div className="view3d" data-testid="view-3d">
      <div className="view3d-host" ref={host} />
      <div className="view3d-bar">
        <div className="view3d-heights" role="radiogroup" aria-label="Altura das paredes">
          <span>Paredes</span>
          {(Object.keys(WALL_HEIGHTS) as WallHeight[]).map((k) => (
            <button key={k} role="radio" aria-checked={wallHeight === k} className={wallHeight === k ? 'active' : ''} onClick={() => setWallHeight(k)}>
              {HEIGHT_LABELS[k]}
            </button>
          ))}
        </div>
        <div className="view3d-heights" role="radiogroup" aria-label="Miniaturas">
          <span>Miniaturas</span>
          {(Object.keys(MINI_LABELS) as MiniStyle[]).map((k) => (
            <button key={k} role="radio" aria-checked={minis === k} className={minis === k ? 'active' : ''} onClick={() => setMinis(k)}>
              {MINI_LABELS[k]}
            </button>
          ))}
        </div>
        <button onClick={() => v3d.current?.resetCamera()}>Recentrar</button>
        <button className="primary" onClick={onClose}>Voltar ao 2D</button>
      </div>
      <p className="view3d-help">Arraste para girar · botão direito move · roda aproxima. A edição continua no 2D.</p>
      {status === 'loading' && <div className="view3d-status">Montando a cena 3D…</div>}
      {status === 'error' && <div className="view3d-status" role="alert">Não foi possível abrir a vista 3D neste navegador (WebGL indisponível).</div>}
    </div>
  );
}
