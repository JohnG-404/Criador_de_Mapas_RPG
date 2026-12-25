import { useEffect, useRef, useState } from 'react';
import { isBaseSheet, MAX_FREE_SHEETS, MAX_SHEET_NAME, type Sheet, type SheetKind } from '../core/doc/layers';
import { LAYERS, type Editor, type EditorState } from '../editor/Editor';
import { UiIcon } from './icons';
import { MenuButton } from './shell/Menu';
import { EYE, EYE_OFF, LOCK, ToolIcon as Icon, UNLOCK } from './toolIcons';

const KIND_LABEL: Record<SheetKind, string> = { objects: 'objetos', terrain: 'terreno' };
const isKind = (id: string): id is SheetKind => id === 'objects' || id === 'terrain';

/**
 * Aba Camadas: mostrar, ocultar, travar e destravar. Em Objetos e Terreno dá
 * também para criar camadas, mudar a ordem e a opacidade.
 */
export function LayersPanel({ editor, state }: { editor: Editor; state: EditorState }) {
  return (
    <section className="panel-section" data-testid="layers-panel">
      <h3>Camadas</h3>
      <ul className="layers">
        {LAYERS.map((l) => (isKind(l.id)
          ? <SheetGroup key={l.id} editor={editor} state={state} kind={l.id} />
          : (
            <li key={l.id} className={state.layers[l.id].visible ? '' : 'hidden-layer'}>
              <span>{l.name}</span>
              <LayerToggles editor={editor} id={l.id} name={l.name} />
            </li>
          )))}
      </ul>
      <p className="help">Camada oculta some do mapa só para você. Camada travada não aceita edição. A opacidade vale também para os jogadores.</p>
    </section>
  );
}

function LayerToggles({ editor, id, name }: { editor: Editor; id: string; name: string }) {
  const ls = editor.layerState(id);
  return (
    <>
      <button
        aria-pressed={!ls.visible}
        aria-label={`${ls.visible ? 'Ocultar' : 'Mostrar'} ${name}`}
        title={ls.visible ? 'Ocultar' : 'Mostrar'}
        onClick={() => editor.setLayer(id, { visible: !ls.visible })}
      >
        <Icon d={ls.visible ? EYE : EYE_OFF} size={16} />
      </button>
      <button
        aria-pressed={ls.locked}
        aria-label={`${ls.locked ? 'Destravar' : 'Travar'} ${name}`}
        title={ls.locked ? 'Destravar' : 'Travar'}
        onClick={() => editor.setLayer(id, { locked: !ls.locked })}
      >
        <Icon d={ls.locked ? LOCK : UNLOCK} size={16} />
      </button>
    </>
  );
}

/** As camadas de um tipo, da de cima para a de baixo, com a opacidade da que está em uso. */
function SheetGroup({ editor, state, kind }: { editor: Editor; state: EditorState; kind: SheetKind }) {
  const [renaming, setRenaming] = useState<string | null>(null);
  const [confirming, setConfirming] = useState<string | null>(null);
  const { doc } = editor;
  useEffect(() => { setRenaming(null); setConfirming(null); }, [doc]);
  const sheets = [...doc.sheets.ofKind(kind)].reverse();
  const activeId = state.activeSheets[kind];
  const active = doc.sheets.get(activeId) ?? sheets[0];
  // O Terreno básico fica sempre no fundo.
  const lowest = kind === 'terrain' ? sheets.length - 2 : sheets.length - 1;
  const remove = (s: Sheet) => { if (editor.sheetContent(s.id)) setConfirming(s.id); else editor.removeSheet(s.id); };

  return (
    <li className="layer-group" data-testid={`sheets-${kind}`}>
      <ul aria-label={`Camadas de ${KIND_LABEL[kind]}`}>
        {sheets.map((s, i) => {
          const base = isBaseSheet(s.id);
          const { visible, locked } = editor.layerState(s.id);
          return (
            <li key={s.id} className={visible ? '' : 'hidden-layer'}>
              {renaming === s.id ? (
                <SheetName initial={s.name} onDone={(name) => { if (name !== null) editor.renameSheet(s.id, name); setRenaming(null); }} />
              ) : (
                <button
                  className="layer-pick"
                  aria-current={s.id === active.id ? 'true' : undefined}
                  disabled={sheets.length === 1}
                  onClick={() => editor.setActiveSheet(s.id)}
                  onDoubleClick={() => { if (!base) setRenaming(s.id); }}
                  title={sheets.length === 1 ? undefined : base ? 'Trabalhar nesta camada' : 'Trabalhar nesta camada (duplo clique renomeia)'}
                >
                  <span>{s.name}</span>
                  {sheets.length > 1 && s.id === active.id && <small>em uso</small>}
                </button>
              )}
              <LayerToggles editor={editor} id={s.id} name={s.name} />
              {sheets.length > 1 && (base && kind === 'terrain' ? <span className="layer-spacer" /> : (
                <MenuButton
                  className="icon-btn"
                  label={`Ações da camada ${s.name}`}
                  title="Mais ações"
                  align="end"
                  items={[
                    { id: 'up', label: 'Mover para cima', icon: 'chevronUp', disabled: i === 0, onSelect: () => editor.moveSheet(s.id, 1) },
                    { id: 'down', label: 'Mover para baixo', icon: 'chevronDown', disabled: i >= lowest, onSelect: () => editor.moveSheet(s.id, -1) },
                    ...(base ? [] : [
                      { id: 'rename', label: 'Renomear', icon: 'quill' as const, separatorBefore: true, onSelect: () => setRenaming(s.id) },
                      { id: 'del', label: 'Apagar', icon: 'close' as const, danger: true, disabled: locked, title: locked ? 'Destrave a camada para apagar' : undefined, onSelect: () => remove(s) },
                    ]),
                  ]}
                >
                  <UiIcon name="more" />
                </MenuButton>
              ))}
              {confirming === s.id && (
                <div className="confirm-row" role="group" aria-label={`Apagar ${s.name}`}>
                  <span>Apagar <b>{s.name}</b> com {kind === 'terrain' ? 'o terreno pintado nela' : objectCount(editor.sheetContent(s.id))}?</span>
                  <button className="danger" autoFocus onClick={() => { setConfirming(null); editor.removeSheet(s.id); }}>Confirmar: apagar</button>
                  <button onClick={() => setConfirming(null)}>Cancelar</button>
                </div>
              )}
            </li>
          );
        })}
      </ul>
      <Opacity key={active.id} editor={editor} sheet={active} />
      <button
        className="add-map"
        disabled={!editor.canAddSheet}
        title={editor.canAddSheet ? undefined : `Cada mapa aceita até ${MAX_FREE_SHEETS} camadas novas`}
        onClick={() => setRenaming(editor.addSheet(kind))}
      >
        <UiIcon name="plus" />Nova camada de {KIND_LABEL[kind]}
      </button>
    </li>
  );
}

