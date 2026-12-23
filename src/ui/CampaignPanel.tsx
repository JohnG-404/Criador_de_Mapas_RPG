import { useEffect, useRef, useState } from 'react';
import type { Editor, EditorState } from '../editor/Editor';
import { NewMapDialog } from './NewMapDialog';
import { UiIcon } from './icons';
import { MenuButton } from './shell/Menu';
import { MapThumb } from './shell/MapThumb';

const NEW_MAP = '__novo__';

/**
 * Aba Campanha: onde o mestre e os jogadores estão, os mapas da campanha
 * (abrir, criar, renomear, duplicar, reordenar, apagar) e as passagens do mapa aberto.
 */
export function MapsPanel({ editor, state, thumbs, onFocusPoint }: {
  editor: Editor;
  state: EditorState;
  thumbs: Record<string, string>;
  /** Centraliza o mapa num ponto (passagem escolhida na lista). */
  onFocusPoint?: (p: { x: number; y: number }) => void;
}) {
  const [adding, setAdding] = useState(false);
  const [renaming, setRenaming] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<string | null>(null);
  const doc = editor.doc;
  const maps = editor.maps;
  const playerDoc = editor.playerDoc;
  void state.campaignVersion;
  void state.docVersion;
  useEffect(() => { setConfirmDelete(null); setRenaming(null); }, [doc, state.campaignVersion]);
  const links = doc.links.all();

  return (
    <>
      <section className="panel-section" data-testid="maps-panel" aria-labelledby="maps-title">
        <div className={`campaign-status${doc === playerDoc ? '' : ' apart'}`}>
          <div><span>Você está em</span><b>{doc.options.name}</b></div>
          {doc === playerDoc ? (
            <div><span>Os jogadores veem</span><span className="chip chip-players">este mapa</span></div>
          ) : (
            <>
              <p className="help">Os jogadores estão em <strong>{playerDoc.options.name}</strong>. Este mapa só você vê.</p>
              <button className="primary" onClick={() => editor.showMapToPlayers()}>Levar os jogadores para este mapa</button>
            </>
          )}
        </div>
        <h3 id="maps-title">Mapas da campanha</h3>
        <ul className="map-cards" role="list">
          {maps.map((m, i) => (
            <li key={m.id} className={`map-card${m === doc ? ' current' : ''}`}>
              {renaming === m.id ? (
                <RenameField
                  initial={m.options.name}
                  onDone={(name) => { if (name !== null) editor.renameMap(m.id, name); setRenaming(null); }}
                />
              ) : (
                <button
                  className="map-card-main"
                  aria-current={m === doc ? 'true' : undefined}
                  onClick={() => editor.switchMap(m.id)}
                  onDoubleClick={() => setRenaming(m.id)}
                  title={m === doc ? 'Mapa aberto (duplo clique renomeia)' : 'Abrir este mapa (só para você; os jogadores continuam onde estão)'}
                >
                  <MapThumb src={thumbs[m.id]} />
                  <span className="map-card-text">
                    <b className="map-name">{m.options.name}</b>
                    <small>{m.options.gridKind === 'hex' ? 'hex ' : ''}{m.options.cols}×{m.options.rows} · {plural(m.links.size, 'passagem', 'passagens')}</small>
                    {m === playerDoc && <span className="players-here" title="Os jogadores estão vendo este mapa"><UiIcon name="players" size={12} />jogadores aqui</span>}
                  </span>
                </button>
              )}
              <MenuButton
                className="icon-btn"
                label={`Ações de ${m.options.name}`}
                title="Mais ações"
                align="end"
                items={[
                  { id: 'open', label: 'Abrir', icon: 'maps', disabled: m === doc, onSelect: () => editor.switchMap(m.id) },
                  { id: 'players', label: 'Levar os jogadores para cá', icon: 'players', disabled: m === playerDoc, onSelect: () => { editor.switchMap(m.id); editor.showMapToPlayers(m.id); } },
                  { id: 'rename', label: 'Renomear', icon: 'quill', separatorBefore: true, onSelect: () => setRenaming(m.id) },
                  { id: 'dup', label: 'Duplicar', icon: 'scroll', onSelect: () => editor.duplicateMap(m.id) },
                  { id: 'up', label: 'Mover para cima', icon: 'chevronUp', disabled: i === 0, onSelect: () => editor.moveMap(m.id, -1) },
                  { id: 'down', label: 'Mover para baixo', icon: 'chevronDown', disabled: i === maps.length - 1, onSelect: () => editor.moveMap(m.id, 1) },
                  { id: 'del', label: 'Apagar…', icon: 'close', danger: true, separatorBefore: true, disabled: maps.length < 2, title: maps.length < 2 ? 'A campanha precisa de pelo menos um mapa' : undefined, onSelect: () => setConfirmDelete(m.id) },
                ]}
              >
                <UiIcon name="more" />
              </MenuButton>
              {confirmDelete === m.id && (
                <div className="confirm-row" role="group" aria-label={`Apagar ${m.options.name}`}>
                  <span>Apagar <b>{m.options.name}</b>? As passagens para ele ficam sem destino.</span>
                  <button className="danger" autoFocus onClick={() => { setConfirmDelete(null); editor.removeMap(m.id); }}>Confirmar: apagar</button>
                  <button onClick={() => setConfirmDelete(null)}>Cancelar</button>
                </div>
              )}
            </li>
          ))}
        </ul>
        <button className="add-map" onClick={() => setAdding(true)} title="Cria outro mapa nesta campanha (os mapas atuais continuam)">
          <UiIcon name="plus" />Adicionar mapa
        </button>
        {maps.length === 1 && (
          <p className="help">Só um mapa por enquanto. Crie outro e ligue os dois com a ferramenta Passagem (<kbd>P</kbd>): escadas, portas, portais.</p>
        )}
        {adding && (
          <NewMapDialog
            title="Novo mapa na campanha"
            warning={null}
            defaultName={`Mapa ${maps.length + 1}`}
            onCancel={() => setAdding(false)}
            onCreate={(o) => { setAdding(false); editor.addMap(o); }}
          />
        )}
      </section>
      <section className="panel-section" data-testid="links-list" aria-labelledby="links-title">
        <h3 id="links-title">Passagens neste mapa</h3>
        {links.length ? (
          <ul className="link-list">
            {links.map((l) => {
              const target = l.target ? editor.findMap(l.target) : undefined;
              return (
                <li key={l.id}>
                  <button
                    onClick={() => { editor.selectLink(l.id); onFocusPoint?.(l); }}
                    title="Mostrar e selecionar esta passagem no mapa"
                  >
                    <UiIcon name="passage" size={15} />
                    <span className="link-name">{l.label || 'Passagem sem nome'}</span>
                    {target
                      ? <small>→ {target.options.name}</small>
                      : <small className="warn-text"><span aria-hidden="true">⚠ </span>sem destino</small>}
                  </button>
                </li>
              );
            })}
          </ul>
        ) : (
          <p className="help">Nenhuma passagem neste mapa. Use a ferramenta Passagem (<kbd>P</kbd>) para ligar a outro mapa.</p>
        )}
      </section>
    </>
  );
}

