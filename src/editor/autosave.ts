import { parseCampaign, serializeCampaign, type Campaign, type CampaignFile, type MapFile } from '../core/doc/serialize';
import type { MapDocument } from '../core/doc/MapDocument';
import type { CustomAsset } from '../core/doc/objects';
import { hasRelief } from '../core/doc/elevation';
import { AutosaveStore, type Snapshot, type SnapshotRecord, type VersionInfo } from './autosaveStore';
import type { Editor } from './Editor';

/** Onde as versões antigas do app salvavam (a campanha inteira em JSON). Só para migrar. */
export const AUTOSAVE_KEY = 'atlas-board:autosave';
/** Cópia feita na hora de fechar a aba, quando não dá para esperar o IndexedDB. */
export const RECOVERY_KEY = 'atlas-board:autosave-ao-fechar';
const AUTOSAVE_DELAY_MS = 800;
/** Desenhando sem parar, salva mesmo assim de tempos em tempos. */
const AUTOSAVE_MAX_WAIT_MS = 5000;

type SyncStorage = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

/** Cópia de fechamento: como a do banco, com as imagens que ainda não estavam lá. */
interface Recovery extends SnapshotRecord {
  inline: Record<string, string>;
}

export interface LoadedAutosave {
  campaign: Campaign | null;
  /** 'damaged': o último salvamento não abriu e veio uma versão anterior (ou nada). 'unreadable': o navegador não deixou ler. */
  problem: 'damaged' | 'unreadable' | null;
}

/** O salvamento automático de uma aba. */
export class Autosave {
  readonly store: AutosaveStore;
  private readonly storage: SyncStorage | null;
  private readonly now: () => number;
  private readonly session = Math.random().toString(36).slice(2);
  /** Salvamento que esta aba abriu: continuar a partir dele não é "gravar por cima de outra aba". */
  private opened: { session: string; savedAt: number } | null = null;
  private readonly seenSessions = new Set<string>([this.session]);
  /** Imagens que esta aba sabe que já estão no banco. */
  private storedImages = new Set<string>();
  private queue: Promise<unknown> = Promise.resolve();

  constructor(o: { idb?: IDBFactory; storage: SyncStorage | null; now?: () => number }) {
    this.store = new AutosaveStore(o.idb);
    this.storage = o.storage;
    this.now = o.now ?? Date.now;
  }

  /** Lê o que estava salvo, migrando o que ainda estiver no lugar antigo. */
  async load(): Promise<LoadedAutosave> {
    let current: SnapshotRecord | undefined;
    let unreadable = false;
    try {
      current = await this.store.current();
    } catch {
      unreadable = true;
    }
    let damaged = false;
    const attempt = async (rec: SnapshotRecord | undefined | null, inline: Record<string, string> = {}) => {
      if (!rec) return null;
      try {
        return await this.hydrate(rec, inline);
      } catch {
        damaged = true;
        return null;
      }
    };

    const recovery = this.readRecovery();
    let campaign: Campaign | null = null;
    if (recovery && (!current || recovery.savedAt > current.savedAt)) {
      campaign = await attempt(recovery, recovery.inline);
      if (campaign) {
        this.opened = recovery;
        // Só sai do localStorage depois de estar no banco. Mesma aba de antes, então não conta como outra.
        const ok = await this.store.save(snapshot(campaign, recovery.savedAt, recovery.session), (old) => old.session !== recovery.session)
          .then(() => true, () => false);
        if (ok) this.storage?.removeItem(RECOVERY_KEY);
      }
    } else if (recovery) {
      this.storage?.removeItem(RECOVERY_KEY);
    }
    if (!campaign && current) {
      campaign = await attempt(current);
      this.opened = current;
    }

    const legacy = this.readLegacy();
    if (legacy) {
      const snap = snapshot(legacy, this.now(), 'versao-antiga');
      // Com um salvamento novo já em uso, o antigo só pode ter vindo de uma aba desatualizada.
      const move = campaign ? this.store.archive(snap) : this.store.save(snap, () => true).then(() => {});
      if (!campaign) {
        campaign = legacy;
        this.opened = snap;
      }
      await move.then(() => this.storage?.removeItem(AUTOSAVE_KEY), () => {});
    }

    if (!campaign && !unreadable) {
      for (const v of await this.store.versions().catch(() => [])) {
        if (!damaged) break;
        campaign = await this.openVersion(v.id).catch(() => null);
        if (campaign) break;
      }
    }
    return { campaign, problem: damaged ? 'damaged' : unreadable && !campaign ? 'unreadable' : null };
  }

