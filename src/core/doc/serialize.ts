import { MapDocument, type NewMapOptions } from './MapDocument';
import type { CustomAsset, MapLink, MapObject, Note, Token } from './objects';
import { DEFAULT_VISION, isCustomAsset, OBJECT_ASSETS } from './objects';
import { styleField, type WallSegment } from './walls';
import { cleanSheet, tokenTemplate } from './tokenTemplates';
import { cleanInitiative, type Initiative } from './initiative';
import { cleanGlow, cleanWeather, CLEAR_WEATHER, sameWeather, type Weather } from './effects';
import { cleanSound, type MapSound } from './sound';
import { AMBIENTS, cleanLight, type Ambient } from './lighting';
import { cleanPaths, type MapPath } from './paths';
import { cleanLabels, type MapLabel } from './labels';
import { cleanSheets, isBaseSheet, sheetOf, type Sheet } from './layers';
import { clampLevel, ELEV_ZERO, hasRelief } from './elevation';

/** Formato do arquivo .rpgmap (JSON). */
export interface MapFile {
  format: typeof FORMAT;
  version: number;
  /** Id do mapa na campanha (ausente em arquivos antigos). */
  id?: string;
  options: NewMapOptions;
  /** Camadas de células comprimidas (RLE + base64). */
  terrain: string;
  fog: string;
  /** Camadas de objetos e de terreno, de baixo para cima (ausente = só as básicas, como nos arquivos antigos). */
  sheets?: (Sheet & { cells?: string })[];
  /** Elevação (ausente em mapas planos e em arquivos antigos). */
  elevation?: string;
  /** Estradas e rios à mão livre (ausente = nenhum, como nos arquivos antigos). */
  paths?: MapPath[];
  walls: WallSegment[];
  objects: MapObject[];
  tokens: Token[];
  notes?: Note[];
  /** Rótulos de texto (ausente = nenhum, como nos arquivos antigos). */
  labels?: MapLabel[];
  /** Passagens para outros mapas da campanha. */
  links?: MapLink[];
  /** Imagens importadas (só as usadas por algum objeto). */
  assets?: CustomAsset[];
  /** Imagem de fundo: chave em `assets` (ausente = nenhuma). */
  background?: string;
  /** Ordem de iniciativa (ausente sem combate). */
  initiative?: Initiative;
  /** Luz ambiente (ausente = claro, como nos arquivos antigos). */
  ambient?: Ambient;
  /** Clima (ausente = tempo limpo, como nos arquivos antigos). */
  weather?: Weather;
  /** Som ambiente (ausente = silêncio, como nos arquivos antigos). */
  sound?: MapSound;
}

export const FORMAT = 'atlas-board-map';
export const VERSION = 1;
export const MAP_EXTENSION = '.rpgmap';
const MAX_SIDE = 1000;
/** Limite por imagem importada (~3 MB em base64). */
const MAX_ASSET_CHARS = 4_000_000;

export function serializeDoc(doc: MapDocument): MapFile {
  return {
    format: FORMAT,
    version: VERSION,
    id: doc.id,
    options: { ...doc.options },
    terrain: encodeLayer(doc.terrain.toArray()),
    fog: encodeLayer(doc.fog.toArray()),
    ...(doc.sheets.plain ? {} : { sheets: doc.sheets.all().map((s) => (s.kind === 'terrain' && !isBaseSheet(s.id) ? { ...s, cells: encodeLayer(doc.sheets.terrain(s.id).toArray()) } : s)) }),
    ...(hasRelief(doc.elevation) ? { elevation: encodeLayer(doc.elevation.toArray()) } : {}),
    ...(doc.paths.size ? { paths: doc.paths.all() } : {}),
    walls: doc.walls.all(),
    objects: doc.objects.all(),
    tokens: doc.tokens.all(),
    notes: doc.notes.all(),
    ...(doc.labels.size ? { labels: doc.labels.all() } : {}),
    ...(doc.links.size ? { links: doc.links.all() } : {}),
    assets: usedAssets(doc),
    ...(doc.background ? { background: doc.background } : {}),
    ...(doc.initiative.get().entries.length ? { initiative: doc.initiative.get() } : {}),
    ...(doc.ambient.get() !== 'claro' ? { ambient: doc.ambient.get() } : {}),
    ...(sameWeather(doc.weather.get(), CLEAR_WEATHER) ? {} : { weather: doc.weather.get() }),
    ...(doc.sound.get().id ? { sound: doc.sound.get() } : {}),
  };
}