function RenameField({ initial, onDone }: { initial: string; onDone: (name: string | null) => void }) {
  const [name, setName] = useState(initial);
  const done = useRef(false);
  const finish = (v: string | null) => { if (done.current) return; done.current = true; onDone(v); };
  return (
    <input
      className="text-input map-rename-input"
      aria-label="Nome do mapa"
      autoFocus
      value={name}
      maxLength={80}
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

function plural(n: number, one: string, many: string) {
  return `${n} ${n === 1 ? one : many}`;
}

/** Passagem selecionada: nome, destino e atravessar. */
export function LinkPanel({ editor, state }: { editor: Editor; state: EditorState }) {
  const link = editor.selectedLink()!;
  const [label, setLabel] = useState(link.label);
  const [carry, setCarry] = useState(true);
  const [creating, setCreating] = useState(false);
  useEffect(() => { setLabel(link.label); }, [link.id, link.label]);
  const others = editor.maps.filter((m) => m !== editor.doc);
  const target = link.target ? editor.findMap(link.target) : undefined;
  const pcs = editor.doc.tokens.all().filter((t) => t.pc).length;
  void state.campaignVersion;

  return (
    <section data-testid="link-panel">
      <h2>Passagem</h2>
      <label>
        <span className="field-label">Leva para</span>
        <select
          className="text-input"
          aria-label="Leva para"
          value={target ? target.id : ''}
          onChange={(e) => {
            if (e.target.value === NEW_MAP) setCreating(true);
            else editor.setLinkTarget(e.target.value);
          }}
        >
          <option value="">— sem destino —</option>
          {others.map((m) => <option key={m.id} value={m.id}>{m.options.name}</option>)}
          <option value={NEW_MAP}>+ Novo mapa…</option>
        </select>
      </label>
      <label>
        <span className="field-label">Nome no mapa</span>
        <input
          className="text-input"
          aria-label="Nome da passagem"
          value={label}
          maxLength={40}
          placeholder="Ex.: Escada para o porão"
          onChange={(e) => setLabel(e.target.value)}
          onBlur={() => editor.setLinkLabel(label)}
          onKeyDown={(e) => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); }}
        />
      </label>
      {target ? (
        <>
          <label className="toggle">
            <input type="checkbox" checked={carry} onChange={(e) => setCarry(e.target.checked)} />
            Levar os personagens de jogador{pcs ? ` (${pcs})` : ''}
          </label>
          <button
            className="primary"
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => { editor.setLinkLabel(label); editor.followLink(link.id, carry); }}
          >
            Atravessar para {target.options.name}
          </button>
          <p className="help">O grupo vai para o outro mapa: a janela dos jogadores e a sala online acompanham. Para só espiar o mapa, abra-o no seletor de mapa ou na aba Campanha.</p>
        </>
      ) : (
        <p className="help">Escolha o mapa de destino. Com "+ Novo mapa…", o mapa novo já ganha uma passagem de volta.</p>
      )}
      <button className="danger" onMouseDown={(e) => e.preventDefault()} onClick={() => editor.deleteSelection()}>Apagar passagem</button>
      {creating && (
        <NewMapDialog
          title="Novo mapa de destino"
          warning={null}
          defaultName={link.label.trim() || `Mapa ${editor.maps.length + 1}`}
          onCancel={() => setCreating(false)}
          onCreate={(o) => { setCreating(false); editor.addMapForLink(o); }}
        />
      )}
    </section>
  );
}
