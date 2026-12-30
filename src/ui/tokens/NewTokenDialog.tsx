import { useCallback, useEffect, useRef, useState } from 'react';
import { TOKEN_COLORS, type Token } from '../../core/doc/objects';
import { cleanSheet, SYSTEMS, TOKEN_TEMPLATES, tokenTemplate, type TokenSheet, type TokenSystem } from '../../core/doc/tokenTemplates';
import {
  blankSheet, fromMapToken, KIND_LABELS, librarySheet, newTokenId, TOKEN_SIZES, type CustomToken, type TokenKind,
} from '../../core/tokens/library';
import { tokenLibrary } from '../../core/tokens/store';
import { attrValue, RULES } from '../../core/sheets/systems';
import type { Editor } from '../../editor/Editor';
import type { DiceTable } from '../../table/DiceTable';
import { openImage } from '../importImage';
import { SheetDialog } from '../SheetDialog';
import { CENTERED, clampFraming, cropImage, drawCrop, MAX_ZOOM, type Framing } from './crop';
import { useTokenLibrary } from './MyTokens';
import { TokenPortrait } from './TokenPortrait';

const STEPS = ['Imagem', 'Quem é', 'Ficha'];
type Start = 'keep' | 'blank' | 'model' | 'copy';

/**
 * Assistente de token em 3 passos: imagem, identidade e ficha. O resultado vai
 * para "Meus tokens" e, se o mestre quiser, para a ferramenta Token.
 */