export function docToJson(doc: MapDocument) {
  return JSON.stringify(serializeDoc(doc));
}

/** Lê um arquivo .rpgmap. Lança um Error com mensagem em português se o arquivo não servir. */
export function parseMap(text: string | MapFile): MapDocument {
  let f: MapFile;
  try {
    f = typeof text === 'string' ? JSON.parse(text) : text;
  } catch {
    throw new Error('O arquivo não é um mapa do Atlas Board (JSON inválido).');
  }
  if (!f || f.format !== FORMAT) throw new Error('O arquivo não é um mapa do Atlas Board.');
  if (typeof f.version !== 'number' || f.version > VERSION) {
    throw new Error('Este mapa foi salvo numa versão mais nova do Atlas Board.');
  }
  const o = f.options;
  if (!o || (o.gridKind !== 'square' && o.gridKind !== 'hex') || !validSide(o.cols) || !validSide(o.rows)) {
    throw new Error('O tamanho ou o tipo de grid do mapa é inválido.');
  }
  const options: NewMapOptions = {
    name: typeof o.name === 'string' && o.name.trim() ? o.name.slice(0, 80) : 'Mapa sem título',
    gridKind: o.gridKind,
    cols: o.cols,
    rows: o.rows,
    fill: Number(o.fill) || 0,
    cellMeters: Number(o.cellMeters) > 0 ? Number(o.cellMeters) : 1.5,
  };
  const doc = new MapDocument(options);
  if (validMapId(f.id)) doc.id = f.id;
  const n = options.cols * options.rows;
  doc.terrain.loadArray(decodeLayer(f.terrain, n));
  doc.fog.loadArray(f.fog ? decodeLayer(f.fog, n) : new Uint8Array(n));
  if (f.sheets) {
    doc.sheets.set(cleanSheets(f.sheets));
    for (const s of arr(f.sheets)) {
      const own = doc.sheets.get(s?.id);
      if (own?.kind === 'terrain' && !isBaseSheet(own.id) && typeof s.cells === 'string') doc.sheets.terrain(own.id).loadArray(decodeLayer(s.cells, n));
    }
  }
  if (f.elevation) {
    const e = decodeLayer(f.elevation, n);
    for (let i = 0; i < e.length; i++) e[i] = clampLevel(e[i] - ELEV_ZERO) + ELEV_ZERO;
    doc.elevation.loadArray(e);
  }
  for (const p of cleanPaths(f.paths)) doc.paths.put(p.id, p);
  for (const w of arr(f.walls)) {
    if (isPoint(w?.a) && isPoint(w?.b) && typeof w.id === 'string') {
      const kind = w.kind === 'door' ? 'door' : 'wall';
      doc.walls.put(w.id, { id: w.id, a: w.a, b: w.b, kind, ...(kind === 'door' && w.open ? { open: true } : {}), ...(kind === 'wall' ? styleField(w.style) : {}) });
    }
  }
  const assets = new Set(OBJECT_ASSETS.map((a) => a.key));
  for (const a of arr(f.assets)) {
    // Só o fundo pode ser do tamanho do mapa.
    const maxSide = a?.key === f.background ? MAX_SIDE : 40;
    if (
      typeof a?.key === 'string' && /^img-[\w-]{1,60}$/.test(a.key) &&
      typeof a.data === 'string' && /^data:image\/(png|webp|jpeg);base64,[A-Za-z0-9+/=]+$/.test(a.data) && a.data.length < MAX_ASSET_CHARS &&
      finite(a.w) && finite(a.h) && a.w > 0 && a.h > 0 && a.w <= maxSide && a.h <= maxSide
    ) {
      const name = typeof a.name === 'string' ? a.name.slice(0, 40) : 'Imagem';
      doc.assets.put(a.key, { id: a.key, key: a.key, name, w: a.w, h: a.h, data: a.data, ...(a.token === true ? { token: true } : {}) });
      assets.add(a.key);
    }
  }
  if (typeof f.background === 'string' && doc.assets.get(f.background)) doc.background = f.background;
  doc.assets.emit();
  for (const ob of arr(f.objects)) {
    if (typeof ob?.id === 'string' && assets.has(ob.asset) && finite(ob.x) && finite(ob.y)) {
      const sheet = sheetOf(doc.sheets, ob);
      doc.objects.put(ob.id, { id: ob.id, asset: ob.asset, x: ob.x, y: ob.y, rot: finite(ob.rot) ? ob.rot : 0, scale: finite(ob.scale) && ob.scale > 0 ? ob.scale : 1, ...(ob.flip === true ? { flip: true } : {}), ...lightField(ob.light), ...glowField(ob.glow), ...(isBaseSheet(sheet) ? {} : { sheet }) });
    }
  }
  for (const t of arr(f.tokens)) {
    if (typeof t?.id === 'string' && finite(t.x) && finite(t.y)) {
      doc.tokens.put(t.id, {
        id: t.id, x: t.x, y: t.y,
        name: typeof t.name === 'string' ? t.name.slice(0, 24) : '?',
        size: finite(t.size) && t.size > 0 ? t.size : 1,
        color: typeof t.color === 'string' && /^#[0-9a-f]{6}$/i.test(t.color) ? t.color : '#888888',
        ...(t.pc ? { pc: true, vision: finite(t.vision) && t.vision > 0 ? Math.min(60, t.vision) : DEFAULT_VISION } : {}),
        ...(t.pc && finite(t.darkvision) && t.darkvision > 0 ? { darkvision: Math.min(60, Math.round(t.darkvision)) } : {}),
        ...lightField(t.light),
        ...glowField(t.glow),
        ...(tokenTemplate(t.template) ? { template: t.template } : {}),
        ...(typeof t.art === 'string' && isCustomAsset(t.art) && assets.has(t.art) ? { art: t.art } : {}),
        ...(cleanSheet(t.sheet) ? { sheet: cleanSheet(t.sheet) } : {}),
      });
    }
  }
  for (const n of arr(f.notes)) {
    if (typeof n?.id === 'string' && finite(n.x) && finite(n.y)) {
      doc.notes.put(n.id, { id: n.id, x: n.x, y: n.y, text: typeof n.text === 'string' ? n.text.slice(0, 2000) : '' });
    }
  }
  for (const l of cleanLabels(f.labels)) doc.labels.put(l.id, l);
  for (const l of arr(f.links)) {
    if (typeof l?.id === 'string' && finite(l.x) && finite(l.y)) {
      doc.links.put(l.id, {
        id: l.id, x: l.x, y: l.y,
        target: validMapId(l.target) ? l.target : '',
        label: typeof l.label === 'string' ? l.label.slice(0, 40) : '',
      });
    }
  }
  const ambient = AMBIENTS.find((a) => a.key === f.ambient);
  if (ambient) doc.ambient.set(ambient.key);
  if (f.weather) doc.weather.set(cleanWeather(f.weather));
  if (f.sound) doc.sound.set(cleanSound(f.sound));
  if (f.initiative) doc.initiative.set(cleanInitiative(f.initiative, (id) => !!doc.tokens.get(id)));
  return doc;
}

