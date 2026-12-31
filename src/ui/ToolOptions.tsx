import { CondChips } from './combat/CondChips';
import { useEffect, useRef, useState } from 'react';
import { OBJECT_ASSETS, TOKEN_COLORS, objectAsset, type Token } from '../core/doc/objects';
import { readImageAsset, readTokenImage } from './importImage';
import { SYSTEMS, TOKEN_TEMPLATES, tokenTemplate, type TokenSystem } from '../core/doc/tokenTemplates';
import { TOKEN_ART_URLS } from '../render/tokenArt';
import { TERRAINS } from '../core/doc/terrain';
import { MAX_BRUSH, MIN_BRUSH, TOOLS, type Editor, type EditorState } from '../editor/Editor';
import { OBJECT_THUMB_URLS, WALL_TEXTURE_URLS } from '../render/objectTextures';
import { IMAGE_WALL_STYLE, WALL_STYLES } from '../core/doc/walls';
import { EffectsPanel, GlowControls } from './EffectsPanel';
import type { Ambience } from '../audio/useAmbience';
import { PathPanel } from './PathPanel';
import { LabelPanel } from './LabelPanel';
import { RulerPanel } from './RulerPanel';
import { LightControls, LightPanel } from './LightPanel';
import { LinkPanel } from './CampaignPanel';
import { AreaSelectionPanel } from './AreaSelectionPanel';
import { ClipboardButtons } from './PastePanel';
import { ObjectModePicker, ScatterPanel } from './ScatterPanel';
import { TOOL_ICONS, ToolIcon as Icon } from './toolIcons';
import { ActiveSheetPicker, MoveToSheet } from './LayersPanel';
import { CatalogSearch } from './shell/CatalogSearch';
import { matches } from './shell/search';
import { MyTokens, SaveToLibrary } from './tokens/MyTokens';
import type { CustomToken } from '../core/tokens/library';
import { FavCell, ShelfEmpty, ShelfTabs, useShelf } from './shell/Shelf';
import { TERRAIN_TEXTURE_URLS } from '../render/terrainTextures';

/**
 * Opções da ferramenta escolhida (e da seleção). Fica à esquerda, ao lado do
 * trilho de ferramentas; no tablet vira gaveta e no celular, folha.
 */