export function NewTokenDialog({ editor, dice, edit, notify, onClose }: {
  editor: Editor;
  dice: DiceTable;
  /** Token de "Meus tokens" sendo editado (nulo = novo). */
  edit: CustomToken | null;
  notify: (text: string, error?: boolean) => void;
  onClose: () => void;
}) {
  const library = useTokenLibrary();
  const [step, setStep] = useState(0);
  const [source, setSource] = useState<ImageBitmap | null>(null);
  const [framing, setFraming] = useState<Framing>(CENTERED);
  /** Imagem já recortada do token em edição, até escolher outra ou tirar. */
  const [kept, setKept] = useState(edit?.art);
  const [name, setName] = useState(edit?.name ?? '');
  const [kind, setKind] = useState<TokenKind>(edit?.kind ?? 'pc');
  const [system, setSystem] = useState<TokenSystem>(edit?.system ?? 'dnd');
  const [size, setSize] = useState(edit?.size ?? 1);
  const [color, setColor] = useState(edit?.color ?? TOKEN_COLORS[1]);
  const [start, setStart] = useState<Start>(edit ? 'keep' : 'blank');
  const [origin, setOrigin] = useState('');
  const [template, setTemplate] = useState(edit?.template);
  const [sheet, setSheet] = useState<TokenSheet>(() => edit?.sheet ?? blankSheet('dnd'));
  const [full, setFull] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const art = () => (source ? cropImage(source, framing) : kept);

  useEffect(() => () => source?.close(), [source]);

  const choose = useCallback(async (file: File | null | undefined) => {
    if (!file) return;
    setError('');
    try {
      const image = await openImage(file);
      setSource(image);
      setFraming(CENTERED);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Não foi possível ler a imagem.');
    }
  }, []);

  // Colar (Ctrl+V) uma imagem no primeiro passo.
  useEffect(() => {
    if (step !== 0) return;
    const onPaste = (e: ClipboardEvent) => {
      const file = [...(e.clipboardData?.files ?? [])].find((f) => f.type.startsWith('image/'));
      if (file) { e.preventDefault(); void choose(file); }
    };
    window.addEventListener('paste', onPaste);
    return () => window.removeEventListener('paste', onPaste);
  }, [step, choose]);

  const changeSystem = (next: TokenSystem) => {
    if (next === system) return;
    setSystem(next);
    // A ficha de um sistema não serve no outro: volta ao começo, mantendo o PV.
    setSheet((s) => ({ ...blankSheet(next), hp: s.hpMax, hpMax: s.hpMax }));
    setStart('blank');
    setOrigin('');
    setTemplate(undefined);
  };

  const mapTokens = editor.doc.tokens.all().filter((t) => t.sheet);

  /** Começa a ficha a partir do que foi escolhido. */
  function pick(mode: Start, key: string) {
    setStart(mode);
    setOrigin(key);
    let from: { sheet: TokenSheet; template?: string; system: TokenSystem; size?: number } | undefined;
    if (mode === 'keep' && edit) from = { sheet: structuredClone(edit.sheet), template: edit.template, system: edit.system, size: edit.size };
    else if (mode === 'blank') from = { sheet: blankSheet(system), system };
    else if (mode === 'model') {
      const tpl = tokenTemplate(key);
      if (tpl) from = { sheet: structuredClone(tpl.sheet), template: tpl.key, system: tpl.system, size: tpl.size };
    } else if (key.startsWith('map:')) {
      const t = editor.doc.tokens.get(key.slice(4));
      if (t) {
        const copy = fromMapToken(t, undefined);
        from = { sheet: copy.sheet, template: copy.template, system: copy.system, size: copy.size };
      }
    } else {
      const t = library.find((x) => x.id === key.slice(4));
      if (t) from = { sheet: structuredClone(t.sheet), template: t.template, system: t.system, size: t.size };
    }
    if (!from) return;
    setSystem(from.system);
    setSheet({ ...librarySheet(from.sheet), sys: from.system });
    setTemplate(from.template);
    if (from.size) setSize(from.size);
  }

  function build(): CustomToken {
    const image = art();
    return {
      id: edit?.id ?? newTokenId(),
      name: name.trim().slice(0, 24),
      kind,
      system,
      size,
      color,
      ...(image ? { art: image } : {}),
      ...(template ? { template } : {}),
      ...(kind === 'pc' && edit?.vision ? { vision: edit.vision } : {}),
      ...(kind === 'pc' && edit?.darkvision ? { darkvision: edit.darkvision } : {}),
      sheet: { ...(cleanSheet(sheet) ?? blankSheet(system)), sys: system },
      updatedAt: Date.now(),
    };
  }

  async function save(place: boolean) {
    if (!name.trim()) { setStep(1); setError('Dê um nome ao token.'); return; }
    setBusy(true);
    setError('');
    try {
      const token = build();
      await tokenLibrary.put(token);
      // Escolhido para pôr: a próxima célula clicada recebe o token. Um que já estava escolhido é atualizado.
      if (place || editor.getState().customToken?.id === token.id) editor.setCustomToken(token);
      notify(place ? `Clique no mapa para pôr ${token.name}` : `${token.name} guardado em Meus tokens`);
      onClose();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Não foi possível guardar.');
      setBusy(false);
    }
  }

  // "Ficha completa" usa a mesma janela de ficha do mapa, sobre um token que ainda não existe.
  if (full) {
    const draft: Token = { id: 'novo', x: 0, y: 0, name: name.trim() || 'Token novo', size, color, sheet, ...(template ? { template } : {}) };
    return (
      <SheetDialog
        editor={{
          selectedToken: () => draft,
          updateTokenSheet: (patch) => setSheet((s) => {
            const next = cleanSheet({ ...s, ...patch }) ?? s;
            if (next.sys) setSystem(next.sys);
            return next;
          }),
        }}
        dice={dice}
        notify={notify}
        onClose={() => setFull(false)}
      />
    );
  }

  return (
    <StepDialog step={step} title={edit ? `Editar ${edit.name}` : 'Novo token'} onClose={onClose} onSubmit={() => (step < 2 ? setStep(step + 1) : void save(false))}>
      {step === 0 && (
        <ImageStep
          source={source} kept={kept} framing={framing} color={color}
          onFraming={(f) => source && setFraming(clampFraming(f, source.width, source.height))}
          onFile={choose}
          onRemove={() => { setSource(null); setKept(undefined); }}
        />
      )}
      {step === 1 && (
        <>
          <div className="token-head">
            <TokenPortrait t={{ art: art(), template, color, name }} />
            <label className="grow">
              Nome
              <input value={name} maxLength={24} onChange={(e) => { setName(e.target.value); setError(''); }} autoFocus />
            </label>
          </div>
          <fieldset className="stack">
            <legend>Tipo</legend>
            {(Object.keys(KIND_LABELS) as TokenKind[]).map((k) => (
              <label key={k} className="radio">
                <input type="radio" name="kind" checked={kind === k} onChange={() => setKind(k)} /> {KIND_LABELS[k]}
              </label>
            ))}
          </fieldset>
          <div className="row">
            <label>
              Tamanho
              <select value={size} onChange={(e) => setSize(Number(e.target.value))}>
                {TOKEN_SIZES.map((s) => <option key={s.value} value={s.value}>{s.label}</option>)}
              </select>
            </label>
            <label>
              Sistema
              <select value={system} onChange={(e) => changeSystem(e.target.value as TokenSystem)}>
                {(Object.keys(SYSTEMS) as TokenSystem[]).map((k) => <option key={k} value={k}>{SYSTEMS[k].name}</option>)}
              </select>
            </label>
          </div>
          <div className="colors" role="radiogroup" aria-label="Cor da borda">
            {TOKEN_COLORS.map((c, i) => (
              <button key={c} type="button" role="radio" aria-checked={color === c} aria-label={['Vermelho', 'Azul', 'Verde', 'Dourado', 'Roxo', 'Cinza'][i]} className={color === c ? 'active' : ''} style={{ background: c }} onClick={() => setColor(c)} />
            ))}
          </div>
        </>
      )}
      {step === 2 && (
        <>
          <fieldset className="stack">
            <legend>Começar a ficha</legend>
            {edit && <label className="radio"><input type="radio" name="start" checked={start === 'keep'} onChange={() => pick('keep', '')} /> Manter a ficha atual</label>}
            <label className="radio"><input type="radio" name="start" checked={start === 'blank'} onChange={() => pick('blank', '')} /> Em branco</label>
            <label className="radio"><input type="radio" name="start" checked={start === 'model'} onChange={() => setStart('model')} /> A partir de um modelo pronto</label>
            {start === 'model' && (
              <select aria-label="Modelo pronto" value={origin} onChange={(e) => pick('model', e.target.value)}>
                <option value="" disabled>Escolha um modelo…</option>
                {(Object.keys(SYSTEMS) as TokenSystem[]).map((k) => (
                  <optgroup key={k} label={SYSTEMS[k].name}>
                    {TOKEN_TEMPLATES.filter((t) => t.system === k).map((t) => <option key={t.key} value={t.key}>{t.name}</option>)}
                  </optgroup>
                ))}
              </select>
            )}
            <label className="radio"><input type="radio" name="start" checked={start === 'copy'} disabled={!mapTokens.length && !library.length} onChange={() => setStart('copy')} /> Copiar de outro token</label>
            {start === 'copy' && (
              <select aria-label="Token para copiar" value={origin} onChange={(e) => pick('copy', e.target.value)}>
                <option value="" disabled>Escolha um token…</option>
                {mapTokens.length > 0 && <optgroup label="Neste mapa">{mapTokens.map((t) => <option key={t.id} value={`map:${t.id}`}>{t.name}</option>)}</optgroup>}
                {library.length > 0 && <optgroup label="Meus tokens">{library.map((t) => <option key={t.id} value={`lib:${t.id}`}>{t.name}</option>)}</optgroup>}
              </select>
            )}
          </fieldset>
          <QuickSheet system={system} sheet={sheet} onChange={(patch) => setSheet((s) => ({ ...s, ...patch }))} />
          <button type="button" className="link-btn align-start" onClick={() => setFull(true)}>Ficha completa (perícias, ataques, notas)</button>
        </>
      )}
      {error && <p className="danger-text" role="alert">{error}</p>}
      <div className="actions">
        <button type="button" onClick={onClose}>Cancelar</button>
        {step > 0 && <button type="button" onClick={() => setStep(step - 1)}>Voltar</button>}
        {step < 2 && <button type="submit" className="primary">Avançar</button>}
        {step === 2 && <button type="submit" disabled={busy}>Salvar em Meus tokens</button>}
        {step === 2 && <button type="button" className="primary" disabled={busy} onClick={() => void save(true)}>Salvar e pôr no mapa</button>}
      </div>
    </StepDialog>
  );
}