const objectCount = (n: number) => `${n} ${n === 1 ? 'objeto' : 'objetos'}`;

/** O mapa muda durante o arrasto; o desfazer guarda um passo só, ao soltar. */
function Opacity({ editor, sheet }: { editor: Editor; sheet: Sheet }) {
  const [value, setValue] = useState(sheet.opacity);
  const slider = useRef<HTMLInputElement>(null);
  const before = useRef<readonly Sheet[] | null>(null);
  useEffect(() => { setValue(sheet.opacity); }, [sheet.opacity]);
  const { doc } = editor;
  useEffect(() => {
    const el = slider.current;
    if (!el) return;
    // O "change" nativo só vem ao soltar (o onChange do React vem a cada movimento).
    const done = () => {
      // Se o mapa foi trocado no meio do arrasto, não há mais histórico para ele.
      if (before.current && editor.doc === doc) editor.commitSheets(before.current);
      before.current = null;
    };
    el.addEventListener('change', done);
    return () => { el.removeEventListener('change', done); done(); };
  }, [editor, doc]);
  return (
    <label className="slider">
      <span>Opacidade de {sheet.name} <output>{Math.round(value * 100)}%</output></span>
      <input
        ref={slider}
        type="range"
        min={0}
        max={100}
        step={5}
        value={Math.round(value * 100)}
        aria-label={`Opacidade de ${sheet.name}`}
        onChange={(e) => {
          const v = Number(e.target.value) / 100;
          before.current ??= editor.doc.sheets.all();
          setValue(v);
          editor.previewOpacity(sheet.id, v);
        }}
      />
    </label>
  );
}

function SheetName({ initial, onDone }: { initial: string; onDone: (name: string | null) => void }) {
  const [name, setName] = useState(initial);
  const done = useRef(false);
  const finish = (v: string | null) => { if (done.current) return; done.current = true; onDone(v); };
  return (
    <input
      className="text-input"
      aria-label="Nome da camada"
      autoFocus
      value={name}
      maxLength={MAX_SHEET_NAME}
      onFocus={(e) => e.target.select()}
      onChange={(e) => setName(e.target.value)}
      onBlur={() => finish(name)}
      onKeyDown={(e) => {
        if (e.key === 'Enter') finish(name);
        else if (e.key === 'Escape') { e.stopPropagation(); finish(null); }
      }}
    />
  );
}

/** Nas ferramentas de terreno e de objeto: em que camada elas trabalham. Só aparece quando há mais de uma. */
export function ActiveSheetPicker({ editor, state, kind }: { editor: Editor; state: EditorState; kind: SheetKind }) {
  const sheets = [...editor.doc.sheets.ofKind(kind)].reverse();
  if (sheets.length < 2) return null;
  const id = state.activeSheets[kind];
  const { visible, locked } = editor.layerState(id);
  return (
    <section>
      <label>
        <span className="field-label">Camada em uso</span>
        <select className="text-input" value={id} onChange={(e) => editor.setActiveSheet(e.target.value)}>
          {sheets.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
        </select>
      </label>
      {(!visible || locked) && <p className="help">Esta camada está {visible ? 'travada' : 'oculta'}: mude na aba Camadas para editar.</p>}
    </section>
  );
}

/** Leva os objetos selecionados para outra camada. Sem `current`, os objetos podem estar em várias. */
export function MoveToSheet({ editor, current }: { editor: Editor; current: string | null }) {
  const sheets = [...editor.doc.sheets.ofKind('objects')].reverse();
  if (sheets.length < 2) return null;
  return (
    <label>
      <span className="field-label">{current ? 'Camada' : 'Mover os objetos para a camada'}</span>
      <select className="text-input" value={current ?? ''} onChange={(e) => editor.moveSelectionToSheet(e.target.value)}>
        {!current && <option value="" disabled>Escolher…</option>}
        {sheets.map((s) => {
          const { visible, locked } = editor.layerState(s.id);
          return <option key={s.id} value={s.id} disabled={!visible || locked}>{s.name}{!visible ? ' (oculta)' : locked ? ' (travada)' : ''}</option>;
        })}
      </select>
    </label>
  );
}