export function ToolOptions({ editor, state, ambience, onOpenSheet, onCollapse, onTokenDialog, onGenerateArea }: {
  editor: Editor;
  state: EditorState;
  ambience: Ambience;
  onGenerateArea: () => void;
  onOpenSheet?: () => void;
  /** Abre o assistente de token novo (ou de edição de um de "Meus tokens"). */
  onTokenDialog: (edit: CustomToken | null) => void;
  /** Recolher o painel (ou fechar a gaveta/folha). */
  onCollapse?: () => void;
}) {
  const { tool } = state;
  const terrainTool = tool === 'brush' || tool === 'eraser' || tool === 'bucket';
  const scattering = tool === 'object' && state.scatter.on;
  const usesBrush = tool === 'brush' || tool === 'eraser' || tool === 'fog' || tool === 'elevation' || scattering;
  const shaped = (tool === 'brush' || tool === 'eraser') && state.paintShape !== 'free';
  const closed = shaped && state.paintShape !== 'line';
  // Uma forma cheia não usa o tamanho do pincel; só a borda usa, como grossura.
  const sizeOff = !usesBrush || (closed && state.shapeFill);
  const info = TOOLS.find((t) => t.id === tool)!;
  const [terrainQuery, setTerrainQuery] = useState('');
  const [objectQuery, setObjectQuery] = useState('');
  const terrainShelf = useShelf('terrain');
  const objectShelf = useShelf('object');
  const terrains = terrainShelf.pick(TERRAINS).map((t) => ({ t, i: TERRAINS.indexOf(t) })).filter(({ t }) => matches(t.name, terrainQuery));
  return (
    <div className="options-inner">
      <header className="pane-header">
        <Icon d={TOOL_ICONS[tool]} size={18} />
        <h2 id="options-title">{info.name}</h2>
        <kbd aria-label={`atalho ${info.key.toUpperCase()}`}>{info.key.toUpperCase()}</kbd>
        {onCollapse && (
          <button className="pane-close" onClick={onCollapse} aria-label="Recolher opções da ferramenta" title="Recolher (Ctrl+[)">
            <svg viewBox="0 0 24 24" width={18} height={18} aria-hidden="true"><path d="M15 6l-6 6 6 6" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" /></svg>
          </button>
        )}
      </header>
      <div className="pane-body panel">
      {terrainTool && <ActiveSheetPicker editor={editor} state={state} kind="terrain" />}
      {tool === 'object' && <ActiveSheetPicker editor={editor} state={state} kind="objects" />}

      {tool === 'object' && <section><ObjectModePicker editor={editor} state={state} /></section>}
      {scattering && <ScatterPanel editor={editor} state={state} />}

      {(tool === 'brush' || tool === 'eraser') && (
        <section data-testid="paint-shape">
          <h2>Forma</h2>
          <div className="segmented four" role="radiogroup" aria-label="Forma do traço">
            {([['free', 'Livre'], ['line', 'Linha'], ['rect', 'Retângulo'], ['ellipse', 'Círculo']] as const).map(([s, label]) => (
              <button key={s} role="radio" aria-checked={state.paintShape === s} className={state.paintShape === s ? 'active' : ''} onClick={() => editor.setPaintShape(s)}>
                {label}
              </button>
            ))}
          </div>
          {closed && (
            <div className="segmented" role="radiogroup" aria-label="Preenchimento da forma">
              {([[true, 'Cheio'], [false, 'Só a borda']] as const).map(([fill, label]) => (
                <button key={label} role="radio" aria-checked={state.shapeFill === fill} className={state.shapeFill === fill ? 'active' : ''} onClick={() => editor.setShapeFill(fill)}>
                  {label}
                </button>
              ))}
            </div>
          )}
          {shaped && (
            <p className="help">
              Arraste de uma ponta à outra. <kbd>Shift</kbd> {state.paintShape === 'line' ? 'mantém a linha em ângulos certos' : state.paintShape === 'rect' ? 'faz um quadrado' : 'faz um círculo perfeito'}.
            </p>
          )}
        </section>
      )}

      {terrainTool && (
        <section>
          <h2>Terreno</h2>
          <CatalogSearch label="Buscar terreno" value={terrainQuery} onChange={setTerrainQuery} />
          <ShelfTabs shelf={terrainShelf} label="Mostrar terrenos" />
          <div className="terrains" role="radiogroup" aria-label="Terreno">
            {terrains.map(({ t, i }) => (
              <FavCell key={t.id} kind="terrain" itemKey={t.key} name={t.name}>
              <button
                role="radio"
                aria-checked={state.terrain === t.id}
                className={state.terrain === t.id ? 'active' : ''}
                onClick={() => editor.setTerrain(t.id)}
                title={i < 9 ? `${t.name} (${i + 1})` : t.name}
              >
                <span className="swatch" style={{ backgroundImage: `url(${TERRAIN_TEXTURE_URLS[t.key]})` }}>
                  {i < 9 && <kbd aria-hidden="true">{i + 1}</kbd>}
                </span>
                <span className="terrain-name">{t.name}</span>
              </button>
              </FavCell>
            ))}
          </div>
          <ShelfEmpty shelf={terrainShelf} items={TERRAINS} />
          {!terrains.length && terrainQuery && <p className="help">Nenhum terreno com esse nome.</p>}
          {tool === 'brush' && <p className="help"><kbd>Alt</kbd> + clique no mapa pega o terreno de uma célula.</p>}
        </section>
      )}

      {tool === 'fog' && (
        <section>
          <h2>Névoa de guerra</h2>
          <div className="segmented" role="radiogroup" aria-label="Modo da névoa">
            {(['hide', 'reveal'] as const).map((m) => (
              <button key={m} role="radio" aria-checked={state.fogMode === m} className={state.fogMode === m ? 'active' : ''} onClick={() => editor.setFogMode(m)}>
                {m === 'hide' ? 'Cobrir' : 'Revelar'}
              </button>
            ))}
          </div>
          <div className="row-buttons">
            <button onClick={() => editor.fogAll(true)}>Cobrir tudo</button>
            <button onClick={() => editor.fogAll(false)}>Revelar tudo</button>
          </div>
          <p className="help">Pinte com o mouse. <kbd>Alt</kbd> inverte o modo durante o traço. Os jogadores veem a névoa opaca.</p>
          <label className="check">
            <input type="checkbox" checked={state.autoReveal} onChange={(e) => editor.setAutoReveal(e.target.checked)} />
            Revelar pela visão dos personagens
          </label>
          <p className="help">Tokens marcados como personagem de jogador revelam o que enxergam ao se mover. Paredes e portas fechadas bloqueiam.</p>
        </section>
      )}

      {(tool === 'path' || (tool === 'select' && !state.area && editor.selectedPath())) && <PathPanel editor={editor} state={state} />}
      {tool === 'light' && <LightPanel editor={editor} />}
      {tool === 'effects' && <EffectsPanel editor={editor} ambience={ambience} />}

      {tool === 'elevation' && (
        <section>
          <h2>Relevo</h2>
          <div className="segmented four" role="radiogroup" aria-label="Modo do relevo">
            {([['raise', 'Subir'], ['lower', 'Baixar'], ['flatten', 'Aplainar'], ['smooth', 'Suavizar']] as const).map(([m, label]) => (
              <button key={m} role="radio" aria-checked={state.elevMode === m} className={state.elevMode === m ? 'active' : ''} onClick={() => editor.setElevMode(m)}>
                {label}
              </button>
            ))}
          </div>
          {(state.elevMode === 'raise' || state.elevMode === 'lower') && (
            <label className="slider">
              <span>Força <output data-testid="elev-strength">{state.elevStrength}</output></span>
              <input type="range" min={1} max={12} value={state.elevStrength} aria-label="Força do relevo" onChange={(e) => editor.setElevStrength(Number(e.target.value))} />
            </label>
          )}
          <div className="row-buttons">
            <button onClick={() => editor.flattenAll()}>Aplainar tudo</button>
          </div>
          <p className="help">
            Pinte para criar morros, montanhas e vales. Passe de novo para subir mais. <kbd>Alt</kbd> inverte subir e baixar.
            Aplainar iguala à altura onde o traço começou. Veja o resultado em <b>Ver em 3D</b>.
          </p>
        </section>
      )}

      {tool === 'ruler' && <RulerPanel editor={editor} state={state} />}

      {tool === 'note' && !editor.selectedNote() && (
        <section>
          <h2>Notas do mestre</h2>
          <p className="help">Clique no mapa para prender uma nota. Só você vê as notas; a janela dos jogadores não mostra.</p>
        </section>
      )}
      {(tool === 'note' || tool === 'select') && editor.selectedNote() && <NotePanel editor={editor} />}

      {(tool === 'label' || (tool === 'select' && !state.area && editor.selectedLabel())) && <LabelPanel editor={editor} state={state} />}

      {tool === 'link' && !editor.selectedLink() && (
        <section>
          <h2>Passagens</h2>
          <p className="help">Clique numa célula para criar uma passagem (escada, porta, portal) que leva a outro mapa da campanha. Só você vê o marcador.</p>
        </section>
      )}
      {(tool === 'link' || tool === 'select') && editor.selectedLink() && <LinkPanel editor={editor} state={state} />}

      {usesBrush || terrainTool ? (
        <section className={sizeOff ? 'dimmed' : ''}>
          <h2>
            <label htmlFor="brush-size">{closed && !state.shapeFill ? 'Grossura da borda' : 'Tamanho do pincel'}</label>
            <output data-testid="brush-size">{state.brushSize}</output>
          </h2>
          <input
            id="brush-size"
            type="range"
            min={MIN_BRUSH}
            max={MAX_BRUSH}
            value={state.brushSize}
            disabled={sizeOff}
            onChange={(e) => editor.setBrushSize(Number(e.target.value))}
          />
          <p className="help">[ e ] mudam o tamanho</p>
        </section>
      ) : null}

      {(tool === 'wall' || tool === 'door') && (
        <section>
          <h2>{tool === 'wall' ? 'Paredes' : 'Portas'}</h2>
          {tool === 'wall' && (
            <div className="segmented three" role="radiogroup" aria-label="O que desenhar">
              {([['line', 'Reta'], ['rect', 'Sala'], ['ellipse', 'Sala redonda']] as const).map(([s, label]) => (
                <button key={s} role="radio" aria-checked={state.wallShape === s} className={state.wallShape === s ? 'active' : ''} onClick={() => editor.setWallShape(s)}>
                  {label}
                </button>
              ))}
            </div>
          )}
          {tool === 'wall' && (
            <div className="terrains" role="radiogroup" aria-label="Tema da parede">
              {WALL_STYLES.map((w) => (
                <button
                  key={w.key}
                  title={w.key === IMAGE_WALL_STYLE ? 'Bloqueia a visão e o caminho, mas os jogadores não veem a parede (para mapas prontos, com as paredes já na imagem)' : undefined}
                  role="radio"
                  aria-checked={state.wallStyle === w.key}
                  className={state.wallStyle === w.key ? 'active' : ''}
                  onClick={() => editor.setWallStyle(w.key)}
                >
                  <span className={`swatch${w.key === IMAGE_WALL_STYLE ? ' swatch-hidden' : ''}`} style={WALL_TEXTURE_URLS[w.key] ? { backgroundImage: `url(${WALL_TEXTURE_URLS[w.key]})` } : undefined} />
                  <span className="terrain-name">{w.name}</span>
                </button>
              ))}
            </div>
          )}
          <ul className="help-list">
            {tool === 'wall' ? (
              <>
                <li>{state.wallShape === 'line' ? 'Arraste entre os cantos das células para criar uma parede.' : 'Arraste de um canto ao outro para criar a sala.'}</li>
                <li>Segure <kbd>Shift</kbd> ao arrastar para {state.wallShape === 'line' ? 'criar uma sala inteira' : state.wallShape === 'rect' ? 'uma sala quadrada' : 'um círculo perfeito'}.</li>
              </>
            ) : (
              <>
                <li>Clique numa borda de célula para pôr uma porta. Se houver parede ali, ela é aberta.</li>
                <li>Clique de novo numa porta para voltar a ser parede.</li>
              </>
            )}
            <li><kbd>Alt</kbd> + clique apaga a parede ou porta sob o mouse.</li>
          </ul>
        </section>
      )}

      {tool === 'object' && (
        <section>
          <h2>{scattering ? 'O que espalhar' : 'Objeto'}</h2>
          <CatalogSearch label="Buscar objeto" value={objectQuery} onChange={setObjectQuery} />
          <ShelfTabs shelf={objectShelf} label="Mostrar objetos" />
          <div className="objects" role={scattering ? 'group' : 'radiogroup'} aria-label={scattering ? 'Objetos da mistura' : 'Objeto'}>
            {objectShelf.pick(OBJECT_ASSETS).filter((a) => matches(a.name, objectQuery)).map((a) => (
              <FavCell key={a.key} kind="object" itemKey={a.key} name={a.name}>
                <button title={a.name} {...pickObject(editor, state, a.key)}>
                  <img src={OBJECT_THUMB_URLS[a.key]} alt="" />
                  <span>{a.name}</span>
                </button>
              </FavCell>
            ))}
          </div>
          <ShelfEmpty shelf={objectShelf} items={OBJECT_ASSETS} />
          <CustomAssets editor={editor} state={state} />
          <p className="help">{scattering ? 'Clique nos objetos para pôr ou tirar da mistura.' : 'Encaixa a cada meia célula. Segure Shift para posição livre. Alt + clique pega um objeto do mapa.'}</p>
        </section>
      )}

      {tool === 'token' && editor.selectedToken() && (
        <section data-testid="placed-token">
          <h2>{editor.selectedToken()!.name}</h2>
          <SheetPanel editor={editor} onOpenSheet={onOpenSheet} />
          <SaveToLibrary editor={editor} />
        </section>
      )}
      {tool === 'token' && <TokenTemplates editor={editor} state={state} onTokenDialog={onTokenDialog} />}

      {tool === 'select' && state.area && <AreaSelectionPanel editor={editor} state={state} onGenerate={onGenerateArea} />}
      {tool === 'select' && !state.area && !editor.selectedNote() && !editor.selectedLabel() && !editor.selectedLink() && !editor.selectedPath() && <SelectionPanel editor={editor} state={state} onOpenSheet={onOpenSheet} />}
      {(tool === 'select' || editor.hasSelection) && <ClipboardButtons editor={editor} state={state} />}

      </div>
    </div>
  );
}

