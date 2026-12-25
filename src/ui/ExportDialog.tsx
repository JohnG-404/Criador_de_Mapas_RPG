import { useEffect, useMemo, useRef, useState } from 'react';
import { mapGlows } from '../core/doc/effects';
import { FOG_HIDDEN, type MapDocument } from '../core/doc/MapDocument';
import { exportFrame, wholeMap, type ExportFrame } from '../core/export/area';
import type { Rect } from '../core/grid/GridSystem';
import type { MapView } from '../render/MapView';
import { canSaveWebp, exportImageFile, exportPdfFile, exportUvttFile, imageSize, printPageCount, type ImageFormat } from './exporters';

type Kind = 'image' | 'uvtt' | 'pdf';
type Area = 'all' | 'selection' | 'screen';

interface Props {
  view: MapView;
  doc: MapDocument;
  showGrid: boolean;
  /** Retângulo da seleção em área, se houver uma. */
  selection: Rect | null;
  onDone: (message: string, error?: boolean) => void;
  onCancel: () => void;
}

const CELL_SIZES = [
  { mm: 25.4, label: '1 polegada (miniaturas)' },
  { mm: 20, label: '2 cm' },
  { mm: 15, label: '1,5 cm' },
];

export function ExportDialog({ view, doc, showGrid, selection, onDone, onCancel }: Props) {
  const [kind, setKind] = useState<Kind>('image');
  const [format, setFormat] = useState<ImageFormat>('png');
  const [area, setArea] = useState<Area>('all');
  const [players, setPlayers] = useState(false);
  const [tokens, setTokens] = useState(true);
  const [grid, setGrid] = useState(showGrid);
  const [light, setLight] = useState(false);
  const [effects, setEffects] = useState(false);
  const [cellMm, setCellMm] = useState(25.4);
  const [busy, setBusy] = useState<string | null>(null);
  const ref = useRef<HTMLDialogElement>(null);
  const { rain, mist } = doc.weather.get();
  const hasEffects = rain > 0 || mist > 0 || mapGlows(doc).length > 0;
  const hex = doc.grid.kind === 'hex';
  const [webp] = useState(canSaveWebp);
  const frames = useMemo<Record<Area, ExportFrame | null>>(() => ({
    all: wholeMap(doc.grid),
    selection: selection && exportFrame(doc.grid, selection),
    screen: exportFrame(doc.grid, view.visibleRect()),
  }), [doc, selection, view]);
  const frame = frames[area] ?? frames.all!;
  const size = imageSize(doc, frame);
  const hasFog = useMemo(() => doc.fog.toArray().includes(FOG_HIDDEN), [doc]);
  const dark = doc.ambient.get() !== 'claro';

  useEffect(() => {
    const d = ref.current!;
    if (!d.open) d.showModal();
    const onCancelEvt = (e: Event) => { e.preventDefault(); if (!busy) onCancel(); };
    d.addEventListener('cancel', onCancelEvt);
    return () => d.removeEventListener('cancel', onCancelEvt);
  }, [onCancel, busy]);

  const run = async () => {
    setBusy('Gerando…');
    try {
      let ok = false;
      const opts = { frame, grid, light, effects, players, tokens: !players || tokens };
      if (kind === 'image') ok = await exportImageFile(view, doc, format, opts);
      else if (kind === 'uvtt') ok = await exportUvttFile(view, doc);
      else ok = await exportPdfFile(view, doc, { ...opts, cellMm, onProgress: (d, t) => setBusy(`Gerando folha ${d} de ${t}…`) });
      if (ok) onDone(kind === 'image' ? 'Imagem exportada' : kind === 'uvtt' ? 'Arquivo para mesa virtual exportado' : 'PDF para impressão exportado');
      else onCancel();
    } catch {
      onDone('Não foi possível exportar.', true);
    }
  };

  const options: { kind: Kind; name: string; description: string }[] = [
    { kind: 'image', name: 'Imagem', description: 'PNG, WebP ou JPEG, para mandar no grupo ou usar em outro programa.' },
    {
      kind: 'uvtt',
      name: 'Mesa virtual (.dd2vtt)',
      description: hex
        ? 'Formato Universal VTT. Mesas virtuais esperam grid quadrado: a imagem vai certa, mas o grid delas não vai casar com os hexágonos.'
        : 'Formato Universal VTT com paredes, portas e luzes. Abre no Foundry, Roll20, Owlbear Rodeo, Fantasy Grounds e outros.',
    },
    { kind: 'pdf', name: 'PDF para imprimir', description: 'Em escala real, dividido em folhas A4, para jogar com miniaturas sobre o papel.' },
  ];

  return (
    <dialog ref={ref} className="dialog" aria-labelledby="export-title">
      <form method="dialog" onSubmit={(e) => { e.preventDefault(); if (!busy) void run(); }}>
        <h2 id="export-title">Exportar mapa</h2>
        <div className="gen-kinds" role="radiogroup" aria-label="Formato">
          {options.map((o) => (
            <label key={o.kind} className={`gen-kind${kind === o.kind ? ' active' : ''}`}>
              <input type="radio" name="export-kind" checked={kind === o.kind} onChange={() => setKind(o.kind)} />
              <strong>{o.name}</strong>
              <span>{o.description}</span>
            </label>
          ))}
        </div>
        {kind !== 'uvtt' && (
          <>
            <fieldset className="segmented-radio">
              <legend>Versão</legend>
              <label className={players ? undefined : 'active'}>
                <input type="radio" name="export-version" checked={!players} onChange={() => setPlayers(false)} /> Completa
              </label>
              <label className={players ? 'active' : undefined}>
                <input type="radio" name="export-version" checked={players} onChange={() => setPlayers(true)} /> Para os jogadores
              </label>
            </fieldset>
            <small>
              {players
                ? `Sai o que os jogadores veem: com a névoa${dark ? ' e a escuridão' : ''}, sem notas, passagens nem inimigos escondidos.`
                : 'Sem névoa, notas nem passagens. O que está oculto na aba Camadas não sai.'}
            </small>
            {players && !hasFog && <p className="warn">Este mapa não tem névoa: os jogadores vão ver tudo{dark ? ' o que estiver iluminado' : ''}.</p>}
            <label>
              Área
              <select aria-label="Área a exportar" value={area} onChange={(e) => setArea(e.target.value as Area)}>
                <option value="all">Mapa inteiro ({cells(frames.all!)})</option>
                {frames.selection && <option value="selection">Só a seleção ({cells(frames.selection)})</option>}
                {frames.screen && <option value="screen">Só o que está na tela ({cells(frames.screen)})</option>}
              </select>
              {!frames.selection && <small>Para exportar um pedaço exato, arraste uma caixa no mapa com Selecionar antes de abrir esta janela.</small>}
            </label>
          </>
        )}
        {kind === 'image' && (
          <label>
            Formato
            <select aria-label="Formato da imagem" value={format} onChange={(e) => setFormat(e.target.value as ImageFormat)}>
              <option value="png">PNG (qualidade máxima, arquivo grande)</option>
              {webp && <option value="webp">WebP (arquivo bem menor)</option>}
              <option value="jpeg">JPEG (arquivo bem menor, abre em qualquer lugar)</option>
            </select>
            <small>{size.width} × {size.height} pixels</small>
          </label>
        )}
        {kind !== 'uvtt' && (
          <label className="radio">
            <input type="checkbox" checked={grid} onChange={(e) => setGrid(e.target.checked)} /> Incluir o grid
          </label>
        )}
        {kind !== 'uvtt' && players && (
          <label className="radio">
            <input type="checkbox" checked={tokens} onChange={(e) => setTokens(e.target.checked)} /> Incluir os tokens que eles veem
          </label>
        )}
        {kind !== 'uvtt' && dark && !players && (
          <label className="radio">
            <input type="checkbox" checked={light} onChange={(e) => setLight(e.target.checked)} /> Incluir luz e escuridão
          </label>
        )}
        {kind !== 'uvtt' && hasEffects && (
          <label className="radio">
            <input type="checkbox" checked={effects} onChange={(e) => setEffects(e.target.checked)} /> Incluir chuva, névoa no ar e brilhos (parados)
          </label>
        )}
        {kind === 'pdf' && (
          <label>
            Tamanho de cada célula no papel
            <select value={cellMm} onChange={(e) => setCellMm(Number(e.target.value))}>
              {CELL_SIZES.map((c) => <option key={c.mm} value={c.mm}>{c.label}</option>)}
            </select>
            <small>{printPageCount(doc, frame, cellMm)} {printPageCount(doc, frame, cellMm) === 1 ? 'folha' : 'folhas'} A4. Imprima em "tamanho real" (100%), sem ajustar à página.</small>
          </label>
        )}
        <div className="actions">
          {busy && <span className="busy" role="status">{busy}</span>}
          <button type="button" onClick={onCancel} disabled={!!busy}>Cancelar</button>
          <button type="submit" className="primary" disabled={!!busy}>Exportar</button>
        </div>
      </form>
    </dialog>
  );
}

const cells = (f: ExportFrame) => `${f.cols} × ${f.rows} células`;