function lightField(raw: unknown) {
  const light = cleanLight(raw);
  return light ? { light } : {};
}

function glowField(raw: unknown) {
  const glow = cleanGlow(raw);
  return glow ? { glow } : {};
}

function validMapId(v: unknown): v is string {
  return typeof v === 'string' && /^[\w-]{1,40}$/.test(v);
}

// ---- campanha: vários mapas ligados por passagens, num arquivo só

/** Arquivo com vários mapas. Com um mapa só, o arquivo continua sendo um MapFile comum. */
export interface CampaignFile {
  format: typeof CAMPAIGN_FORMAT;
  version: number;
  /** Mapa aberto no editor. */
  active: string;
  /** Mapa que os jogadores estão vendo. */
  players: string;
  maps: MapFile[];
}

export interface Campaign {
  maps: MapDocument[];
  active: string;
  players: string;
}

export const CAMPAIGN_FORMAT = 'atlas-board-campaign';
const MAX_MAPS = 100;

export function serializeCampaign(c: Campaign): MapFile | CampaignFile {
  if (c.maps.length === 1) return serializeDoc(c.maps[0]);
  return { format: CAMPAIGN_FORMAT, version: VERSION, active: c.active, players: c.players, maps: c.maps.map(serializeDoc) };
}

export function campaignToJson(c: Campaign) {
  return JSON.stringify(serializeCampaign(c));
}

