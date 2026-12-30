import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { SYSTEMS } from '../../core/doc/tokenTemplates';
import {
  fromMapToken, KIND_LABELS, MAX_TOKEN_FILE_BYTES, newTokenId, parseTokenFile, TOKEN_FILE_EXTENSION, tokenToFile, type CustomToken,
} from '../../core/tokens/library';
import { tokenLibrary } from '../../core/tokens/store';
import { mapFileName } from '../../core/doc/serialize';
import { objectAsset } from '../../core/doc/objects';
import type { Editor, EditorState } from '../../editor/Editor';
import { saveBlob } from '../../editor/persistence';
import { MenuButton } from '../shell/Menu';
import { matches } from '../shell/search';
import { UiIcon } from '../icons';
import { TokenPortrait } from './TokenPortrait';

export function useTokenLibrary() {
  useSyncExternalStore(tokenLibrary.subscribe, tokenLibrary.getVersion);
  useEffect(() => { void tokenLibrary.load(); }, []);
  return tokenLibrary.tokens;
}

const message = (e: unknown) => (e instanceof Error ? e.message : 'Não foi possível concluir.');

function exportToken(t: CustomToken) {
  const name = mapFileName(t.name).replace(/\.rpgmap$/, TOKEN_FILE_EXTENSION);
  return saveBlob(new Blob([tokenToFile(t)], { type: 'application/json' }), name, {
    description: 'Token do Atlas Board',
    accept: { 'application/json': [TOKEN_FILE_EXTENSION] },
  });
}

/** Seção "Meus tokens" da ferramenta Token: escolher, criar, importar e cuidar de cada um. */
export function MyTokens({ editor, state, query, onTokenDialog }: {
  editor: Editor;
  state: EditorState;
  query: string;
  onTokenDialog: (edit: CustomToken | null) => void;
}) {
  const tokens = useTokenLibrary();
  const input = useRef<HTMLInputElement>(null);
  const [error, setError] = useState('');
  const [deleting, setDeleting] = useState<CustomToken | null>(null);
  const list = tokens.filter((t) => matches(t.name, query));
  const chosen = state.customToken?.id;

  async function run(op: () => Promise<unknown>) {
    setError('');
    try { await op(); } catch (e) { setError(message(e)); }
  }

  const importFiles = (files: FileList | null) => run(async () => {
    for (const file of Array.from(files ?? [])) {
      if (file.size > MAX_TOKEN_FILE_BYTES) throw new Error('O arquivo é grande demais para um token.');
      await tokenLibrary.put(parseTokenFile(await file.text()));
    }
  }).finally(() => { if (input.current) input.current.value = ''; });

  const remove = (t: CustomToken) => run(async () => {
    await tokenLibrary.remove(t.id);
    setDeleting(null);
    if (chosen === t.id) editor.setTokenTemplate(null);
  });

  return (
    <div className="my-tokens" data-testid="my-tokens">
      <h3>Meus tokens</h3>
      <div className="row-buttons">
        <button onClick={() => onTokenDialog(null)}><UiIcon name="plus" size={14} /> Novo token</button>
        <button onClick={() => input.current?.click()} title={`Importar um arquivo ${TOKEN_FILE_EXTENSION}`}>Importar…</button>
      </div>
      <input ref={input} type="file" accept={`${TOKEN_FILE_EXTENSION},application/json`} multiple hidden data-testid="import-token" onChange={(e) => void importFiles(e.target.files)} />
      {list.length > 0 && (
        <div className="token-templates" role="group" aria-label="Meus tokens">
          {list.map((t) => (
            <div key={t.id} className="my-token">
              <button
                aria-pressed={chosen === t.id}
                className={chosen === t.id ? 'active' : ''}
                onClick={() => editor.setCustomToken(t)}
                title={`${t.name} · ${KIND_LABELS[t.kind]} · PV ${t.sheet.hpMax} · ${SYSTEMS[t.system].def} ${t.sheet.def}`}
              >
                <TokenPortrait t={t} />
                <span>{t.name}</span>
              </button>
              <MenuButton
                className="my-token-menu"
                label={`Opções de ${t.name}`}
                align="end"
                items={[
                  { id: 'edit', label: 'Editar', onSelect: () => onTokenDialog(t) },
                  { id: 'copy', label: 'Duplicar', onSelect: () => void run(() => tokenLibrary.put({ ...structuredClone(t), id: newTokenId(), name: `${t.name.slice(0, 18)} cópia`, updatedAt: Date.now() })) },
                  { id: 'export', label: 'Exportar', onSelect: () => void run(() => exportToken(t)) },
                  { id: 'delete', label: 'Apagar…', danger: true, separatorBefore: true, onSelect: () => setDeleting(t) },
                ]}
              >
                <UiIcon name="more" size={16} />
              </MenuButton>
            </div>
          ))}
        </div>
      )}
      {deleting && (
        <div className="my-token-confirm" role="alertdialog" aria-label={`Apagar ${deleting.name}?`}>
          <p>Apagar <b>{deleting.name}</b> de "Meus tokens"? Os que já estão nos mapas continuam.</p>
          <div className="row-buttons">
            <button autoFocus onClick={() => setDeleting(null)}>Cancelar</button>
            <button className="danger" onClick={() => void remove(deleting)}>Apagar</button>
          </div>
        </div>
      )}
      {!tokens.length && <p className="help">Crie um token com imagem e ficha para usar em qualquer mapa. Fica guardado só neste navegador.</p>}
      {(error || tokenLibrary.error) && <p className="help error" role="alert">{error || tokenLibrary.error}</p>}
    </div>
  );
}

/** Botão do token selecionado no mapa: guarda uma cópia em "Meus tokens". */
export function SaveToLibrary({ editor }: { editor: Editor }) {
  const tok = editor.selectedToken();
  const [status, setStatus] = useState<{ text: string; error?: boolean } | null>(null);
  useEffect(() => setStatus(null), [tok?.id]);
  if (!tok) return null;
  async function save() {
    const art = tok!.art ? (objectAsset(tok!.art) as { data?: string } | undefined)?.data : undefined;
    const token = fromMapToken(tok!, art);
    try {
      await tokenLibrary.put(token);
      setStatus({ text: `${token.name} está em Meus tokens.` });
    } catch (e) {
      setStatus({ text: message(e), error: true });
    }
  }
  return (
    <div className="row-buttons save-to-library">
      <button onClick={() => void save()}>Guardar em Meus tokens</button>
      {status && <p className={`help${status.error ? ' error' : ''}`} role="status">{status.text}</p>}
    </div>
  );
}