/** Janela modal do assistente. O foco vai para o título a cada passo, para o leitor de tela anunciar. */
function StepDialog({ step, title, onClose, onSubmit, children }: { step: number; title: string; onClose: () => void; onSubmit: () => void; children: React.ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    const d = ref.current!;
    if (!d.open) d.showModal();
    const onCancel = (e: Event) => { e.preventDefault(); onClose(); };
    d.addEventListener('cancel', onCancel);
    return () => d.removeEventListener('cancel', onCancel);
  }, [onClose]);
  useEffect(() => { if (step !== 1) heading.current?.focus(); }, [step]);
  return (
    <dialog ref={ref} className="dialog token-dialog" aria-labelledby="token-dialog-title" data-testid="token-dialog">
      <form method="dialog" noValidate onSubmit={(e) => { e.preventDefault(); onSubmit(); }}>
        <h2 id="token-dialog-title" ref={heading} tabIndex={-1}>{title} <small>Passo {step + 1} de 3: {STEPS[step]}</small></h2>
        {children}
      </form>
    </dialog>
  );
}

function ImageStep({ source, kept, framing, color, onFraming, onFile, onRemove }: {
  source: ImageBitmap | null;
  kept?: string;
  framing: Framing;
  color: string;
  onFraming: (f: Framing) => void;
  onFile: (f: File | undefined) => void;
  onRemove: () => void;
}) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const drag = useRef<{ x: number; y: number } | null>(null);
  const live = useRef({ framing, onFraming });
  live.current = { framing, onFraming };

  useEffect(() => { if (source && canvas.current) drawCrop(canvas.current, source, framing); }, [source, framing]);

  // Roda do mouse: zoom. Precisa de passive: false para a janela não rolar junto.
  useEffect(() => {
    const el = canvas.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const { framing: f, onFraming: set } = live.current;
      set({ ...f, zoom: f.zoom * (e.deltaY < 0 ? 1.1 : 1 / 1.1) });
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, [source]);

  /** Arrasta o recorte: (dx, dy) em pixels da prévia. */
  const move = (dx: number, dy: number) => {
    const el = canvas.current;
    if (!el || !source) return;
    const f = live.current.framing;
    const perPixel = Math.min(source.width, source.height) / f.zoom / el.getBoundingClientRect().width;
    live.current.onFraming({ ...f, cx: f.cx - (dx * perPixel) / source.width, cy: f.cy - (dy * perPixel) / source.height });
  };

  return (
    <div
      className="image-step"
      onDragOver={(e) => e.preventDefault()}
      onDrop={(e) => { e.preventDefault(); onFile(e.dataTransfer.files[0]); }}
    >
      {source ? (
        <canvas
          ref={canvas}
          className="crop"
          width={256}
          height={256}
          tabIndex={0}
          role="application"
          aria-label="Enquadramento. Setas movem a imagem, mais e menos mudam o zoom."
          style={{ borderColor: color }}
          onPointerDown={(e) => { e.currentTarget.setPointerCapture(e.pointerId); drag.current = { x: e.clientX, y: e.clientY }; }}
          onPointerMove={(e) => {
            if (!drag.current) return;
            move(e.clientX - drag.current.x, e.clientY - drag.current.y);
            drag.current = { x: e.clientX, y: e.clientY };
          }}
          onPointerUp={() => { drag.current = null; }}
          onPointerCancel={() => { drag.current = null; }}
          onKeyDown={(e) => {
            const step = e.shiftKey ? 30 : 8;
            const pan: Record<string, [number, number]> = { ArrowLeft: [step, 0], ArrowRight: [-step, 0], ArrowUp: [0, step], ArrowDown: [0, -step] };
            if (pan[e.key]) move(...pan[e.key]);
            else if (e.key === '+' || e.key === '=') onFraming({ ...framing, zoom: framing.zoom * 1.15 });
            else if (e.key === '-') onFraming({ ...framing, zoom: framing.zoom / 1.15 });
            else return;
            e.preventDefault();
          }}
        />
      ) : kept ? (
        <img className="crop" src={kept} alt="Imagem atual do token" style={{ borderColor: color }} />
      ) : (
        <p className="drop-hint">Arraste uma imagem para cá, cole com Ctrl+V ou escolha um arquivo.<br />PNG, WebP ou JPEG, até 15 MB.</p>
      )}
      {source && (
        <label className="zoom-field">
          Zoom
          <input type="range" min={1} max={MAX_ZOOM} step={0.05} value={framing.zoom} onChange={(e) => onFraming({ ...framing, zoom: Number(e.target.value) })} />
        </label>
      )}
      <div className="image-buttons">
        <button type="button" onClick={() => input.current?.click()}>{source || kept ? 'Trocar imagem…' : 'Escolher imagem…'}</button>
        {(source || kept) && <button type="button" onClick={onRemove}>Sem imagem</button>}
      </div>
      <input ref={input} type="file" accept="image/png,image/webp,image/jpeg" hidden aria-label="Imagem do novo token" onChange={(e) => { onFile(e.target.files?.[0]); e.target.value = ''; }} />
      <p className="help">Este passo é opcional: sem imagem, o token usa a arte do modelo escolhido na ficha, ou a inicial do nome.</p>
    </div>
  );
}