  /** Salva a campanha. Rejeita só se não couber em lugar nenhum. */
  save(c: Campaign): Promise<void> {
    return this.enqueue(snapshot(c, this.now(), this.session));
  }

  /**
   * Para o fechamento da aba: grava na hora no localStorage e tenta o banco
   * também (o navegador pode encerrar a página antes de ele terminar).
   */
  saveNow(c: Campaign): Promise<void> {
    const snap = snapshot(c, this.now(), this.session);
    try { this.writeRecovery(snap); } catch { /* não coube: resta o banco */ }
    return this.enqueue(snap);
  }

  /** Guarda uma campanha nas versões anteriores (antes de ela ser trocada por outra). */
  archive(c: Campaign): Promise<void> {
    const snap = snapshot(c, this.now(), this.session);
    return this.inOrder(() => this.store.archive(snap));
  }

  versions(): Promise<VersionInfo[]> {
    return this.store.versions();
  }

  /** Espera terminar o que está sendo gravado. */
  async settled() {
    await this.queue;
  }

  async openVersion(id: number): Promise<Campaign> {
    const v = await this.store.version(id);
    if (!v) throw new Error('Esta versão não existe mais.');
    return this.hydrate(v);
  }

  private enqueue(snap: Snapshot): Promise<void> {
    return this.inOrder(async () => {
      try {
        const replaced = await this.store.save(snap, (old) => this.isForeign(old));
        if (replaced) this.seenSessions.add(replaced);
        this.storedImages = new Set(snap.images);
      } catch {
        // Banco bloqueado ou cheio: tenta o localStorage inteiro, imagens junto.
        this.storedImages.clear();
        this.writeRecovery(snap);
        return;
      }
      const r = this.readRecovery();
      if (r && r.session === this.session && r.savedAt <= snap.savedAt) this.storage?.removeItem(RECOVERY_KEY);
    });
  }

  private inOrder<T>(op: () => Promise<T>): Promise<T> {
    const p = this.queue.then(op);
    this.queue = p.catch(() => {});
    return p;
  }

  /** O salvamento a substituir veio de outra aba, e ela ainda não foi guardada? */
  private isForeign(old: SnapshotRecord) {
    if (this.seenSessions.has(old.session)) return false;
    return !(this.opened && this.opened.session === old.session && this.opened.savedAt === old.savedAt);
  }

  private async hydrate(rec: SnapshotRecord, inline: Record<string, string> = {}): Promise<Campaign> {
    const missing = rec.images.filter((id) => !(id in inline));
    const stored = missing.length ? await this.store.images(missing) : new Map<string, string>();
    const file = JSON.parse(rec.file) as MapFile | CampaignFile;
    for (const m of mapsOf(file)) {
      for (const a of m.assets ?? []) {
        const id = a.data.replace(/^ref:/, '');
        a.data = inline[id] ?? stored.get(id) ?? '';
      }
    }
    return parseCampaign(file);
  }

  private writeRecovery(snap: Snapshot) {
    if (!this.storage) throw new DOMException('Sem localStorage.', 'NotSupportedError');
    const { imageData, ...rec } = snap;
    const inline: Record<string, string> = {};
    for (const [id, data] of imageData) if (!this.storedImages.has(id)) inline[id] = data;
    this.storage.setItem(RECOVERY_KEY, JSON.stringify({ ...rec, inline } satisfies Recovery));
  }

  private readRecovery(): Recovery | null {
    try {
      const r = JSON.parse(this.storage?.getItem(RECOVERY_KEY) ?? 'null') as Recovery | null;
      return r && typeof r.file === 'string' && Array.isArray(r.images) && Number.isFinite(r.savedAt) ? { ...r, inline: r.inline ?? {} } : null;
    } catch {
      return null;
    }
  }

  private readLegacy(): Campaign | null {
    try {
      const text = this.storage?.getItem(AUTOSAVE_KEY);
      return text ? parseCampaign(text) : null;
    } catch {
      return null;
    }
  }
}