/** Lê um .rpgmap com um mapa ou com uma campanha inteira. */
export function parseCampaign(text: string | MapFile | CampaignFile): Campaign {
  let f: MapFile | CampaignFile;
  try {
    f = typeof text === 'string' ? JSON.parse(text) : text;
  } catch {
    throw new Error('O arquivo não é um mapa do Atlas Board (JSON inválido).');
  }
  if (f?.format !== CAMPAIGN_FORMAT) {
    const doc = parseMap(f as MapFile);
    return { maps: [doc], active: doc.id, players: doc.id };
  }
  if (typeof f.version !== 'number' || f.version > VERSION) {
    throw new Error('Este mapa foi salvo numa versão mais nova do Atlas Board.');
  }
  const list = arr(f.maps).slice(0, MAX_MAPS);
  if (!list.length) throw new Error('A campanha não tem nenhum mapa.');
  const maps: MapDocument[] = [];
  const ids = new Set<string>();
  for (const m of list) {
    const doc = parseMap(m);
    // Ids repetidos fariam duas passagens apontarem para o mesmo lugar por engano.
    if (ids.has(doc.id)) continue;
    ids.add(doc.id);
    maps.push(doc);
  }
  const pick = (id: unknown) => (typeof id === 'string' && ids.has(id) ? id : maps[0].id);
  return { maps, active: pick(f.active), players: pick(f.players) };
}

/**
 * Comprime uma camada: pares (valor, repetições) com repetições em varint,
 * depois base64. Mapas com áreas grandes do mesmo terreno ficam pequenos.
 */
export function encodeLayer(data: Uint8Array): string {
  const out: number[] = [];
  let i = 0;
  while (i < data.length) {
    const v = data[i];
    let run = 1;
    while (i + run < data.length && data[i + run] === v) run++;
    out.push(v);
    let r = run;
    while (r >= 0x80) { out.push((r & 0x7f) | 0x80); r >>>= 7; }
    out.push(r);
    i += run;
  }
  return toBase64(Uint8Array.from(out));
}

export function decodeLayer(text: string, length: number): Uint8Array {
  const bytes = fromBase64(text);
  const out = new Uint8Array(length);
  let o = 0;
  let i = 0;
  while (i < bytes.length) {
    const v = bytes[i++];
    let run = 0;
    let shift = 0;
    for (;;) {
      if (i >= bytes.length) throw new Error('Camada do mapa corrompida.');
      const b = bytes[i++];
      run += (b & 0x7f) * 2 ** shift;
      if (b < 0x80) break;
      shift += 7;
    }
    if (o + run > length) throw new Error('Camada do mapa corrompida.');
    out.fill(v, o, o + run);
    o += run;
  }
  if (o !== length) throw new Error('Camada do mapa corrompida.');
  return out;
}

export function toBase64(bytes: Uint8Array) {
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}

export function fromBase64(text: string) {
  let s: string;
  try { s = atob(text); } catch { throw new Error('Camada do mapa corrompida.'); }
  const out = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i);
  return out;
}

function validSide(n: unknown): n is number {
  return Number.isInteger(n) && (n as number) >= 1 && (n as number) <= MAX_SIDE;
}
// eslint-disable-next-line @typescript-eslint/no-explicit-any
function arr(v: unknown): any[] { return Array.isArray(v) ? v : []; }
function finite(v: unknown): v is number { return typeof v === 'number' && Number.isFinite(v); }
function isPoint(p: unknown): p is { x: number; y: number } {
  return !!p && finite((p as { x: unknown }).x) && finite((p as { y: unknown }).y);
}

/** Nome de arquivo seguro a partir do nome do mapa. */
export function mapFileName(name: string) {
  const base = name.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^\w-]+/g, '-').replace(/^-+|-+$/g, '').toLowerCase();
  return (base || 'mapa') + MAP_EXTENSION;
}

function usedAssets(doc: MapDocument): CustomAsset[] {
  const used = new Set([...doc.objects.all().map((o) => o.asset), ...doc.tokens.all().flatMap((t) => (t.art ? [t.art] : [])), ...(doc.background ? [doc.background] : [])]);
  return doc.assets.all().filter((a) => used.has(a.key));
}