/** O essencial da ficha; o resto fica na ficha completa. */
function QuickSheet({ system, sheet, onChange }: { system: TokenSystem; sheet: TokenSheet; onChange: (p: Partial<TokenSheet>) => void }) {
  const rules = RULES[system];
  const attrs = rules.attrs.map((_, i) => attrValue({ ...sheet, sys: system }, i));
  const num = (label: string, value: number, set: (v: number) => void, title?: string) => (
    <label key={label} title={title}>
      {label}
      <input type="number" value={value} aria-label={title} onChange={(e) => set(Number(e.target.value) || 0)} />
    </label>
  );
  return (
    <>
      <div className="quick-grid">
        {num('PV', sheet.hpMax, (v) => onChange({ hp: v, hpMax: v }))}
        {num(SYSTEMS[system].def, sheet.def, (v) => onChange({ def: v }))}
        {num('Desloc. (m)', sheet.move, (v) => onChange({ move: v }))}
        {system === 'horror' && num('Sanidade', sheet.sanMax ?? 0, (v) => onChange({ san: v, sanMax: v }))}
        {system === 'horror' && num('Energia', sheet.energyMax ?? 0, (v) => onChange({ energy: v, energyMax: v }))}
      </div>
      <div className="quick-grid attrs">
        {rules.attrs.map((a, i) => num(a.short, attrs[i], (v) => { const next = [...attrs]; next[i] = v; onChange({ attrs: next }); }, a.name))}
      </div>
    </>
  );
}