/** Um objeto da paleta: escolhe um só ou, espalhando, entra e sai da mistura. */
function pickObject(editor: Editor, state: EditorState, key: string) {
  const { on, assets } = state.scatter;
  const active = on ? assets.includes(key) : state.objectAsset === key;
  return {
    ...(on ? { 'aria-pressed': active } : { role: 'radio', 'aria-checked': active }),
    className: active ? 'active' : '',
    onClick: () => (on ? editor.toggleScatterAsset(key) : editor.setObjectAsset(key)),
  };
}

function ColorPicker({ value, onChange }: { value: string; onChange: (c: string) => void }) {
  return (
    <div className="colors" role="radiogroup" aria-label="Cor do token">
      {TOKEN_COLORS.map((c) => (
        <button
          key={c}
          role="radio"
          aria-checked={value === c}
          aria-label={c}
          className={value === c ? 'active' : ''}
          style={{ background: c }}
          onClick={() => onChange(c)}
        />
      ))}
    </div>
  );
}

function SelectionPanel({ editor, onOpenSheet }: { editor: Editor; state: EditorState; onOpenSheet?: () => void }) {
  const obj = editor.selectedObject();
  const tok = editor.selectedToken();
  // O nome é editado localmente e gravado (uma vez no histórico) ao sair do campo.
  const [name, setName] = useState(tok?.name ?? '');
  useEffect(() => { setName(tok?.name ?? ''); }, [tok?.id, tok?.name]);

  if (!obj && !tok) {
    return (
      <section>
        <h2>Seleção</h2>
        <p className="help">Clique num objeto, token, rótulo, nota, passagem, estrada ou rio para selecionar e arraste para mover. Arraste num espaço vazio para selecionar uma área. Clique numa porta para abrir ou fechar. No toque: um dedo no vazio move o mapa, segurar e arrastar seleciona uma área, e segurar num item abre o menu dele.</p>
      </section>
    );
  }
  if (obj) {
    const asset = objectAsset(obj.asset);
    return (
      <section data-testid="selection-panel">
        <h2>{asset?.name ?? 'Objeto'}</h2>
        <div className="row-buttons">
          <button onClick={() => editor.rotateSelection(-15)} title="Girar à esquerda (Shift+R)">⟲ Girar</button>
          <button onClick={() => editor.rotateSelection(15)} title="Girar à direita (R)">⟳ Girar</button>
          <button onClick={() => editor.resizeSelection(-1)} title="Diminuir ([)" aria-label="Diminuir">−</button>
          <button onClick={() => editor.resizeSelection(1)} title="Aumentar (])" aria-label="Aumentar">+</button>
          <button onClick={() => editor.transform('flip-x')} title="Espelhar na horizontal (Shift+H)">Espelhar</button>
        </div>
        <p className="help">{Math.round(obj.rot)}° · escala {obj.scale.toLocaleString('pt-BR')}</p>
        <MoveToSheet editor={editor} current={editor.sheetIdOf(obj)} />
        <LightControls editor={editor} />
        <GlowControls editor={editor} />
        <button className="danger" onClick={() => editor.deleteSelection()}>Apagar (Del)</button>
      </section>
    );
  }
  return (
    <section data-testid="selection-panel">
      <h2><label htmlFor="token-name">Token</label></h2>
      <input
        id="token-name"
        className="text-input"
        value={name}
        maxLength={24}
        onChange={(e) => setName(e.target.value)}
        onBlur={() => editor.renameSelectedToken(name.trim() || tok!.name)}
        onKeyDown={(e) => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); }}
      />
      <ColorPicker value={tok!.color} onChange={(c) => editor.setTokenColor(c)} />
      <TokenArtPicker editor={editor} token={tok!} />
      <div className="row-buttons">
        <button onClick={() => editor.resizeSelection(-1)} title="Diminuir ([)" aria-label="Diminuir">−</button>
        <span className="help">Tamanho {tok!.size.toLocaleString('pt-BR')}</span>
        <button onClick={() => editor.resizeSelection(1)} title="Aumentar (])" aria-label="Aumentar">+</button>
      </div>
      <label className="check">
        <input type="checkbox" checked={!!tok!.pc} onChange={(e) => editor.setTokenPc(e.target.checked)} />
        Personagem de jogador
      </label>
      {tok!.pc && (
        <label className="inline-number">
          Visão (células)
          <input
            type="number"
            min={1}
            max={60}
            value={tok!.vision ?? 12}
            onChange={(e) => editor.setTokenVision(Number(e.target.value) || 1)}
          />
        </label>
      )}
      {tok!.pc && (
        <label className="inline-number" title="Sem luz por perto, até onde o personagem ainda enxerga num mapa escuro">
          Visão no escuro (células)
          <input
            type="number"
            min={0}
            max={60}
            value={tok!.darkvision ?? 0}
            onChange={(e) => editor.setTokenDarkvision(Number(e.target.value) || 0)}
          />
        </label>
      )}
      <LightControls editor={editor} />
      <GlowControls editor={editor} />
      <SheetPanel editor={editor} onOpenSheet={onOpenSheet} />
      <SaveToLibrary editor={editor} />
      <button className="danger" onClick={() => editor.deleteSelection()}>Apagar (Del)</button>
    </section>
  );
}

