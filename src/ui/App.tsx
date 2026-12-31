import { lazy, Suspense, useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { TERRAINS } from '../core/doc/terrain';
import { parseCampaign } from '../core/doc/serialize';
import { ELEV_ZERO } from '../core/doc/elevation';
import type { Cell } from '../core/grid/GridSystem';
import { beforeDesktopClose, desktopVersion, finishDesktopUpdate, initialDesktopMap, isDesktop, openDesktopPlayerWindow } from '../desktop';
import { Editor, type AreaGenerator } from '../editor/Editor';
import { startAutosave, type Autosave, type LoadedAutosave } from '../editor/autosave';
import { isUvttName, UVTT_EXTENSIONS } from '../core/import/uvtt';
import { readMapFile, saveMapFile } from '../editor/persistence';
import { PLAYER_QUERY, startPlayerBroadcast } from '../editor/playerSync';
import { MapView, type HoldMenu } from '../render/MapView';
import type { GeneratorKind } from '../core/procgen';
import { ExportDialog } from './ExportDialog';
import { OnlineDialog } from './OnlineDialog';
import { RevealStage, type RevealCard } from '../online/cards';
import { CardDialog } from './cards/CardDialog';
import { CardBanner } from './cards/CardBanner';
import { DoorRequests, MoveRequests } from './table/MoveRequests';
import { CloudDialog } from './CloudDialog';
import { AccountDialog } from './AccountDialog';
import { CLOUD_QUERY, CloudError, cloudRefFromUrl, loadFromCloud, setCurrentCloudMap } from '../online/cloud';
import { authErrorFromUrl, authStore, shouldStartAuth, startAuth } from '../online/auth';
import type { HostedRoom } from '../online/room';
import { GM_MARK, MarkBoard, shareGmAreas } from '../online/marks';
import { GenerateDialog } from './GenerateDialog';
import { NewMapDialog } from './NewMapDialog';
import { ExampleMapDialog } from './ExampleMapDialog';
import { StartDialog, type StartChoice } from './StartDialog';
import { ToolTip } from './ToolTip';
import { loadFirstUse, saveFirstUse, type FirstUse } from './firstUse';
import { VersionsDialog } from './VersionsDialog';
import { UpdateBanner } from './UpdateBanner';
import { useAppUpdate } from './useAppUpdate';
import { OfflineDialog } from './OfflineDialog';
import { ErrorReportDialog } from './ErrorReport';
import { buildReport, recordError, setPrivateWords } from '../core/errorReport';
import { megabytes, offlineStore, type OfflineState } from '../offline/offline';
import { ToolOptions } from './ToolOptions';
import { useRecentPicks } from './shell/Shelf';
import { useShortcuts } from './useShortcuts';
import { ItemMenu } from './ItemMenu';
import { clipSummary, PasteBar } from './PastePanel';
import { transformActions } from './TransformButtons';
import { AccessibilityDialog } from './a11y/AccessibilityDialog';
import { UiIcon } from './icons';
import { DiceTable } from '../table/DiceTable';
import { DiceFlash } from './table/TableDock';
import { topPathAt } from '../core/doc/paths';
import { TOOLS, type ToolId } from '../editor/Editor';
import { currentLayout, nextRegion, subscribeLayout } from './layout';
import { MenuButton, type MenuItem } from './shell/Menu';
import { MapSwitcher } from './shell/MapSwitcher';
import { ToolRail } from './shell/ToolRail';
import { SIDE_TABS, SidePanel, type SideTab } from './shell/SidePanel';
import { CommandPalette, type Command } from './shell/CommandPalette';
import { useMapThumbs } from './shell/useMapThumbs';
import { loadPanelPrefs, savePanelPrefs, type PanelPrefs } from './shell/panelPrefs';
import { TOOL_ICONS, ToolIcon } from './toolIcons';
import { SheetDialog } from './SheetDialog';
import { CombatDesk } from '../editor/combat';
import { AttackPicker, type AttackChoice } from './combat/AttackPicker';
import { CombatFeed } from './combat/CombatFeed';
import { NewTokenDialog } from './tokens/NewTokenDialog';
import type { CustomToken } from '../core/tokens/library';
import { useAmbience } from '../audio/useAmbience';
import { SOUNDS } from '../core/doc/sound';
import { SoundToggle } from './SoundPanel';
import { TabletBar, TabletQuick } from './shell/TabletBar';
import { coarsePointer, subscribePointer, tabletModeOn } from './shell/tabletMode';
import { useUnseenRolls } from './shell/SidePanel';
import './tablet.css';
import './combat/combat.css';

const View3DPanel = lazy(() => import('./View3DPanel').then((m) => ({ default: m.View3DPanel })));

export function App({ autosave, saved }: { autosave: Autosave; saved: LoadedAutosave }) {
  const hostRef = useRef<HTMLDivElement>(null);
  const viewRef = useRef<MapView | null>(null);
  const [editor] = useState(() => {
    const ed = new Editor();
    if (saved.campaign) ed.loadCampaign(saved.campaign);
    return ed;
  });
  const state = useSyncExternalStore(editor.subscribe, editor.getState);
  useRecentPicks(state);
  const ambience = useAmbience(editor, 'mestre');
  const [dice] = useState(() => new DiceTable('mestre'));
  /** Ataques, danos esperando o mestre e registro do combate. */
  const [combat] = useState(() => new CombatDesk(editor, dice));
  /** Ataque à espera de um alvo. */
  const [attack, setAttack] = useState<AttackChoice | null>(null);
  const closeAttack = useCallback(() => setAttack(null), []);
  /** Pontos e réguas dos jogadores da sala online. */
  const [marks] = useState(() => new MarkBoard(editor));
  /** Cartão de revelação: o que está na tela dos jogadores e o rascunho (não vai para o mapa). */
  const [reveal] = useState(() => new RevealStage());
  useSyncExternalStore(reveal.subscribe, reveal.getVersion);
  const [cardOpen, setCardOpen] = useState(false);
  const [cardDraft, setCardDraft] = useState<RevealCard>({ title: '', text: '' });
  const closeCard = useCallback(() => setCardOpen(false), []);
  const layout = useSyncExternalStore(subscribeLayout, currentLayout);
  const phone = layout === 'phone';
  const [prefs, setPrefs] = useState<PanelPrefs>(loadPanelPrefs);
  const coarse = useSyncExternalStore(subscribePointer, coarsePointer);
  const tablet = tabletModeOn(prefs.tablet, coarse, layout);
  /** Painéis fixos; no tablet, no modo tablet e no celular eles abrem por cima do mapa. */
  const desk = !tablet && (layout === 'wide' || layout === 'medium');
  /** Modo tablet: com Apontar ligado, o toque marca um ponto em vez de usar a ferramenta. */
  const [pointing, setPointing] = useState(false);
  /** Tablet e celular: um painel aberto por vez (gaveta ou folha). */
  const [overlay, setOverlay] = useState<'options' | 'side' | 'tools' | null>(null);
  useEffect(() => { setOverlay(null); }, [layout, tablet]);
  const updatePrefs = useCallback((patch: Partial<PanelPrefs>) => {
    setPrefs((p) => { const next = { ...p, ...patch }; savePanelPrefs(next); return next; });
  }, []);
  const optionsVisible = desk ? prefs.options : overlay === 'options';
  const sideVisible = desk ? prefs.side : overlay === 'side';
  const setOptionsVisible = useCallback((v: boolean) => {
    if (desk) updatePrefs({ options: v }); else setOverlay(v ? 'options' : null);
  }, [desk, updatePrefs]);
  const setSideVisible = useCallback((v: boolean) => {
    if (desk) updatePrefs({ side: v }); else setOverlay(v ? 'side' : null);
  }, [desk, updatePrefs]);
  const openSideTab = useCallback((tab: SideTab) => {
    updatePrefs({ sideTab: tab });
    if (desk) updatePrefs({ side: true }); else setOverlay('side');
    window.setTimeout(() => document.getElementById(`side-tab-${tab}`)?.focus(), 0);
  }, [desk, updatePrefs]);
  const [switcherOpen, setSwitcherOpen] = useState(false);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const closePalette = useCallback(() => setPaletteOpen(false), []);
  const [addMapOpen, setAddMapOpen] = useState(false);
  const [announcement, setAnnouncement] = useState('');
  const [saveState, setSaveState] = useState<{ at: number | null; pending: boolean; failed: boolean }>({ at: null, pending: false, failed: false });
  const [, setTick] = useState(0);
  const [sheetOpen, setSheetOpen] = useState(false);
  const closeSheet = useCallback(() => setSheetOpen(false), []);
  // Escolher o alvo é no mapa: a ficha e as gavetas saem da frente.
  const startAttack = useCallback((attackerId: string, index: number) => {
    setSheetOpen(false);
    setOverlay(null);
    setAttack({ attackerId, attack: index });
  }, []);
  /** Assistente de token: `edit` nulo cria um novo. Nulo = fechado. */
  const [tokenDialog, setTokenDialog] = useState<{ edit: CustomToken | null } | null>(null);
  const [hover, setHover] = useState<Cell | null>(null);
  const [zoom, setZoom] = useState(1);
  /** Toque longo no mapa (tablet e celular). */
  const [holdMenu, setHoldMenu] = useState<HoldMenu | null>(null);
  const closeHoldMenu = useCallback((focus: boolean) => {
    setHoldMenu(null);
    if (focus) hostRef.current?.querySelector('canvas')?.focus();
  }, []);
  const [newMapOpen, setNewMapOpen] = useState(false);
  const [exampleOpen, setExampleOpen] = useState(false);
  const closeExample = useCallback(() => setExampleOpen(false), []);
  const [firstUse, setFirstUse] = useState<FirstUse>(() => loadFirstUse(!!saved.campaign));
  const updateFirstUse = useCallback((change: (f: FirstUse) => Partial<FirstUse>) => {
    setFirstUse((f) => { const next = { ...f, ...change(f) }; saveFirstUse(next); return next; });
  }, []);
  /**
   * Tela de início: sozinha na primeira abertura (não há mapa a perder) ou pelo menu.
   * Quem chega por um link de mapa, ou com um salvamento que não abriu, vai direto ao editor.
   */
  const [start, setStart] = useState<'first' | 'menu' | null>(() => (
    !firstUse.welcomed && !saved.campaign && !saved.problem && !cloudRefFromUrl() ? 'first' : null
  ));
  const [startChoice, setStartChoice] = useState<StartChoice | null>(null);
  const closeStart = useCallback(() => {
    setStart(null);
    setStartChoice(null);
    updateFirstUse(() => ({ welcomed: true }));
  }, [updateFirstUse]);
  // Qualquer mapa aberto (novo, exemplo, arquivo, nuvem ou duplo clique no desktop) encerra a tela.
  useEffect(() => editor.onBeforeReplace(closeStart), [editor, closeStart]);
  const [versionsOpen, setVersionsOpen] = useState(false);
  const closeVersions = useCallback(() => setVersionsOpen(false), []);
  /** Aviso de falha ao salvar fechado pela pessoa (volta se falhar de novo depois de dar certo). */
  const [failHidden, setFailHidden] = useState(false);
  const [genOpen, setGenOpen] = useState(false);
  /** Tipos aceitos quando o gerador foi aberto pela seleção em área. */
  const [genArea, setGenArea] = useState<GeneratorKind[] | null>(null);
  const [exportOpen, setExportOpen] = useState(false);
  const [show3d, setShow3d] = useState(false);
  // Com o 3D na frente, o mapa 2D não gasta a placa de vídeo com efeitos.
  useEffect(() => { if (viewRef.current) viewRef.current.effectsPaused = show3d; }, [show3d]);
  const [onlineOpen, setOnlineOpen] = useState(false);
  const [cloudOpen, setCloudOpen] = useState(false);
  const [a11yOpen, setA11yOpen] = useState(false);
  const [offlineOpen, setOfflineOpen] = useState(false);
  const closeOffline = useCallback(() => setOfflineOpen(false), []);
  const offline = useSyncExternalStore(offlineStore.subscribe, offlineStore.get);
  const closeA11y = useCallback(() => setA11yOpen(false), []);
  /** Texto do relatório de erro aberto na janela. */
  const [report, setReport] = useState<string | null>(null);
  const closeReport = useCallback(() => setReport(null), []);
  const closeCloud = useCallback(() => setCloudOpen(false), []);
  const auth = useSyncExternalStore(authStore.subscribe, authStore.get);
  const [accountOpen, setAccountOpen] = useState<{ reason?: string; returnSearch?: string } | null>(null);
  const closeAccount = useCallback(() => setAccountOpen(null), []);
  /** Mapa do link que espera o login para abrir. */
  const pendingMapRef = useRef<string | null>(null);
  const [room, setRoom] = useState<{ code: string; peers: number; status: 'connecting' | 'online' | 'error' } | null>(null);
  const [hosted, setHosted] = useState<HostedRoom | null>(null);
  const roomRef = useRef<HostedRoom | null>(null);
  const openingRoom = useRef(false);
  const closeOnline = useCallback(() => setOnlineOpen(false), []);
  const openRoom = useCallback(async () => {
    if (openingRoom.current || roomRef.current) return;
    openingRoom.current = true;
    try {
      const { hostRoom } = await import('../online/room');
      let status: 'connecting' | 'online' | 'error' = 'connecting';
      const h = await hostRoom(editor, { onStatus: (s) => { status = s; setRoom((r) => (r ? { ...r, status: s } : r)); } }, dice, marks, reveal, combat);
      roomRef.current = h;
      // Conta só quem entrou, não quem espera na porta.
      h.seats.subscribe(() => {
        const peers = h.seats.seats.filter((s) => s.online).length;
        setRoom((r) => (r && r.code === h.code && r.peers !== peers ? { ...r, peers } : r));
      });
      setRoom({ code: h.code, peers: 0, status });
      setHosted(h);
    } catch (e) {
      recordError('sala online', e);
      setNotice({ text: 'Não foi possível abrir a sala. Confira a internet e tente de novo.', error: true });
      setOnlineOpen(false);
    } finally {
      openingRoom.current = false;
    }
  }, [editor, dice, marks, reveal]);
  const stopRoom = useCallback(() => {
    roomRef.current?.stop();
    roomRef.current = null;
    setHosted(null);
    setRoom(null);
  }, []);
  useEffect(() => () => roomRef.current?.stop(), []);
  const close3d = useCallback(() => setShow3d(false), []);
  const [lastGen, setLastGen] = useState<{ kind: GeneratorKind; seed: string } | null>(null);
  /** Um dos caminhos da tela de início está aberto por cima dela; ao cancelar, ela volta. */
  const coveringStart = newMapOpen || exampleOpen || genOpen || cloudOpen || !!accountOpen;
  const dialogOpen = start !== null || newMapOpen || exampleOpen || versionsOpen || genOpen || exportOpen || onlineOpen || cloudOpen || offlineOpen || a11yOpen || report !== null || !!accountOpen || paletteOpen || addMapOpen || cardOpen || tokenDialog !== null;
  const [notice, setNotice] = useState<{ text: string; error?: boolean; busy?: boolean } | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const importRef = useRef<HTMLInputElement>(null);
  const broadcastRef = useRef<ReturnType<typeof startPlayerBroadcast> | null>(null);

  const notify = useCallback((text: string, error = false) => setNotice({ text, error }), []);
  useEffect(() => {
    // "Importando…" fica até o resultado tomar o lugar dele.
    if (!notice || notice.busy) return;
    // O que apareceu como erro na tela também vai para o relatório.
    if (notice.error) recordError('aviso', notice.text);
    const t = window.setTimeout(() => setNotice(null), notice.error ? 6000 : 2500);
    return () => window.clearTimeout(t);
  }, [notice]);

  const wasOnline = useRef(true);
  useEffect(() => {
    if (offline.online === wasOnline.current) return;
    wasOnline.current = offline.online;
    notify(offline.online ? 'A internet voltou.' : 'Sem internet. Dá para continuar: o mapa segue sendo salvo neste aparelho.');
  }, [offline.online, notify]);

  /** Grava o que estiver pendente. Rejeita se o último salvamento falhou. */
  const savingRef = useRef<{ flush: () => Promise<void>; failed: boolean } | null>(null);
  const flushSave = useCallback(async () => {
    await savingRef.current?.flush();
    // O resultado chega por aviso, logo depois de a gravação terminar.
    await new Promise((r) => setTimeout(r, 0));
    if (savingRef.current?.failed) throw new Error('Não foi possível salvar o mapa.');
  }, []);
  const update = useAppUpdate(flushSave, notify);
  const [version, setVersion] = useState<string | null>(null);
  useEffect(() => { desktopVersion().then(setVersion, () => {}); }, []);

  useEffect(() => {
    const offPending = editor.onDocChange(() => setSaveState((st) => (st.pending ? st : { ...st, pending: true })));
    const saving = startAutosave(editor, autosave, (ok, pending) => {
      setSaveState(ok ? { at: Date.now(), pending, failed: false } : (st) => ({ ...st, pending, failed: true }));
      if (ok) setFailHidden(false);
      if (savingRef.current) savingRef.current.failed = !ok;
    });
    savingRef.current = { flush: saving.flush, failed: false };
    const offClose = beforeDesktopClose(saving.flush);
    const broadcast = startPlayerBroadcast(editor, dice, marks, reveal);
    const stopAreas = shareGmAreas(editor, marks);
    broadcastRef.current = broadcast;
    return () => { offPending(); offClose(); saving.stop(); savingRef.current = null; stopAreas(); broadcast.stop(); broadcastRef.current = null; };
  }, [editor, autosave, dice, marks, reveal]);

  useEffect(() => {
    if (saved.problem === 'damaged') {
      notify(saved.campaign
        ? 'O último salvamento estava com defeito, então abri a versão anterior mais recente.'
        : 'O último salvamento está com defeito e não abriu. Veja em Arquivo → Versões anteriores.', true);
    } else if (saved.problem === 'unreadable') {
      notify('O navegador não deixou ler o mapa salvo. Recarregue a página antes de começar a desenhar.', true);
    }
  }, [saved, notify]);

  const save = useCallback(async () => {
    try {
      if (await saveMapFile(editor.campaign())) notify(editor.maps.length > 1 ? `Campanha salva (${editor.maps.length} mapas)` : 'Mapa salvo');
    } catch (e) {
      recordError('salvar arquivo', e);
      notify('Não foi possível salvar o arquivo.', true);
    }
  }, [editor, notify]);

  const open = useCallback(() => fileRef.current?.click(), []);

  /** Abre um .rpgmap (troca a campanha) ou importa um mapa pronto (entra na campanha). */
  const openFile = async (file: File) => {
    try {
      if (!isUvttName(file.name)) {
        editor.loadCampaign(await readMapFile(file));
        setCurrentCloudMap(null);
        notify(`Aberto: ${file.name}`);
        return;
      }
      setNotice({ text: `Importando ${file.name}…`, busy: true });
      const { readUvttFile } = await import('./importMap');
      const { doc: map, counts } = await readUvttFile(file);
      if (editor.importMap(map) === 'replaced') setCurrentCloudMap(null);
      notify(`Importado: ${map.options.name} (${plural(counts.walls, 'parede', 'paredes')}, ${plural(counts.doors, 'porta', 'portas')} e ${plural(counts.lights, 'luz', 'luzes')})`);
    } catch (err) {
      recordError('abrir arquivo', err);
      notify((err as Error).message || 'Não foi possível abrir o arquivo.', true);
    }
  };

  // Link de mapa na nuvem (?mapa=id#chave ou ?mapa=id): abre o mapa e limpa o endereço.
  // Ao voltar de um link de e-mail, primeiro lê a sessão da conta do endereço.
  useEffect(() => {
    const ref = cloudRefFromUrl();
    const authError = authErrorFromUrl();
    const needAuth = shouldStartAuth() || (ref !== null && !ref.token);
    if (!ref && !needAuth) return;
    let cancelled = false;
    void (async () => {
      if (needAuth) await startAuth();
      if (cancelled) return;
      if (authError) notify(authError, true);
      if (!ref) return;
      history.replaceState(null, '', location.pathname);
      try {
        editor.loadCampaign(await loadFromCloud(ref.id, ref.token));
        notify(`Aberto da nuvem: ${editor.doc.options.name}`);
      } catch (e) {
        if (e instanceof CloudError && e.needsLogin) {
          pendingMapRef.current = ref.id;
          setAccountOpen({ reason: 'Entre na sua conta para abrir o mapa deste link.', returnSearch: `?${CLOUD_QUERY}=${ref.id}` });
        } else notify((e as Error).message || 'Não foi possível abrir o mapa da nuvem.', true);
      }
    })();
    return () => { cancelled = true; };
  }, [editor, notify]);

  // Depois de entrar, abre o mapa do link que estava esperando.
  useEffect(() => {
    const id = pendingMapRef.current;
    if (!auth.account || !id) return;
    pendingMapRef.current = null;
    loadFromCloud(id, null)
      .then((c) => { editor.loadCampaign(c); notify(`Aberto da nuvem: ${editor.doc.options.name}`); })
      .catch((e: Error) => notify(e.message || 'Não foi possível abrir o mapa da nuvem.', true));
  }, [auth.account, editor, notify]);

  // App de desktop: mapa aberto com duplo clique num arquivo .rpgmap. Logo depois de
  // uma atualização, continua do mapa salvo (o arquivo pode ser mais antigo que ele).
  useEffect(() => {
    finishDesktopUpdate()
      .then((updated) => {
        if (updated) notify(`Atlas Board atualizado para a versão ${updated}`);
        return updated ? null : initialDesktopMap();
      })
      .then((file) => {
        if (!file) return;
        editor.loadCampaign(parseCampaign(file.text));
        setCurrentCloudMap(null);
        notify(`Aberto: ${file.name}`);
      })
      .catch((e: Error) => notify(e.message || 'Não foi possível abrir o arquivo.', true));
  }, [editor, notify]);

  const openExample = async () => {
    setExampleOpen(false);
    try {
      const { exampleCampaign } = await import('../core/doc/exampleMap');
      editor.loadCampaign(exampleCampaign());
      setCurrentCloudMap(null);
      notify(`Aberto: ${editor.doc.options.name}`);
    } catch (e) {
      recordError('mapa de exemplo', e);
      notify('Não foi possível abrir o mapa de exemplo.', true);
    }
  };

  const pickStart = (choice: StartChoice) => {
    setStartChoice(choice);
    if (choice === 'blank') setNewMapOpen(true);
    else if (choice === 'generate') setGenOpen(true);
    else if (choice === 'cloud') openCloud();
    else if (choice === 'file') open();
    else if (start === 'first') void openExample();
    else setExampleOpen(true);
  };

  const openPlayerWindow = () => {
    if (isDesktop()) {
      openDesktopPlayerWindow(`${location.origin}${location.pathname}?${PLAYER_QUERY}`)
        .catch((e) => { recordError('janela dos jogadores', e); notify('Não foi possível abrir a janela dos jogadores.', true); });
      return;
    }
    window.open(`${location.pathname}?${PLAYER_QUERY}`, 'atlas-board-jogadores', 'popup,width=1280,height=800');
  };

  const showArea = useCallback(() => {
    const rect = viewRef.current?.visibleRect();
    if (editor.doc !== editor.playerDoc) {
      notify(`Os jogadores estão em ${editor.playerDoc.options.name}. Use "Levar os jogadores para este mapa" primeiro.`, true);
    } else if (rect && broadcastRef.current) {
      broadcastRef.current.showView(rect);
      roomRef.current?.showView(rect);
      notify('Os jogadores agora veem esta área');
    }
  }, [editor, notify]);

  /** F6 / Shift+F6: pula entre as regiões da tela. */
  const cycleRegion = useCallback((back: boolean) => {
    const els = [...document.querySelectorAll<HTMLElement>('[data-region]')].filter((el) => el.offsetParent !== null || el.getClientRects().length > 0);
    const visible = els.map((el) => el.dataset.region!);
    const cur = (document.activeElement as HTMLElement | null)?.closest<HTMLElement>('[data-region]')?.dataset.region ?? null;
    const next = nextRegion(cur, visible, back);
    const el = els.find((e) => e.dataset.region === next);
    if (!el) return;
    const target = next === 'map'
      ? el.querySelector<HTMLElement>('canvas')
      : el.querySelector<HTMLElement>('[role="radio"][tabindex="0"], [role="tab"][tabindex="0"]')
        // O primeiro botão pode ser só do celular e estar escondido: esse não recebe foco.
        ?? [...el.querySelectorAll<HTMLElement>('button:not([disabled]):not([tabindex="-1"]), input:not([disabled]), select, textarea, [tabindex="0"]')].find((b) => b.getClientRects().length > 0);
    (target ?? el).focus();
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (dialogOpen) return;
      if (e.key === 'F6') { e.preventDefault(); cycleRegion(e.shiftKey); return; }
      // Alt+1…9: vai direto ao mapa da campanha.
      if (e.altKey && !e.ctrlKey && !e.metaKey && /^Digit[1-9]$/.test(e.code)) {
        const m = editor.maps[Number(e.code.slice(5)) - 1];
        if (m) { e.preventDefault(); editor.switchMap(m.id); }
        return;
      }
      if (!(e.ctrlKey || e.metaKey)) return;
      const k = e.key.toLowerCase();
      if (e.altKey) {
        const tab = SIDE_TABS.find((t) => e.code === `Key${t.key}`);
        if (e.code === 'KeyA') { e.preventDefault(); setA11yOpen(true); }
        else if (e.code === 'KeyM') { e.preventDefault(); setSwitcherOpen(true); }
        else if (tab) { e.preventDefault(); openSideTab(tab.id); }
        return;
      }
      if (k === 's') { e.preventDefault(); void save(); }
      else if (k === 'o') { e.preventDefault(); open(); }
      else if (k === 'k') { e.preventDefault(); setPaletteOpen(true); }
      else if (e.key === '[') { e.preventDefault(); setOptionsVisible(!optionsVisible); }
      else if (e.key === ']') { e.preventDefault(); setSideVisible(!sideVisible); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [save, open, dialogOpen, cycleRegion, editor, openSideTab, optionsVisible, sideVisible, setOptionsVisible, setSideVisible]);

  // Tablet e celular: Esc fecha a gaveta ou a folha aberta.
  useEffect(() => {
    if (!overlay) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || dialogOpen) return;
      const inside = (document.activeElement as HTMLElement | null)?.closest('[data-region]');
      if (inside && inside.getAttribute('data-region') === 'map') return;
      setOverlay(null);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [overlay, dialogOpen]);

  // Anuncia a troca de mapa e onde estão os jogadores (leitor de tela).
  const announced = useRef<string | null>(null);
  useEffect(() => {
    const key = `${editor.doc.id}|${editor.playerDoc.id}`;
    if (announced.current === null) { announced.current = key; return; }
    if (announced.current === key) return;
    announced.current = key;
    const here = editor.doc.options.name;
    const players = editor.playerDoc.options.name;
    setAnnouncement(`Mapa aberto: ${here}. ${editor.doc === editor.playerDoc ? 'Os jogadores estão neste mapa.' : `Os jogadores estão em ${players}.`}`);
  }, [editor, state.campaignVersion, state.docVersion]);

  // "Salvo há 20 s" se atualiza sozinho.
  useEffect(() => {
    const t = window.setInterval(() => setTick((n) => n + 1), 10_000);
    return () => window.clearInterval(t);
  }, []);

  useEffect(() => {
    const view = new MapView(editor, { onHoverCell: setHover, onZoomChange: setZoom, onAnnounce: setAnnouncement, onHoldMenu: setHoldMenu });
    viewRef.current = view;
    // Acesso pelo console do navegador (e pelos testes de ponta a ponta).
    (window as unknown as { atlas?: unknown }).atlas = { editor, view };
    void view.mount(hostRef.current!);
    return () => {
      view.destroy();
      viewRef.current = null;
    };
  }, [editor]);

  useShortcuts(editor, !dialogOpen);
  // Outra ferramenta (pela barra, pelo menu ou pelo teclado) desliga o Apontar.
  useEffect(() => { setPointing(false); }, [state.tool, tablet]);
  useEffect(() => {
    const view = viewRef.current;
    if (!view || !pointing) return;
    view.marker = {
      mode: 'apontar',
      ping: (p) => {
        const map = editor.doc.id;
        const mark = marks.put({ type: 'mark', id: GM_MARK, kind: 'ping', map, a: p, b: p }, 'Mestre');
        if (mark) marks.relay(mark);
      },
      // O mestre mede com a Régua; aqui só se aponta.
      start: () => false, dragTo: () => {}, drop: () => {}, cancel: () => {},
    };
    editor.hover(null);
    view.refreshCursor();
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setPointing(false); };
    window.addEventListener('keydown', onKey);
    return () => { window.removeEventListener('keydown', onKey); view.marker = null; view.refreshCursor(); };
  }, [pointing, editor, marks]);
  const unseenRolls = useUnseenRolls(dice, sideVisible && prefs.sideTab === 'dados');
  useEffect(() => editor.onWarn((text) => notify(text, true)), [editor, notify]);
  useEffect(() => { if (state.clipboard) notify(`Copiado: ${clipSummary(state.clipboard)}`); }, [state.clipboard, notify]);
  // No tablet e no celular, a gaveta sai da frente do mapa para escolher onde soltar.
  useEffect(() => { if (state.placing) setOverlay(null); }, [state.placing]);
  const thumbs = useMapThumbs(viewRef, editor, state);

  const doc = editor.doc;
  const opts = doc.options;
  const hoverLevel = hover ? doc.elevation.getCell(hover) - ELEV_ZERO : 0;
  const hoverCover = hover ? doc.sheets.coverAt(hover.col, hover.row) : 0;
  const hoverPath = hover && !hoverCover ? topPathAt(doc.paths.all(), doc.grid.cellSize, doc.grid.cellToWorld(hover)) : undefined;
  const hoverTerrain = hover ? TERRAINS.find((t) => t.id === (hoverCover || (hoverPath?.terrain ?? doc.terrain.getCell(hover))))?.name ?? 'Vazio' : null;
  const focusPoint = useCallback((p: { x: number; y: number }) => viewRef.current?.centerOn(p), []);
  const openCloud = useCallback(() => { void startAuth(); setCloudOpen(true); }, []);

  // Nomes que a pessoa escreveu ficam fora do relatório de erro.
  setPrivateWords(() => [
    ...editor.maps.flatMap((m) => [m.options.name, ...m.tokens.all().map((t) => t.name)]),
    ...(roomRef.current?.seats.seats.map((s) => s.name) ?? []),
    ...(auth.account ? [auth.account.email, auth.account.email.split('@')[0]] : []),
  ]);
  const openReport = () => setReport(buildReport([
    ['Ferramenta', state.tool],
    ['Mapa', `${doc.grid.kind}, ${doc.grid.cols}×${doc.grid.rows}`],
    ['Mapas na campanha', editor.maps.length],
    ['Tokens neste mapa', doc.tokens.all().length],
    ['Vista 3D', show3d ? 'aberta' : 'fechada'],
    ['Modo tablet', tablet ? 'ligado' : 'desligado'],
    ['Sala online', room ? `${room.status}, ${room.peers} na sala` : 'fechada'],
    ['Conta', auth.account ? 'com login' : 'sem login'],
    ['Salvamento no navegador', saveState.failed ? 'falhando' : 'normal'],
  ]));

  const fileItems: MenuItem[] = [
    { id: 'new', label: 'Novo mapa', icon: 'scroll', title: 'Começa uma campanha nova (substitui a atual)', onSelect: () => setNewMapOpen(true) },
    { id: 'gen', label: 'Gerar', icon: 'dice', title: 'Gerar masmorra, caverna ou região a partir de uma semente', onSelect: () => setGenOpen(true) },
    { id: 'example', label: 'Abrir mapa de exemplo', icon: 'maps', title: 'Uma estalagem com adega, personagens e névoa para testar o app (substitui o mapa atual)', onSelect: () => setExampleOpen(true) },
    { id: 'start', label: 'Primeiros passos', icon: 'portal', title: 'Os caminhos para começar um mapa e as dicas das ferramentas', onSelect: () => setStart('menu') },
    { id: 'open', label: 'Abrir', icon: 'chest', hint: 'Ctrl+O', separatorBefore: true, title: 'Abrir arquivo .rpgmap', onSelect: open },
    { id: 'import', label: 'Importar mapa pronto', icon: 'maps', title: 'Mapa do Dungeondraft e de outros programas (.dd2vtt, .uvtt ou .df2vtt), com paredes, portas e luzes. Entra como um mapa novo na campanha', onSelect: () => importRef.current?.click() },
    { id: 'save', label: 'Salvar', icon: 'quill', hint: 'Ctrl+S', title: 'Salvar arquivo .rpgmap', onSelect: () => void save() },
    { id: 'versions', label: 'Versões anteriores', icon: 'scroll', title: 'Cópias que o app guarda sozinho neste navegador, para voltar atrás', onSelect: () => setVersionsOpen(true) },
    { id: 'cloud', label: 'Nuvem', icon: 'cloud', title: 'Salvar e abrir mapas na nuvem, para continuar em outro computador', onSelect: openCloud },
    { id: 'export', label: 'Exportar', icon: 'export', separatorBefore: true, title: 'Imagem, arquivo para mesa virtual ou PDF para imprimir', onSelect: () => setExportOpen(true) },
    ...(offline.phase !== 'unsupported' ? [{ id: 'offline', label: 'Usar sem internet', icon: 'download' as const, hint: offlineHint(offline), title: 'Guardar o app neste navegador para abrir sem internet, e instalar', onSelect: () => setOfflineOpen(true) }] : []),
    ...(isDesktop() ? [{ id: 'update', label: 'Procurar atualizações', icon: 'portal' as const, hint: version ? `v${version}` : undefined, separatorBefore: true, title: 'Ver se há uma versão nova do app e instalar', onSelect: () => void update.look(true) }] : []),
    { id: 'report', label: 'Copiar relatório de erro', icon: 'quill', separatorBefore: true, title: 'Um texto com a versão e os erros, sem dados pessoais, para colar numa conversa', onSelect: openReport },
  ];
  const liveItems: MenuItem[] = [
    { id: 'window', label: 'Janela dos jogadores', icon: 'players', title: 'Abre uma janela só com o mapa e a névoa opaca, para mostrar aos jogadores', onSelect: openPlayerWindow },
    { id: 'area', label: 'Mostrar esta área', icon: 'eye', title: 'A janela dos jogadores passa a mostrar exatamente a área que você está vendo', onSelect: showArea },
    { id: 'room', label: 'Sala online', icon: 'portal', hint: room ? `${room.peers} online` : undefined, title: 'Sala online: os jogadores abrem um link e veem o mapa ao vivo', onSelect: () => setOnlineOpen(true) },
    { id: 'card', label: 'Cartão de revelação', icon: 'scroll', title: 'Mostrar uma imagem ou um texto em tela cheia para os jogadores', onSelect: () => setCardOpen(true) },
    ...(reveal.card ? [{ id: 'card-hide', label: 'Recolher o cartão', icon: 'close' as const, onSelect: () => reveal.hide() }] : []),
    { id: 'players', label: 'Levar os jogadores para este mapa', icon: 'maps', separatorBefore: true, disabled: doc === editor.playerDoc, onSelect: () => editor.showMapToPlayers() },
  ];
  if (!phone) {
    liveItems.push({
      id: 'tablet', label: tablet ? 'Sair do modo tablet' : 'Ligar modo tablet', icon: 'sliders', separatorBefore: true,
      title: 'Barra de ferramentas embaixo, com névoa, régua, apontar e iniciativa, para mestrar com o dedo',
      onSelect: () => updatePrefs({ tablet: !tablet }),
    });
  }
  const accountName = auth.account ? auth.account.email.split('@')[0] : 'Entrar';
  const phoneMenu: MenuItem[] = [
    ...fileItems,
    { id: 'undo', label: 'Desfazer', icon: 'undo', hint: 'Ctrl+Z', separatorBefore: true, disabled: !state.canUndo, onSelect: () => editor.undo() },
    { id: 'redo', label: 'Refazer', icon: 'redo', disabled: !state.canRedo, onSelect: () => editor.redo() },
    ...liveItems.map((it, i) => ({ ...it, separatorBefore: i === 0 })),
    { id: 'search', label: 'Buscar ação', icon: 'search', separatorBefore: true, onSelect: () => setPaletteOpen(true) },
    { id: 'account', label: auth.account ? `Conta: ${accountName}` : 'Entrar ou criar conta', icon: 'user', onSelect: () => setAccountOpen({}) },
    { id: 'a11y', label: 'Acessibilidade e atalhos', icon: 'access', onSelect: () => setA11yOpen(true) },
  ];

  const commands: Command[] = [
    ...TOOLS.map((t): Command => ({ id: `tool-${t.id}`, label: t.name, group: 'Ferramenta', hint: t.key.toUpperCase(), run: () => editor.setTool(t.id) })),
    ...editor.maps.map((m, i): Command => ({ id: `map-${m.id}`, label: `Abrir ${m.options.name}`, group: 'Mapa', hint: i < 9 ? `Alt+${i + 1}` : undefined, keywords: 'trocar mapa campanha', run: () => editor.switchMap(m.id) })),
    ...TERRAINS.map((t, i): Command => ({
      id: `terrain-${t.id}`, label: t.name, group: 'Terreno', hint: i < 9 ? String(i + 1) : undefined, keywords: 'pintar pincel',
      run: () => { const tl = editor.getState().tool; if (tl !== 'brush' && tl !== 'bucket') editor.setTool('brush'); editor.setTerrain(t.id); },
    })),
    ...fileItems.map((it): Command => ({ id: `file-${it.id}`, label: it.label, group: 'Arquivo', hint: it.hint, keywords: it.title, run: it.onSelect })),
    ...liveItems.filter((it) => !it.disabled).map((it): Command => ({ id: `live-${it.id}`, label: it.label, group: 'Mesa ao vivo', keywords: it.title, run: it.onSelect })),
    { id: 'add-map', label: 'Adicionar mapa à campanha', group: 'Campanha', keywords: 'novo criar', run: () => setAddMapOpen(true) },
    ...SIDE_TABS.map((t): Command => ({ id: `tab-${t.id}`, label: `Abrir ${t.name}`, group: 'Painel', hint: `Ctrl+Alt+${t.key}`, keywords: t.id === 'dados' ? 'rolar rolagem' : t.id === 'iniciativa' ? 'combate turno' : '', run: () => openSideTab(t.id) })),
    ...[{ id: null, name: 'Nenhum' }, ...SOUNDS].map((s): Command => ({ id: `sound-${s.id}`, label: `Som ambiente: ${s.name}`, group: 'Som', keywords: 'música barulho áudio volume', run: () => editor.setSound({ id: s.id }) })),
    ...(editor.hasSelection ? [
      { id: 'copy', label: 'Copiar seleção', group: 'Editar', hint: 'Ctrl+C', run: () => { editor.copySelection(); } },
      { id: 'duplicate', label: 'Duplicar seleção', group: 'Editar', hint: 'Ctrl+D', keywords: 'copiar clonar', run: () => { editor.duplicateSelection(); } },
    ] : []),
    ...(editor.canTransform ? transformActions(editor.turnStep).map((a): Command => ({
      id: `transform-${a.op}`, label: a.label, group: 'Editar', hint: a.key, keywords: 'espelhar inverter virar rotação simetria', run: () => { editor.transform(a.op); },
    })) : []),
    { id: 'scatter', label: 'Espalhar objetos', group: 'Ferramenta', keywords: 'floresta árvores pedras destroços pincel carimbo', run: () => { editor.setTool('object'); editor.setScatter({ on: true }); } },
    ...(state.clipboard ? [{ id: 'paste', label: 'Colar', group: 'Editar', hint: 'Ctrl+V', run: () => { editor.startPaste(); } }] : []),
    ...([['rect', 'Retângulo'], ['ellipse', 'Círculo'], ['line', 'Linha'], ['free', 'Livre']] as const).map(([s, label]): Command => ({
      id: `paint-${s}`, label: `Pincel: ${label}`, group: 'Forma', keywords: 'terreno pintar desenhar', run: () => { editor.setTool('brush'); editor.setPaintShape(s); },
    })),
    ...([['line', 'Parede reta'], ['rect', 'Sala'], ['ellipse', 'Sala redonda']] as const).map(([s, label]): Command => ({
      id: `wall-${s}`, label, group: 'Forma', keywords: 'parede retângulo círculo torre', run: () => { editor.setTool('wall'); editor.setWallShape(s); },
    })),
    { id: 'fit', label: 'Enquadrar o mapa', group: 'Ver', hint: '0', run: () => viewRef.current?.fitToMap() },
    { id: 'grid', label: state.showGrid ? 'Ocultar grid' : 'Mostrar grid', group: 'Ver', run: () => editor.setShowGrid(!state.showGrid) },
    { id: '3d', label: show3d ? 'Voltar ao 2D' : 'Ver em 3D', group: 'Ver', run: () => setShow3d((v) => !v) },
    { id: 'a11y', label: 'Acessibilidade e atalhos', group: 'Ajuda', hint: 'Ctrl+Alt+A', run: () => setA11yOpen(true) },
    { id: 'account', label: auth.account ? 'Minha conta' : 'Entrar ou criar conta', group: 'Conta', run: () => setAccountOpen({}) },
  ];

  const toolInfo = TOOLS.find((t) => t.id === state.tool)!;
  const onPickTool = (_t: ToolId, same: boolean) => {
    setPointing(false);
    if (phone || tablet) setOverlay(null);
    else if (layout === 'compact' && same) setOverlay((o) => (o === 'options' ? null : 'options'));
  };
  const savedLabel = saveState.failed
    ? 'Não foi possível salvar no navegador'
    : saveState.pending
      ? 'Salvando…'
      : saveState.at
        ? `Salvo há ${ago(saveState.at)}`
        : 'Salvo no navegador';

  return (
    <div className="app shell" data-tablet={tablet || undefined} data-options={optionsVisible ? 'open' : 'closed'} data-side={sideVisible ? 'open' : 'closed'} data-overlay={overlay ?? undefined}>
      <header className="topbar" data-region="banner">
        <div className="tb-start">
          <div className="toolbar only-phone">
            <MenuButton className="icon-only" label="Menu" title="Arquivo, mesa ao vivo, conta e acessibilidade" items={phoneMenu}>
              <UiIcon name="menu" size={20} />
            </MenuButton>
          </div>
          <div className="brand">
            <img src="./favicon.svg" alt="" width={22} height={22} />
            <span>Atlas Board</span>
          </div>
          <div className="toolbar hide-phone" role="toolbar" aria-label="Arquivo e histórico">
            <MenuButton items={fileItems} title="Novo, gerar, exemplo, abrir, salvar, nuvem e exportar">
              <UiIcon name="scroll" /><span className="btn-label">Arquivo</span><UiIcon name="chevronDown" size={14} />
            </MenuButton>
            <button onClick={() => editor.undo()} disabled={!state.canUndo} title="Desfazer (Ctrl+Z)" aria-label="Desfazer"><UiIcon name="undo" /></button>
            <button onClick={() => editor.redo()} disabled={!state.canRedo} title="Refazer (Ctrl+Shift+Z)" aria-label="Refazer"><UiIcon name="redo" /></button>
          </div>
        </div>
        <MapSwitcher editor={editor} state={state} thumbs={thumbs} open={switcherOpen} onOpenChange={setSwitcherOpen} onAddMap={() => setAddMapOpen(true)} />
        <div className="tb-end toolbar" role="toolbar" aria-label="Mesa e visualização">
          <button className="search-btn hide-phone" onClick={() => setPaletteOpen(true)} title="Buscar qualquer ação, ferramenta, terreno ou mapa (Ctrl+K)" aria-keyshortcuts="Control+K">
            <UiIcon name="search" /><span className="btn-label">Buscar ação</span><kbd className="btn-label" aria-hidden="true">Ctrl K</kbd>
          </button>
          <MenuButton
            className={`hide-phone${room ? ' active live' : ''}`}
            items={liveItems}
            align="end"
            label={room ? `Mesa ao vivo, sala online com ${room.peers} ${room.peers === 1 ? 'jogador' : 'jogadores'}` : 'Mesa ao vivo'}
            title="Janela dos jogadores, mostrar área e sala online"
          >
            <UiIcon name="players" /><span className="btn-label">Mesa ao vivo</span>
            {room && <span className="chip chip-live">{room.peers} online</span>}
            <UiIcon name="chevronDown" size={14} />
          </MenuButton>
          <button
            onClick={() => setShow3d((v) => !v)}
            aria-pressed={show3d}
            className={show3d ? 'active' : ''}
            aria-label="Ver em 3D"
            title="Ver o mapa em 3D (paredes com altura, objetos em volume e miniaturas)"
          >
            <UiIcon name="cube" /><span className="btn-label">3D</span>
          </button>
          <span className="sep hide-phone" />
          <button
            onClick={() => setAccountOpen({})}
            className="account-btn hide-phone"
            data-testid="account-button"
            title={auth.account ? `Conta: ${auth.account.email}` : 'Entrar ou criar conta (opcional)'}
          >
            <UiIcon name="user" /><span className="btn-label">{accountName}</span>
          </button>
          <button
            className="icon-only hide-phone"
            onClick={() => setA11yOpen(true)}
            aria-label="Acessibilidade"
            title="Acessibilidade: tamanho, fonte, contraste, cores e atalhos (Ctrl+Alt+A)"
          >
            <UiIcon name="access" size={20} />
          </button>
        </div>
        <input
          ref={fileRef}
          type="file"
          accept={['.rpgmap', ...UVTT_EXTENSIONS, 'application/json'].join(',')}
          hidden
          data-testid="open-file"
          onChange={(e) => {
            const file = e.target.files?.[0];
            e.target.value = '';
            if (!file) return;
            closeStart();
            void openFile(file);
          }}
        />
        <input
          ref={importRef}
          type="file"
          accept={UVTT_EXTENSIONS.join(',')}
          hidden
          data-testid="import-map"
          onChange={(e) => {
            const file = e.target.files?.[0];
            e.target.value = '';
            if (file) void openFile(file);
          }}
        />
      </header>

      <nav className="rail" aria-label="Ferramentas" data-region="tools" data-open={overlay === 'tools' || undefined}>
        {(phone || tablet) && (
          <header className="pane-header">
            <h2>Ferramentas</h2>
            <button className="pane-close" onClick={() => setOverlay(null)} aria-label="Fechar ferramentas"><UiIcon name="close" /></button>
          </header>
        )}
        <ToolRail
          editor={editor}
          tool={state.tool}
          onPick={onPickTool}
          onToggleOptions={phone || tablet ? undefined : () => setOptionsVisible(!optionsVisible)}
          optionsOpen={optionsVisible}
        />
        {tablet && (
          <div className="more-extra link-list">
            {SIDE_TABS.filter((t) => t.id !== 'iniciativa').map((t) => (
              <button key={t.id} type="button" onClick={() => openSideTab(t.id)}><UiIcon name={t.icon} />{t.name}</button>
            ))}
            <button type="button" onClick={() => updatePrefs({ tablet: false })}><UiIcon name="close" />Sair do modo tablet</button>
          </div>
        )}
      </nav>

      <aside className="options" aria-labelledby="options-title" data-region="options" hidden={!optionsVisible}>
        <ToolOptions editor={editor} ambience={ambience} state={state} onOpenSheet={() => setSheetOpen(true)} onTokenDialog={(edit) => setTokenDialog({ edit })} onCollapse={() => setOptionsVisible(false)} onGenerateArea={() => { setGenArea(editor.areaGenerators().kinds); setGenOpen(true); }} />
      </aside>

      <div className="stage-area">
        <main className="stage" ref={hostRef} aria-label="Mapa" data-region="map" />
        <div className="stage-controls" role="toolbar" aria-label="Zoom, grid e som">
          <button onClick={() => viewRef.current?.zoomOut()} title="Diminuir zoom (−)" aria-label="Diminuir zoom"><span aria-hidden="true">−</span></button>
          <span className="zoom" data-testid="zoom-label" aria-live="off">{Math.round(zoom * 100)}%</span>
          <button onClick={() => viewRef.current?.zoomIn()} title="Aumentar zoom (+)" aria-label="Aumentar zoom"><span aria-hidden="true">+</span></button>
          <button onClick={() => viewRef.current?.fitToMap()} title="Enquadrar mapa (0)" aria-label="Enquadrar"><UiIcon name="frame" /></button>
          <button onClick={() => editor.setShowGrid(!state.showGrid)} aria-pressed={state.showGrid} className={state.showGrid ? 'active' : ''} title="Mostrar ou ocultar o grid" aria-label="Grid">
            <UiIcon name="grid" />
          </button>
          <SoundToggle ambience={ambience} />
        </div>
        <ToolTip
          tool={state.tool}
          firstUse={firstUse}
          hidden={dialogOpen || sheetOpen || !!attack || show3d || !!state.placing || (!desk && overlay !== null)}
          onSeen={(t) => updateFirstUse((f) => ({ seen: [...f.seen, t] }))}
          onOff={() => { updateFirstUse(() => ({ tips: false })); notify('Dicas desligadas. Para ligar de novo: Arquivo → Primeiros passos.'); }}
        />
        {reveal.card && <CardBanner card={reveal.card} onEdit={() => setCardOpen(true)} onHide={() => reveal.hide()} />}
        {tablet && !show3d && !state.placing && overlay === null && (
          <TabletQuick
            editor={editor}
            state={state}
            pointing={pointing}
            apart={doc === editor.playerDoc ? null : editor.playerDoc.options.name}
            onOptions={() => setOverlay((o) => (o === 'options' ? null : 'options'))}
          />
        )}
        {attack && <AttackPicker key={`${attack.attackerId}:${attack.attack}`} editor={editor} desk={combat} choice={attack} onClose={closeAttack} notify={notify} />}
        {holdMenu && <ItemMenu editor={editor} state={state} menu={holdMenu} onClose={closeHoldMenu} />}
        {state.placing && <PasteBar editor={editor} clip={state.placing} />}
        {show3d && viewRef.current && (
          <Suspense fallback={null}>
            <View3DPanel editor={editor} view={viewRef.current} showGrid={state.showGrid} showEffects={state.layers.effects.visible} showLabels={state.layers.labels.visible} showTokens={state.layers.tokens.visible} docVersion={state.docVersion} onClose={close3d} />
          </Suspense>
        )}
      </div>

      <aside className="side" aria-label="Campanha e mesa" data-region="side">
        <SidePanel
          editor={editor}
          state={state}
          dice={dice}
          thumbs={thumbs}
          tab={prefs.sideTab}
          open={sideVisible}
          onTab={(t) => updatePrefs({ sideTab: t })}
          onToggle={setSideVisible}
          onFocusPoint={focusPoint}
          onFocusToken={focusPoint}
          combat={combat}
          onAttack={startAttack}
          mode={desk ? 'panel' : phone ? 'sheet' : 'drawer'}
        />
      </aside>

      <footer className="statusbar" data-region="status">
        <span data-testid="map-info">
          {opts.name} · {opts.cols}×{opts.rows} · grid {opts.gridKind === 'hex' ? 'hexagonal' : 'quadrado'} · 1 célula ={' '}
          {opts.cellMeters.toLocaleString('pt-BR')} m
        </span>
        <span data-testid="hover-cell">
          {hover ? `Célula ${hover.col + 1}, ${hover.row + 1} · ${hoverTerrain}${hoverLevel ? ` · altura ${hoverLevel > 0 ? '+' : ''}${hoverLevel}` : ''}` : 'Passe o mouse ou use as setas no mapa'}
        </span>
        {saveState.failed ? (
          <button className="save-state failed" onClick={() => void save()} title="Salve o arquivo para não perder o mapa" data-testid="save-state">
            <span className="dot" aria-hidden="true" />{savedLabel}: salvar arquivo
          </button>
        ) : (
          <span className={`save-state${saveState.pending ? ' pending' : ''}`} data-testid="save-state" title="O mapa é guardado neste navegador a cada mudança">
            <span className="dot" aria-hidden="true" />{savedLabel}
          </span>
        )}
        {!offline.online && (
          <span data-testid="net-state" title="Sala online, nuvem e conta voltam a funcionar quando a internet voltar">Sem internet</span>
        )}
        <span className="spacer" />
        <span data-testid="content-counts" className="hide-compact">
          {plural(doc.walls.size, 'parede', 'paredes')} · {plural(doc.objects.size, 'objeto', 'objetos')} · {plural(doc.tokens.size, 'token', 'tokens')}
        </span>
        <button className="status-link" onClick={() => setA11yOpen(true)} title="Lista de atalhos de teclado">Atalhos</button>
      </footer>

      {tablet && (
        <TabletBar
          editor={editor}
          state={state}
          pointing={pointing}
          onPointing={setPointing}
          optionsOpen={overlay === 'options'}
          onOptions={(open) => setOverlay(open ? 'options' : null)}
          initiativeOpen={overlay === 'side' && prefs.sideTab === 'iniciativa'}
          onInitiative={() => (overlay === 'side' && prefs.sideTab === 'iniciativa' ? setOverlay(null) : openSideTab('iniciativa'))}
          moreOpen={overlay === 'tools'}
          onMore={() => setOverlay(overlay === 'tools' ? null : 'tools')}
          unseen={unseenRolls}
        />
      )}

      {phone && (
        <nav className="bottombar" aria-label="Painéis" data-region="bottom">
          <button aria-expanded={overlay === 'tools'} className={overlay === 'tools' ? 'active' : ''} onClick={() => setOverlay(overlay === 'tools' ? null : 'tools')} aria-label={`Ferramenta: ${toolInfo.name}`}>
            <ToolIcon d={TOOL_ICONS[state.tool]} /><span aria-hidden="true">{toolInfo.name}</span>
          </button>
          <button aria-expanded={overlay === 'options'} className={overlay === 'options' ? 'active' : ''} onClick={() => setOverlay(overlay === 'options' ? null : 'options')}>
            <UiIcon name="sliders" /><span>Opções</span>
          </button>
          {(['campanha', 'dados', 'camadas'] as const).map((t) => {
            const info = SIDE_TABS.find((x) => x.id === t)!;
            const on = overlay === 'side' && prefs.sideTab === t;
            return (
              <button key={t} aria-expanded={on} className={on ? 'active' : ''} onClick={() => (on ? setOverlay(null) : openSideTab(t))}>
                <UiIcon name={info.icon} /><span>{t === 'dados' ? 'Mesa' : info.name}</span>
              </button>
            );
          })}
        </nav>
      )}

      <div className="sr-only" role="status" aria-live="polite" data-testid="announcer">{announcement}</div>
      {paletteOpen && <CommandPalette commands={commands} onClose={closePalette} />}
      {addMapOpen && (
        <NewMapDialog
          title="Novo mapa na campanha"
          warning={null}
          defaultName={`Mapa ${editor.maps.length + 1}`}
          onCancel={() => setAddMapOpen(false)}
          onCreate={(o) => { setAddMapOpen(false); editor.addMap(o); }}
        />
      )}
      <DiceFlash dice={dice} />
      <div className="move-requests">
        {hosted && <DoorRequests door={hosted.door} />}
        {hosted && <MoveRequests seats={hosted.seats} editor={editor} />}
        <CombatFeed desk={combat} />
      </div>
      {tokenDialog && <NewTokenDialog editor={editor} dice={dice} edit={tokenDialog.edit} notify={notify} onClose={() => setTokenDialog(null)} />}
      {sheetOpen && <SheetDialog editor={editor} dice={dice} onClose={closeSheet} notify={notify} onAttack={startAttack} />}
      {notice && (
        <div className={`notice${notice.error ? ' error' : ''}`} role={notice.error ? 'alert' : 'status'} data-testid="notice">
          {notice.text}
        </div>
      )}
      {saveState.failed && !failHidden && (
        <div className="save-alert" role="alert" data-testid="save-alert">
          <span>Não consegui salvar no navegador. Salve o arquivo agora para não perder o mapa.</span>
          <button className="primary" onClick={() => void save()}>Salvar arquivo</button>
          <button onClick={() => setFailHidden(true)}>Fechar aviso</button>
        </div>
      )}
      {(!saveState.failed || failHidden) && (
        <UpdateBanner state={update.state} roomOpen={room !== null} onInstall={() => void update.install()} onLater={update.later} />
      )}
      {versionsOpen && (
        <VersionsDialog
          autosave={autosave}
          onClose={closeVersions}
          onOpen={(c, label) => {
            setVersionsOpen(false);
            editor.loadCampaign(c);
            setCurrentCloudMap(null);
            notify(`Versão de ${label} aberta`);
          }}
        />
      )}
      {exportOpen && viewRef.current && (
        <ExportDialog
          view={viewRef.current}
          doc={doc}
          showGrid={state.showGrid}
          selection={state.area?.rect ?? null}
          onCancel={() => setExportOpen(false)}
          onDone={(msg, error) => { setExportOpen(false); notify(msg, error); }}
        />
      )}
      {offlineOpen && <OfflineDialog state={offline} onClose={closeOffline} />}
      {cloudOpen && (
        <CloudDialog
          campaign={() => editor.campaign()}
          notify={notify}
          onClose={closeCloud}
          onLogin={() => { setCloudOpen(false); setAccountOpen({}); }}
          onOpened={(c, name) => { editor.loadCampaign(c); setCloudOpen(false); notify(`Aberto da nuvem: ${name}`); }}
        />
      )}
      {accountOpen && (
        <AccountDialog
          notify={notify}
          onClose={closeAccount}
          reason={accountOpen.reason}
          returnSearch={accountOpen.returnSearch}
        />
      )}
      {onlineOpen && (
        <OnlineDialog
          hosted={hosted}
          code={room?.code ?? null}
          peers={room?.peers ?? 0}
          status={room?.status ?? null}
          onOpen={() => void openRoom()}
          onStop={stopRoom}
          onClose={closeOnline}
        />
      )}
      {cardOpen && (
        <CardDialog
          draft={cardDraft}
          onDraft={setCardDraft}
          shown={reveal.card !== null}
          onShow={(c) => { reveal.show(c); setCardOpen(false); notify('Cartão na tela dos jogadores'); }}
          onHide={() => { reveal.hide(); notify('Cartão recolhido'); }}
          onClose={closeCard}
        />
      )}
      {a11yOpen && <AccessibilityDialog onClose={closeA11y} />}
      {report !== null && <ErrorReportDialog text={report} onClose={closeReport} />}
      {genOpen && (
        <GenerateDialog
          hex={doc.grid.kind === 'hex'}
          initial={lastGen}
          replaces={start !== 'first'}
          area={genArea ?? undefined}
          onCancel={() => { setGenOpen(false); setGenArea(null); }}
          onGenerate={(kind, seedText, seed) => {
            const inArea = genArea !== null;
            let done = true;
            if (inArea) done = editor.generateArea(kind as AreaGenerator, seed);
            else editor.generate(kind, seed);
            setLastGen({ kind, seed: seedText });
            setGenOpen(false);
            setGenArea(null);
            if (start) closeStart();
            notify(!done ? 'Essa semente não abriu espaço na área. Tente outra.' : `${inArea ? 'Área gerada' : 'Mapa gerado'} (semente ${seedText})`);
          }}
        />
      )}
      {start && !coveringStart && (
        <StartDialog
          first={start === 'first'}
          focus={startChoice}
          tips={firstUse.tips}
          onTips={(on) => updateFirstUse(() => (on ? { tips: true, seen: [] } : { tips: false }))}
          onPick={pickStart}
          onClose={closeStart}
        />
      )}
      {exampleOpen && <ExampleMapDialog mapCount={editor.maps.length} onCancel={closeExample} onOpen={() => void openExample()} />}
      {newMapOpen && (
        <NewMapDialog
          warning={start === 'first' ? null : editor.maps.length > 1
            ? `A campanha atual (${editor.maps.length} mapas) será substituída (ela fica guardada em Arquivo → Versões anteriores). Para juntar um mapa a ela, use Adicionar mapa na campanha.`
            : undefined}
          onCancel={() => setNewMapOpen(false)}
          onCreate={(o) => {
            editor.newMap(o);
            setCurrentCloudMap(null);
            setNewMapOpen(false);
          }}
        />
      )}
    </div>
  );
}

/** "5 s", "3 min", "2 h": quanto tempo passou desde o último salvamento. */
function ago(at: number) {
  const s = Math.max(0, Math.round((Date.now() - at) / 1000));
  if (s < 60) return `${Math.max(1, Math.round(s / 5) * 5 || s)} s`;
  const m = Math.round(s / 60);
  return m < 60 ? `${m} min` : `${Math.round(m / 60)} h`;
}

function offlineHint(o: OfflineState) {
  if (o.phase === 'full') return 'Pronto';
  if (o.phase === 'downloading') return `${Math.round(o.done * 100)}%`;
  return o.phase === 'basic' ? `Faltam ${megabytes(o.missingBytes)}` : 'Guardando…';
}

function plural(n: number, one: string, many: string) {
  return `${n} ${n === 1 ? one : many}`;
}
