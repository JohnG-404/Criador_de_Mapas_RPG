import 'fake-indexeddb/auto';
import { isDeepStrictEqual } from 'node:util';
import { IDBFactory } from 'fake-indexeddb';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { campaignToJson, parseCampaign, serializeCampaign, type Campaign } from '../core/doc/serialize';
import type { NewMapOptions } from '../core/doc/MapDocument';
import { AUTOSAVE_KEY, Autosave, RECOVERY_KEY, startAutosave } from './autosave';
import { MAX_VERSIONS, VERSION_INTERVAL_MS } from './autosaveStore';
import { Editor } from './Editor';

/** localStorage de mentira com limite, como o do navegador (em caracteres). */
class FakeStorage {
  data = new Map<string, string>();
  constructor(public limit = 5_000_000) {}
  getItem(k: string) { return this.data.get(k) ?? null; }
  setItem(k: string, v: string) {
    if (v.length > this.limit) throw new DOMException('cheio', 'QuotaExceededError');
    this.data.set(k, v);
  }
  removeItem(k: string) { this.data.delete(k); }
}

const opts = (name: string): NewMapOptions => ({ name, gridKind: 'square', cols: 10, rows: 8, fill: 1, cellMeters: 1.5 });
const image = (seed: string, chars: number) => `data:image/png;base64,${seed.repeat(Math.ceil(chars / seed.length)).slice(0, chars)}`;
const addToken = (ed: Editor, n = 1) => {
  for (let i = 0; i < n; i++) {
    const id = `t${ed.doc.tokens.size}`;
    ed.doc.tokens.put(id, { id, x: 1, y: 1, name: id, size: 1, color: '#888888' });
  }
};
const addImage = (ed: Editor, data: string) => {
  const key = ed.importAsset({ name: 'Imagem', data, w: 1, h: 1 });
  ed.doc.objects.put(`o-${key}`, { id: `o-${key}`, asset: key, x: 1, y: 1, rot: 0, scale: 1 });
};

let idb: IDBFactory;
let ls: FakeStorage;
let now: number;
/** Uma aba do navegador: cada chamada é uma sessão nova sobre o mesmo armazenamento. */
const tab = (over: { idb?: IDBFactory } = {}) => new Autosave({ idb: over.idb ?? idb, storage: ls, now: () => now });
const names = (c: Campaign | null) => c?.maps.map((m) => m.options.name);
/** Compara sem imprimir megabytes de imagem quando falha. */
const same = (a: Campaign | null, b: Campaign) => !!a && isDeepStrictEqual(serializeCampaign(a), JSON.parse(campaignToJson(b)));
const brokenIdb = () => ({ open: () => { throw new DOMException('bloqueado', 'SecurityError'); } }) as unknown as IDBFactory;

beforeEach(() => {
  idb = new IDBFactory();
  ls = new FakeStorage();
  now = Date.UTC(2026, 0, 1);
});