/** Imagem própria do token selecionado (recortada no centro, em círculo). */
function TokenArtPicker({ editor, token }: { editor: Editor; token: Token }) {
  const input = useRef<HTMLInputElement>(null);
  const [error, setError] = useState('');
  useEffect(() => setError(''), [token.id]);
  async function onFile(file: File | undefined) {
    setError('');
    if (!file) return;
    try {
      editor.setTokenArt(await readTokenImage(file));
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Não foi possível ler a imagem.');
    }
    if (input.current) input.current.value = '';
  }
  return (
    <div className="token-art" data-testid="token-art">
      <div className="row-buttons">
        <button onClick={() => input.current?.click()}>{token.art ? 'Trocar imagem…' : 'Usar imagem própria…'}</button>
        {token.art && <button onClick={() => editor.clearTokenArt()}>Tirar imagem</button>}
      </div>
      <input ref={input} type="file" accept="image/png,image/webp,image/jpeg" hidden aria-label="Imagem do token" onChange={(e) => onFile(e.target.files?.[0])} />
      {error && <p className="help error" role="alert">{error}</p>}
    </div>
  );
}

/** Escolha do modelo da ferramenta Token: personagens e inimigos prontos, com arte e ficha. */
function TokenTemplates({ editor, state, onTokenDialog }: { editor: Editor; state: EditorState; onTokenDialog: (edit: CustomToken | null) => void }) {
  const simple = state.tokenTemplate === null && !state.customToken;
  const current = tokenTemplate(state.tokenTemplate ?? undefined);
  const [system, setSystem] = useState<TokenSystem>(current?.system ?? 'dnd');
  const [query, setQuery] = useState('');
  const shelf = useShelf('token');
  // Favoritos e recentes juntam os dois sistemas; "Todos" mostra o sistema escolhido.
  const scope = shelf.view === 'all' ? TOKEN_TEMPLATES.filter((t) => t.system === system) : shelf.pick(TOKEN_TEMPLATES);
  const list = scope.filter((t) => matches(t.name, query));
  const group = (kind: 'pc' | 'enemy') => (
    <div className="token-templates" role="radiogroup" aria-label={kind === 'pc' ? 'Personagens' : 'Inimigos'}>
      {list.filter((t) => t.kind === kind).map((t) => (
        <FavCell key={t.key} kind="token" itemKey={t.key} name={t.name}>
        <button
          role="radio"
          aria-checked={state.tokenTemplate === t.key}
          className={state.tokenTemplate === t.key ? 'active' : ''}
          onClick={() => editor.setTokenTemplate(t.key)}
          title={`${t.name} · PV ${t.sheet.hp} · ${SYSTEMS[t.system].def} ${t.sheet.def}${t.sheet.san ? ` · Sanidade ${t.sheet.san}` : ''}${t.sheet.cr ? ` · ND ${t.sheet.cr}` : ''}`}
        >
          <img src={TOKEN_ART_URLS[t.key]} alt="" style={{ borderColor: t.color }} />
          <span>{t.name}</span>
        </button>
        </FavCell>
      ))}
    </div>
  );
  return (
    <section>
      <h2>Modelo do token</h2>
      {shelf.view === 'all' && (
        <div className="segmented" role="radiogroup" aria-label="Sistema">
          {(Object.keys(SYSTEMS) as TokenSystem[]).map((k) => (
            <button key={k} role="radio" aria-checked={system === k} className={system === k ? 'active' : ''} onClick={() => setSystem(k)}>
              {k === 'dnd' ? 'D&D 5e' : 'Horror'}
            </button>
          ))}
        </div>
      )}
      <button className={`simple-token${simple ? ' active' : ''}`} onClick={() => editor.setTokenTemplate(null)} aria-pressed={simple}>
        Token simples (letra e cor)
      </button>
      {simple && <ColorPicker value={state.tokenColor} onChange={(c) => editor.setTokenColor(c)} />}
      <CatalogSearch label="Buscar modelo" value={query} onChange={setQuery} />
      <ShelfTabs shelf={shelf} label="Mostrar modelos" />
      <ShelfEmpty shelf={shelf} items={TOKEN_TEMPLATES} />
      {!list.length && query && <p className="help">Nenhum modelo com esse nome{shelf.view === 'all' ? ` em ${system === 'dnd' ? 'D&D 5e' : 'Horror'}` : ''}.</p>}
      {shelf.view === 'all' && <MyTokens editor={editor} state={state} query={query} onTokenDialog={onTokenDialog} />}
      <h3>Personagens</h3>
      {group('pc')}
      <h3>Inimigos</h3>
      {group('enemy')}
      <p className="help">
        Clique numa célula para pôr o token com a arte e a ficha do modelo. Personagens já revelam a névoa.
        {system === 'dnd' ? ' Valores das criaturas do SRD 5.1 (CC-BY-4.0).' : ' Arquétipos genéricos com PV, Defesa e Sanidade.'}
      </p>
    </section>
  );
}

