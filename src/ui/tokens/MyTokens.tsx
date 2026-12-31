import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { SYSTEMS } from '../../core/doc/tokenTemplates';
import {
  fromMapToken, KIND_LABELS, MAX_TOKEN_FILE_BYTES, newTokenId, parseTokenFile, TOKEN_FILE_EXTENSION, tokenToFile, type CustomToken,
} from '../../core/tokens/library';
import { mapFileName } from '../../core/doc/serialize';
import { objectAsset } from '../../core/doc/objects';
import type { Editor, EditorState } from '../../editor/Editor';
import { myTokens } from '../../online/myTokens';
import { saveBlob } from '../../editor/persistence';
import { MenuButton } from '../shell/Menu';
import { matches } from '../shell/search';
import { UiIcon } from '../icons';
import { TokenPortrait } from './TokenPortrait';

export function useTokenLibrary() {
  useSyncExternalStore(myTokens.subscribe, myTokens.getVersion);
  useEffect(() => { void myTokens.load(); }, []);
  return myTokens.tokens;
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
  const [moved, setMoved] = useState('');
  const [moving, setMoving] = useState(false);
  const [deleting, setDeleting] = useState<CustomToken | null>(null);
  const list = tokens.filter((t) => matches(t.name, query));
  const chosen = state.customToken?.id;

  async function run(op: () => Promise<unknown>) {
    setError('');
    setMoved('');
    try { await op(); } catch (e) { setError(message(e)); }
  }

  const importFiles = (files: FileList | null) => run(async () => {
    for (const file of Array.from(files ?? [])) {
      if (file.size > MAX_TOKEN_FILE_BYTES) throw new Error('O arquivo é grande demais para um token.');
      await myTokens.put(parseTokenFile(await file.text()));
    }
  }).finally(() => { if (input.current) input.current.value = ''; });

  const remove = (t: CustomToken) => run(async () => {
    await myTokens.remove(t.id);
    setDeleting(null);
    if (chosen === t.id) editor.setTokenTemplate(null);
  });

  const move = () => {
    setMoving(true);
    void run(async () => {
      const n = await myTokens.moveToAccount();
      setMoved(n === 1 ? 'O token está na sua conta.' : `${n} tokens estão na sua conta.`);
    }).finally(() => setMoving(false));
  };
  const { onlyHere, pending, refused } = myTokens;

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
                  { id: 'copy', label: 'Duplicar', onSelect: () => void run(() => myTokens.put({ ...structuredClone(t), id: newTokenId(), name: `${t.name.slice(0, 18)} cópia`, updatedAt: Date.now() })) },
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
      {(onlyHere > 0 || moving) && (
        <div className="my-token-move">
          <p>{onlyHere === 1
            ? '1 token está só neste navegador. Na conta, ele aparece em qualquer aparelho em que você entrar e some daqui quando você sair.'
            : `${onlyHere} tokens estão só neste navegador. Na conta, eles aparecem em qualquer aparelho em que você entrar e somem daqui quando você sair.`}</p>
          <div className="row-buttons">
            <button disabled={moving} onClick={move}>{moving ? 'Guardando…' : 'Guardar na conta'}</button>
          </div>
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
      {!tokens.length && <p className="help">Crie um token com imagem e ficha para usar em qualquer mapa. {myTokens.inAccount ? 'Fica guardado na sua conta.' : 'Fica guardado só neste navegador.'}</p>}
      {moved && <p className="help" role="status">{moved}</p>}
      {myTokens.inAccount && myTokens.offline && pending > 0 && (
        <p className="help" role="status">Sem conexão com a sua conta. {pending === 1 ? '1 mudança está guardada aqui e sobe' : `${pending} mudanças estão guardadas aqui e sobem`} quando ela voltar.</p>
      )}
      {refused && !error && <p className="help error" role="alert">{refused}</p>}
      {(error || myTokens.error) && <p className="help error" role="alert">{error || myTokens.error}</p>}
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
      await myTokens.put(token);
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