describe('salvamento automático', () => {
  it('sem nada salvo, abre vazio e sem aviso', async () => {
    expect(await tab().load()).toEqual({ campaign: null, problem: null });
  });

  it('guarda e reabre uma campanha de 5 mapas com 3 imagens de 3 MB', async () => {
    const ed = new Editor(opts('Mapa 1'));
    for (const s of ['abcd', 'efgh', 'ijkl']) addImage(ed, image(s, 3_900_000));
    for (let i = 2; i <= 5; i++) ed.addMap(opts(`Mapa ${i}`));
    await tab().save(ed.campaign());
    const { campaign } = await tab().load();
    expect(same(campaign, ed.campaign())).toBe(true);
  });

  it('passa para o IndexedDB o que a versão antiga do app deixou no localStorage', async () => {
    const ed = new Editor(opts('Antigo'));
    addToken(ed);
    ls.setItem(AUTOSAVE_KEY, campaignToJson(ed.campaign()));
    expect(names((await tab().load()).campaign)).toEqual(['Antigo']);
    expect(ls.getItem(AUTOSAVE_KEY)).toBeNull();
    expect(names((await tab().load()).campaign)).toEqual(['Antigo']);
  });

  it('migra um mapa do formato mais antigo, sem id, notas, relevo nem imagens', async () => {
    const f = JSON.parse(campaignToJson(new Editor(opts('Primeiro formato')).campaign()));
    for (const k of ['id', 'notes', 'assets', 'elevation', 'links', 'initiative']) delete f[k];
    f.tokens = [{ id: 't1', x: 1, y: 1, name: 'Ana', size: 1, color: '#888888' }];
    ls.setItem(AUTOSAVE_KEY, JSON.stringify(f));
    await tab().load();
    const { campaign } = await tab().load();
    expect(campaign!.maps[0].tokens.all().map((t) => t.name)).toEqual(['Ana']);
  });

  it('não apaga o salvamento antigo se a migração falhar', async () => {
    const ed = new Editor(opts('Antigo'));
    ls.setItem(AUTOSAVE_KEY, campaignToJson(ed.campaign()));
    expect(names((await tab({ idb: brokenIdb() }).load()).campaign)).toEqual(['Antigo']);
    expect(ls.getItem(AUTOSAVE_KEY)).not.toBeNull();
  });

  it('se uma aba antiga ainda gravar no localStorage, o mapa dela vai para as versões', async () => {
    await tab().save(new Editor(opts('Novo')).campaign());
    const old = new Editor(opts('Da aba antiga'));
    addToken(old);
    ls.setItem(AUTOSAVE_KEY, campaignToJson(old.campaign()));
    const t = tab();
    expect(names((await t.load()).campaign)).toEqual(['Novo']);
    expect((await t.versions()).map((v) => v.name)).toEqual(['Da aba antiga']);
    expect(ls.getItem(AUTOSAVE_KEY)).toBeNull();
  });

  it('a cópia feita ao fechar a aba vale quando é mais nova que a do IndexedDB', async () => {
    const ed = new Editor(opts('Mapa'));
    addImage(ed, image('abcd', 1000));
    const t = tab();
    await t.save(ed.campaign());
    now += 500;
    addToken(ed);
    addImage(ed, image('efgh', 1000));
    void t.saveNow(ed.campaign());
    // A imagem que já estava guardada não ocupa espaço de novo.
    expect(ls.getItem(RECOVERY_KEY)).not.toContain('abcdabcd');
    expect(ls.getItem(RECOVERY_KEY)).toContain('efghefgh');
    const { campaign } = await tab().load();
    expect(same(campaign, ed.campaign())).toBe(true);
    expect(ls.getItem(RECOVERY_KEY)).toBeNull();
    expect(same((await tab().load()).campaign, ed.campaign())).toBe(true);
  });

  it('com o IndexedDB bloqueado, guarda no localStorage; sem espaço nos dois, avisa', async () => {
    const ed = new Editor(opts('Mapa'));
    addToken(ed);
    await tab({ idb: brokenIdb() }).save(ed.campaign());
    expect(names((await tab({ idb: brokenIdb() }).load()).campaign)).toEqual(['Mapa']);
    ls.limit = 10;
    await expect(tab({ idb: brokenIdb() }).save(ed.campaign())).rejects.toThrow();
  });

  it('se o último salvamento estiver estragado, abre a versão mais nova que servir', async () => {
    const ed = new Editor(opts('Bom'));
    addToken(ed);
    const t = tab();
    await t.archive(ed.campaign());
    const bad = ed.campaign();
    bad.maps[0].options.cols = -1;
    await t.save(bad);
    const r = await tab().load();
    expect(names(r.campaign)).toEqual(['Bom']);
    expect(r.problem).toBe('damaged');
  });

  it('avisa quando não consegue ler o que estava salvo', async () => {
    expect(await tab({ idb: brokenIdb() }).load()).toEqual({ campaign: null, problem: 'unreadable' });
  });
});