/** Ficha do token selecionado: PV com dano e cura rápidos, defesa e sanidade. */
function SheetPanel({ editor, onOpenSheet }: { editor: Editor; onOpenSheet?: () => void }) {
  const tok = editor.selectedToken()!;
  const [amount, setAmount] = useState(1);
  const sheet = tok.sheet;
  const tpl = tokenTemplate(tok.template);
  const sys = SYSTEMS[sheet?.sys ?? tpl?.system ?? 'dnd'];
  if (!sheet) {
    return (
      <div className="sheet">
        <button onClick={() => editor.updateTokenSheet({})}>Adicionar ficha (PV e {sys.def})</button>
      </div>
    );
  }
  const num = (label: string, value: number, onChange: (v: number) => void, id: string) => (
    <label className="sheet-field" htmlFor={id}>
      <span>{label}</span>
      <input id={id} type="number" value={value} onChange={(e) => onChange(Number(e.target.value) || 0)} />
    </label>
  );
  return (
    <div className="sheet" data-testid="token-sheet">
      <h3>Ficha{tpl ? ` · ${tpl.name}` : ''}</h3>
      <div className="sheet-grid">
        {num('PV', sheet.hp, (v) => editor.updateTokenSheet({ hp: v }), 'sheet-hp')}
        {num('PV máx.', sheet.hpMax, (v) => editor.updateTokenSheet({ hpMax: v }), 'sheet-hpmax')}
        {num(sys.def, sheet.def, (v) => editor.updateTokenSheet({ def: v }), 'sheet-def')}
        {num('Desloc. (m)', sheet.move, (v) => editor.updateTokenSheet({ move: v }), 'sheet-move')}
        {sheet.san !== undefined && num('Sanidade', sheet.san, (v) => editor.updateTokenSheet({ san: v }), 'sheet-san')}
        {sheet.sanMax !== undefined && num('San. máx.', sheet.sanMax, (v) => editor.updateTokenSheet({ sanMax: v }), 'sheet-sanmax')}
      </div>
      {sheet.cr && <p className="help">Nível de desafio {sheet.cr}</p>}
      <div className="row-buttons hp-quick">
        <button onClick={() => editor.changeHp(-amount)} aria-label="Dano">− Dano</button>
        <input type="number" min={1} value={amount} aria-label="Quantidade" onChange={(e) => setAmount(Math.max(1, Number(e.target.value) || 1))} />
        <button onClick={() => editor.changeHp(amount)} aria-label="Cura">+ Cura</button>
      </div>
      {sheet.hp <= 0 && <p className="help sheet-down">Caído (0 PV)</p>}
      {!!sheet.conds?.length && <div className="cond-list small"><CondChips token={tok} editor={editor} /></div>}
      {onOpenSheet && <button className="open-sheet" onClick={onOpenSheet}>Ficha completa (atributos, perícias, ataques)</button>}
    </div>
  );
}

