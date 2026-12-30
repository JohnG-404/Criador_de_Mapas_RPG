import { describe, expect, it, vi } from 'vitest';
import { keepScreenAwake } from './wakeLock';

function fakes(request?: () => Promise<unknown>) {
  const released: number[] = [];
  const locks: FakeLock[] = [];
  class FakeLock extends EventTarget {
    released = false;
    async release() { this.released = true; released.push(locks.indexOf(this)); this.dispatchEvent(new Event('release')); }
  }
  const req = vi.fn(request ?? (async () => { const l = new FakeLock(); locks.push(l); return l; }));
  const doc = Object.assign(new EventTarget(), { visibilityState: 'visible' as DocumentVisibilityState });
  const show = (v: DocumentVisibilityState) => { doc.visibilityState = v; doc.dispatchEvent(new Event('visibilitychange')); };
  return { nav: { wakeLock: { request: req } } as unknown as Navigator, doc: doc as unknown as Document, req, locks, released, show };
}
const tick = () => new Promise((r) => setTimeout(r));

describe('keepScreenAwake', () => {
  it('pede a tela acesa e solta ao parar', async () => {
    const f = fakes();
    const stop = keepScreenAwake(f.nav, f.doc);
    await tick();
    expect(f.req).toHaveBeenCalledWith('screen');
    stop();
    expect(f.released).toEqual([0]);
  });

  it('pede de novo quando a aba volta a aparecer', async () => {
    const f = fakes();
    keepScreenAwake(f.nav, f.doc);
    await tick();
    f.show('hidden');
    await f.locks[0].release(); // o navegador solta sozinho ao esconder a aba
    await tick();
    expect(f.req).toHaveBeenCalledTimes(1);
    f.show('visible');
    await tick();
    expect(f.req).toHaveBeenCalledTimes(2);
  });

  it('não acumula pedidos com a trava já ativa ou pendente', async () => {
    const f = fakes();
    keepScreenAwake(f.nav, f.doc);
    f.show('visible');
    await tick();
    f.show('visible');
    expect(f.req).toHaveBeenCalledTimes(1);
  });

  it('solta a trava que chega depois de parar', async () => {
    const f = fakes();
    keepScreenAwake(f.nav, f.doc)();
    await tick();
    expect(f.released).toEqual([0]);
  });

  it('pedido recusado (bateria fraca) tenta outra vez no próximo toque', async () => {
    let calls = 0;
    const f = fakes(async () => { if (++calls === 1) throw new Error('NotAllowedError'); return Object.assign(new EventTarget(), { release: async () => {} }); });
    keepScreenAwake(f.nav, f.doc);
    await tick();
    f.doc.dispatchEvent(new Event('pointerdown'));
    await tick();
    expect(f.req).toHaveBeenCalledTimes(2);
  });

  it('navegador sem suporte: não faz nada', () => {
    const f = fakes();
    expect(() => keepScreenAwake({} as Navigator, f.doc)()).not.toThrow();
  });
});