/** O salvamento automático deste navegador. */
export function browserAutosave(): Autosave {
  let idb: IDBFactory | undefined;
  let storage: Storage | null = null;
  // Só de tocar nestas propriedades, alguns navegadores com dados bloqueados lançam erro.
  try { idb = window.indexedDB; } catch { /* bloqueado */ }
  try { storage = window.localStorage; } catch { /* bloqueado */ }
  return new Autosave({ idb, storage });
}

/**
 * Salva pouco depois de cada edição e ao fechar ou esconder a aba, e guarda
 * nas versões a campanha que for trocada por outra. `onSaved` diz se deu certo e
 * se já há mudança nova esperando. `flush` salva já o que estiver pendente e
 * termina quando estiver gravado; `stop` desliga tudo.
 */
export function startAutosave(editor: Editor, autosave: Autosave, onSaved?: (ok: boolean, pending: boolean) => void) {
  let timer = 0;
  let since = 0;
  const clear = () => { window.clearTimeout(timer); timer = 0; since = 0; };
  const report = (saving: Promise<void>) => {
    saving.then(() => onSaved?.(true, timer !== 0), () => onSaved?.(false, timer !== 0));
  };
  const save = () => {
    clear();
    report(autosave.save(editor.campaign()));
  };
  const schedule = () => {
    since ||= Date.now();
    window.clearTimeout(timer);
    timer = window.setTimeout(save, Math.max(0, Math.min(AUTOSAVE_DELAY_MS, since + AUTOSAVE_MAX_WAIT_MS - Date.now())));
  };
  const flush = () => {
    if (timer) {
      clear();
      report(autosave.saveNow(editor.campaign()));
    }
    return autosave.settled();
  };
  const onHide = () => { void flush(); };
  // No celular a aba escondida pode ser encerrada sem "pagehide".
  const onVisibility = () => { if (document.visibilityState === 'hidden') void flush(); };
  const offChange = editor.onDocChange(schedule);
  const offReplace = editor.onBeforeReplace((c) => { autosave.archive(c).catch(() => {}); });
  window.addEventListener('pagehide', onHide);
  document.addEventListener('visibilitychange', onVisibility);
  const stop = () => {
    offChange();
    offReplace();
    window.removeEventListener('pagehide', onHide);
    document.removeEventListener('visibilitychange', onVisibility);
    void flush();
  };
  return { flush, stop };
}

function snapshot(c: Campaign, savedAt: number, session: string): Snapshot {
  const file = serializeCampaign(c);
  const imageData = new Map<string, string>();
  const strip = (m: MapFile): MapFile => ({
    ...m,
    assets: m.assets?.map((a) => {
      const id = imageId(a);
      imageData.set(id, a.data);
      return { ...a, data: `ref:${id}` };
    }),
  });
  const light = 'maps' in file ? { ...file, maps: file.maps.map(strip) } : strip(file);
  return {
    file: JSON.stringify(light),
    images: [...imageData.keys()],
    imageData,
    name: c.maps[0].options.name,
    maps: c.maps.length,
    blank: c.maps.length === 1 && isBlank(c.maps[0]),
    savedAt,
    session,
  };
}

function mapsOf(f: MapFile | CampaignFile): MapFile[] {
  return 'maps' in f ? f.maps : [f];
}

const imageIds = new WeakMap<CustomAsset, { data: string; id: string }>();

/** Id pelo conteúdo: a mesma imagem em vários mapas é guardada uma vez só. */
function imageId(a: CustomAsset): string {
  const known = imageIds.get(a);
  if (known?.data === a.data) return known.id;
  // cyrb53: rápido e com 53 bits; o tamanho entra junto para afastar coincidências.
  let h1 = 0xdeadbeef;
  let h2 = 0x41c6ce57;
  for (let i = 0; i < a.data.length; i++) {
    const ch = a.data.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  const id = `${a.data.length.toString(36)}-${(4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(36)}`;
  imageIds.set(a, { data: a.data, id });
  return id;
}

/** Mapa recém-criado, sem nada desenhado. */
function isBlank(d: MapDocument): boolean {
  if (d.walls.size || d.objects.size || d.tokens.size || d.notes.size || d.links.size || hasRelief(d.elevation)) return false;
  return d.terrain.toArray().every((v) => v === d.options.fill) && d.fog.toArray().every((v) => v === 0);
}