function NotePanel({ editor }: { editor: Editor }) {
  const note = editor.selectedNote()!;
  const [text, setText] = useState(note.text);
  const ref = useRef<HTMLTextAreaElement>(null);
  useEffect(() => { setText(note.text); }, [note.id, note.text]);
  // Nota nova: foca o campo depois que o clique no mapa termina (senão o mapa pega o foco de volta).
  useEffect(() => {
    if (note.text) return;
    const t = window.setTimeout(() => ref.current?.focus(), 0);
    return () => window.clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [note.id]);
  return (
    <section data-testid="note-panel">
      <h2><label htmlFor="note-text">Nota</label></h2>
      <textarea
        id="note-text"
        className="text-input"
        rows={6}
        value={text}
        maxLength={2000}
        placeholder="Ex.: armadilha de dardos, CD 13 para perceber"
        ref={ref}
        onChange={(e) => setText(e.target.value)}
        onBlur={() => editor.setNoteText(text)}
      />
      <p className="help">A primeira linha aparece no mapa. Só o mestre vê.</p>
      <button className="danger" onMouseDown={(e) => e.preventDefault()} onClick={() => editor.deleteSelection()}>Apagar nota</button>
    </section>
  );
}

/** Imagens próprias (PNG, WebP ou JPEG) guardadas dentro do mapa. */
function CustomAssets({ editor, state }: { editor: Editor; state: EditorState }) {
  const [, bump] = useState(0);
  const [error, setError] = useState('');
  const input = useRef<HTMLInputElement>(null);
  const doc = editor.doc;
  useEffect(() => doc.assets.onChange(() => bump((n) => n + 1)), [doc]);
  const list = doc.assets.all().filter((a) => !a.token && a.key !== doc.background);

  async function onFiles(files: FileList | null) {
    setError('');
    for (const file of Array.from(files ?? [])) {
      try {
        editor.importAsset(await readImageAsset(file));
      } catch (e) {
        setError(e instanceof Error ? e.message : 'Não foi possível ler a imagem.');
      }
    }
    if (input.current) input.current.value = '';
  }

  return (
    <>
      <h2>Minhas imagens</h2>
      {list.length > 0 && (
        <div className="objects" role={state.scatter.on ? 'group' : 'radiogroup'} aria-label="Minhas imagens">
          {list.map((a) => (
            <button key={a.key} title={a.name} {...pickObject(editor, state, a.key)}>
              <img src={a.data} alt="" />
              <span>{a.name}</span>
            </button>
          ))}
        </div>
      )}
      <button className="import-image" onClick={() => input.current?.click()}>Importar imagem…</button>
      <input
        ref={input}
        type="file"
        accept="image/png,image/webp,image/jpeg"
        multiple
        hidden
        data-testid="import-image"
        onChange={(e) => onFiles(e.target.files)}
      />
      {error && <p className="help error" role="alert">{error}</p>}
      <p className="help">A imagem fica salva dentro do mapa. PNG ou WebP com fundo transparente funcionam melhor.</p>
    </>
  );
}