describe('versões anteriores', () => {
  it('guarda uma cópia a cada 10 minutos de edição', async () => {
    const ed = new Editor(opts('Mapa'));
    const t = tab();
    for (let min = 0; min <= 30; min++) {
      addToken(ed);
      await t.save(ed.campaign());
      now += 60_000;
    }
    expect(VERSION_INTERVAL_MS).toBe(600_000);
    // Uma no começo e depois de 10 em 10 minutos.
    expect(await t.versions()).toHaveLength(3);
  });

  it('guarda no máximo 20 e apaga as imagens que ninguém mais usa', async () => {
    const t = tab();
    for (let i = 0; i < MAX_VERSIONS + 3; i++) {
      const ed = new Editor(opts(`Mapa ${i}`));
      addImage(ed, image(`img${i}x`, 400));
      await t.archive(ed.campaign());
      now += 1000;
    }
    const list = await t.versions();
    expect(list).toHaveLength(MAX_VERSIONS);
    expect(list[0].name).toBe(`Mapa ${MAX_VERSIONS + 2}`);
    expect(await t.store.imageCount()).toBe(MAX_VERSIONS);
    const c = await t.openVersion(list.at(-1)!.id);
    expect(names(c)).toEqual(['Mapa 3']);
    expect(c.maps[0].assets.all()[0].data).toContain('img3x');
  });

  it('não guarda mapa em branco nem cópia repetida', async () => {
    const t = tab();
    await t.archive(new Editor(opts('Vazio')).campaign());
    const ed = new Editor(opts('Mapa'));
    addToken(ed);
    await t.archive(ed.campaign());
    await t.archive(ed.campaign());
    expect((await t.versions()).map((v) => v.name)).toEqual(['Mapa']);
  });

  it('abrir uma versão e voltar não cria cópias repetidas', async () => {
    const ed = new Editor(opts('Mapa'));
    addToken(ed);
    addImage(ed, image('abcd', 100));
    const t = tab();
    await t.archive(ed.campaign());
    const [v] = await t.versions();
    now += 1000;
    await t.archive(await t.openVersion(v.id));
    expect(await t.versions()).toHaveLength(1);
  });

  it('com duas abas, o mapa de uma não some quando a outra salva por cima', async () => {
    const a = tab();
    const b = tab();
    await a.load();
    await b.load();
    const edA = new Editor(opts('Da aba A'));
    const edB = new Editor(opts('Da aba B'));
    addToken(edA); addToken(edB);
    await a.save(edA.campaign());
    await b.save(edB.campaign());
    for (let i = 0; i < 5; i++) {
      addToken(edA); addToken(edB);
      await a.save(edA.campaign());
      await b.save(edB.campaign());
    }
    const list = await a.versions();
    expect(new Set(list.map((v) => v.name))).toEqual(new Set(['Da aba A', 'Da aba B']));
    // Alternar entre as abas não enche o histórico.
    expect(list.length).toBeLessThanOrEqual(3);
  });

  it('sem espaço, apaga as versões mais antigas para conseguir salvar', async () => {
    const t = tab();
    for (let i = 0; i < 4; i++) {
      const ed = new Editor(opts(`Mapa ${i}`));
      addToken(ed);
      await t.archive(ed.campaign());
      now += 1000;
    }
    const real = t.store.write.bind(t.store);
    vi.spyOn(t.store, 'write').mockImplementation(async (fn) => {
      if ((await t.versions()).length > 1) throw new DOMException('cheio', 'QuotaExceededError');
      return real(fn);
    });
    const ed = new Editor(opts('Atual'));
    addToken(ed);
    await t.save(ed.campaign());
    expect(names((await tab().load()).campaign)).toEqual(['Atual']);
    expect((await t.versions()).map((v) => v.name)).toEqual(['Mapa 3']);
  });
});

describe('fechar o app de desktop', () => {
  it('flush só termina quando a edição recém-feita já está no banco', async () => {
    const target = { addEventListener() {}, removeEventListener() {}, visibilityState: 'visible' };
    vi.stubGlobal('window', { ...target, setTimeout, clearTimeout });
    vi.stubGlobal('document', target);
    const ed = new Editor(opts('Mapa'));
    const running = startAutosave(ed, tab());
    ed.setTool('token');
    ed.pointerDown({ x: 100, y: 100 });
    ed.pointerUp();
    await running.flush();
    // Sem a cópia de fechamento: no app ela pode não chegar ao disco.
    ls.removeItem(RECOVERY_KEY);
    expect((await tab().load()).campaign?.maps[0].tokens.size).toBe(1);
    running.stop();
    vi.unstubAllGlobals();
  });
});

describe('troca de campanha', () => {
  it('o editor entrega a campanha antiga antes de trocar', () => {
    const ed = new Editor(opts('Antes'));
    const seen: string[] = [];
    const off = ed.onBeforeReplace((c) => seen.push(c.maps[0].options.name));
    ed.newMap(opts('Depois'));
    ed.loadCampaign(parseCampaign(campaignToJson(new Editor(opts('Outro')).campaign())));
    off();
    ed.newMap(opts('Fim'));
    expect(seen).toEqual(['Antes', 'Depois']);
  });
});
