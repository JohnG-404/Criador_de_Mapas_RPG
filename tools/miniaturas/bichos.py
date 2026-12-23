"""Corpos que não vêm do MakeHuman: o esqueleto, o lobo e o dragão (OpenGameArt, CC0) e a aranha, modelada aqui."""
import bpy, os, math
import numpy as np
from corpo import *
from objetos import *
from saida import CINZA

OGA = os.path.join(PACKS, 'oga')


def abre(arquivo, objetos):
    """Malha (com pesos por nome de grupo) e ossos de um .blend, em repouso. Nada do arquivo é executado."""
    bpy.ops.wm.open_mainfile(filepath=os.path.join(OGA, arquivo), use_scripts=False)
    vs, ts, ws, us, off = [], [], [], [], 0
    for n in objetos:
        o = bpy.data.objects[n]; me = o.data; me.calc_loop_triangles(); v = move(np.array(o.matrix_world), np.array([x.co[:] for x in me.vertices]))
        g = {x.index: x.name for x in o.vertex_groups}
        ts.append(np.array([x.vertices[:] for x in me.loop_triangles]) + off); vs.append(v); off += len(v); ws += [{g[q.group]: q.weight for q in x.groups if q.group in g} for x in me.vertices]; us += [n] * len(v)
    B = {}
    for a in bpy.data.objects:
        if a.type == 'ARMATURE':
            M = a.matrix_world
            for b in a.data.bones: B[b.name] = (np.array(M @ b.head_local), np.array(M @ b.tail_local), b.parent.name if b.parent else None)
    return np.concatenate(vs), np.concatenate(ts), ws, B, np.array(us)


def ilhas(t, n):
    """Número da ilha (parte solta da malha) de cada vértice."""
    r = np.arange(n)
    while True:
        m = r[t].min(1); q = r.copy(); [np.minimum.at(q, t[:, k], m) for k in range(3)]
        if (q == r).all(): return r
        r = q


def grao(p, lado, det='carne', k=.6, rep=3, eixo=1, px=256, **o):
    """Textura de grão por projeção em caixa (espelhada, sem emenda), para peças pintadas por vértice. eixo = direção do pelo."""
    q = p.v[p.t]; n = np.abs(np.cross(q[:, 1] - q[:, 0], q[:, 2] - q[:, 0])).argmax(1); uv = np.zeros((len(p.t), 3, 2))
    for ax in range(3):
        i, j = [a for a in range(3) if a != ax]
        if i == eixo: i, j = j, i
        uv[n == ax] = q[n == ax][..., [i, j]] / lado
    p.uv = 1 - abs(uv % 2 - 1); p.looks = [dict(color=CINZA, det=det, k=k, rep=rep, px=px, **o)]; p.m = np.zeros(len(p.t), int)
    return p


def mistura(a, b, t): t = np.clip(t, 0, 1)[:, None]; return np.asarray(a, float) * (1 - t) + np.asarray(b, float) * t


def ruido(v, f, s=0):
    """Ruído suave no espaço (soma de senos), de 0 a 1."""
    r = np.random.default_rng(s); x = np.zeros(len(v))
    for k in range(9): d = r.normal(0, 1, 3); x += np.sin(v @ d * f * (1 + k * .35) + r.uniform(0, 6.28)) / (1 + k * .35)
    return np.clip(.5 + x / 5, 0, 1)


class Bicho(Corpo):
    """Um corpo com esqueleto próprio, com as mesmas funções de pose do Corpo."""

    def __init__(self, v, t, w, ossos, look, alto=None):
        """ossos: {nome: (base, ponta, pai)}; w (n, ossos) na mesma ordem."""
        self.bones = list(ossos); self.ix = {n: i for i, n in enumerate(self.bones)}
        self.H = {n: np.asarray(b[0], float) for n, b in ossos.items()}; self.T = {n: np.asarray(b[1], float) for n, b in ossos.items()}
        def desce(n): return [n] + [x for c, b in ossos.items() if b[2] == n for x in desce(c)]
        self.kids = {n: desce(n) for n in ossos}; self.D = np.tile(np.eye(4), (len(ossos), 1, 1))
        self.body = Part(v, t, np.zeros((len(t), 3, 2)), look, w, name='pele'); self.full = Part(v, t.copy(), self.body.uv.copy(), look, w)
        self.parts, self.hide, self.props, self.camadas = [self.body], np.zeros(len(v), bool), [], set()
        self.tall = alto or v[:, 2].max()


# ------------------------------------------------------------ Esqueleto

def esqueleto_humano(alto=1.75):
    objs = ['BONES_ARM.L', 'BONES_ARM.R', 'BONES_HEAD', 'BONES_LEG.L', 'BONES_LEG.R', 'BONES_PELVIS', 'BONES_RIBCAGE', 'BONES_SPINE']
    v, t, g, B, de = abre('fgc_skeleton.blend', objs); k = alto / (v[:, 2].max() - v[:, 2].min()); z = v[:, 2].min(); v = (v - [0, 0, z]) * k; P = lambda n, i=0: (B[n][i] - [0, 0, z]) * k
    O = {'root': (P('PELVIS'), P('PELVIS', 1), None)}; nome = {'PELVIS': 'root'}
    def osso(n, a, b, pai, *grupos): O[n] = (a, b, pai); nome.update({x: n for x in grupos})
    osso('spine05', P('VERTEBRAE_L5'), P('VERTEBRAE_L4'), 'root', 'VERTEBRAE_L5'); osso('spine04', P('VERTEBRAE_L4'), P('VERTEBRAE_L2'), 'spine05', 'VERTEBRAE_L4', 'VERTEBRAE_L3')
    osso('spine03', P('VERTEBRAE_L2'), P('VERTEBRAE_T12'), 'spine04', 'VERTEBRAE_L2', 'VERTEBRAE_L1'); osso('spine02', P('VERTEBRAE_T12'), P('VERTEBRAE_T1'), 'spine03', *[n for n in B if n.startswith(('VERTEBRAE_T', 'RIB', 'STERN'))]); osso('spine01', P('VERTEBRAE_T4'), P('VERTEBRAE_T1'), 'spine02')
    osso('neck01', P('VERTEBRAE_C7'), P('VERTEBRAE_C5'), 'spine01', *['VERTEBRAE_C%d' % i for i in (7, 6)]); osso('neck02', P('VERTEBRAE_C5'), P('VERTEBRAE_C2'), 'neck01', *['VERTEBRAE_C%d' % i for i in (5, 4, 3)])
    osso('head', P('HEAD'), P('HEAD', 1), 'neck02', 'HEAD', 'VERTEBRAE_C2', 'VERTEBRAE_C1(atlas)'); osso('jaw', P('JAW'), P('JAW', 1), 'head', 'JAW')
    for s in 'LR':
        q = '.' + s; x = lambda n: n + q; sg = 1 if s == 'L' else -1
        osso(x('eye'), V(sg * .032, -.07, P('HEAD')[2] + .09), V(sg * .032, -.09, P('HEAD')[2] + .09), 'head')
        osso(x('clavicle'), P(x('CLAVICLE')), P(x('CLAVICLE'), 1), 'spine01', x('CLAVICLE')); osso(x('shoulder01'), P(x('SCAPULA')), P(x('SCAPULA'), 1), x('clavicle'), x('SCAPULA'))
        osso(x('upperarm01'), P(x('HUMERUS')), P(x('HUMERUS'), 1), x('shoulder01'), x('HUMERUS')); osso(x('upperarm02'), P(x('HUMERUS')), P(x('HUMERUS'), 1), x('upperarm01'))
        osso(x('lowerarm01'), P(x('ULNA')), P(x('HAND')), x('upperarm02'), x('ULNA')); osso(x('lowerarm02'), P(x('RADIUS')), P(x('HAND')), x('lowerarm01'), x('RADIUS')); osso(x('wrist'), P(x('HAND')), P(x('HAND'), 1), x('lowerarm02'), x('HAND'), x('PINKY_PALM'))
        for i, d in enumerate((('THUMB_PALM', 'FING_THUMB_A', 'FING_THUMB_B'), *[[f'FING_{n}_{c}' for c in 'ABC'] for n in ('INDEX', 'MID', 'RING', 'PINKY')]), 1):
            for j, n in enumerate(d, 1): osso(x(f'finger{i}-{j}'), P(x(n)), P(x(n), 1), x(f'finger{i}-{j - 1}' if j > 1 else 'wrist'), x(n))
        osso(x('upperleg01'), P(x('FEMUR')), P(x('FEMUR'), 1), 'root', x('FEMUR')); osso(x('upperleg02'), P(x('FEMUR')), P(x('FEMUR'), 1), x('upperleg01')); osso(x('lowerleg01'), P(x('TIBIA')), P(x('TIBIA'), 1), x('upperleg02'), x('TIBIA')); osso(x('foot'), P(x('FOOT')), P(x('FOOT'), 1), x('lowerleg01'), x('FOOT'))
        a = P(x('TOE_INDEX_A')); a = V(a[0], a[1], .004); osso(x('toe2-1'), a, a - .02 * Y, x('foot'), *[n for n in B if n.startswith('TOE') and n.endswith(q)])
    ix = {n: i for i, n in enumerate(O)}; w = np.zeros((len(v), len(O)))
    for i, d in enumerate(g):
        for n, x in d.items():
            if n in nome: w[i, ix[nome[n]]] += x
        # Osso não dobra: cada vértice obedece ao grupo principal.
        if w[i].sum() < 1e-6: w[i, ix['spine02' if 'RIB' in de[i] or 'SPINE' in de[i] else 'head']] = 1
        j = w[i].argmax(); w[i] = 0; w[i, j] = 1
    return Bicho(v, t, w, O, dict(color=CINZA)), de


# ------------------------------------------------------------ Lobo

def lobo_base():
    v, t, g, B, _ = abre('wolf/dog2.blend', ['dog2']); r = ilhas(t, len(v)); n = np.bincount(r, minlength=len(v))[r]; tem = lambda *k: np.isin(n, k)
    O = {}; falta = dict(B)
    while falta:
        for k, b in list(falta.items()):
            if b[2] is None or b[2] in O: O[k] = b; del falta[k]
    ix = {k: i for i, k in enumerate(O)}; w = np.zeros((len(v), len(O)))
    for i, d in enumerate(g):
        for k, x in d.items(): w[i, ix[k]] += x
        if w[i].sum() < 1e-6: w[i, ix['b_Head']] = 1
    w /= w.sum(1, keepdims=True); fica = tem(1501, 353, 12); T = t[fica[t].all(1)]
    return Bicho(v, T, w, O, dict(color=CINZA)), n


def tufos(c, p, onde, comp, larg, n, cai=.35, semente=0, frente=V(0, 1, 0), arrepia=.12):
    """Mechas de pelo deitadas na pele: nascem com a cor e a luz dela, então só a ponta aparece. onde(v) = densidade; comp(v) = tamanho."""
    rng = np.random.default_rng(semente); f = p.v[p.t]; cr = np.cross(f[:, 1] - f[:, 0], f[:, 2] - f[:, 0]); A = np.linalg.norm(cr, axis=1); m = f.mean(1); pr = A * onde(m); pr /= pr.sum(); S = smooth(normals(p.v, p.t), p.t, 3)
    k = rng.choice(len(f), n, p=pr); b = rng.dirichlet((1, 1, 1), n); O = (f[k] * b[..., None]).sum(1); N = (S[p.t[k]] * b[..., None]).sum(1); N /= np.linalg.norm(N, axis=1, keepdims=True); W = (p.w[p.t[k]] * b[..., None]).sum(1); L, C = comp(O), (p.cor[p.t[k]] * b[..., None]).sum(1); vv, tt, ww, cc, nn = [], [], [], [], []
    for i in range(n):
        d = unit(frente - N[i] * (frente @ N[i]) + rng.normal(0, .10, 3)); d = unit(d + N[i] * arrepia + V(0, 0, -cai)); s = unit(np.cross(d, N[i]) + 1e-9); l = L[i] * rng.uniform(.7, 1.2); h = larg * l; a = len(vv); q = O[i] - N[i] * h * .12; u = d * l
        if np.cross(s * 2 * h, u) @ N[i] < 0: s = -s
        vv += [q - s * h * .7, q + s * h * .7, q + u * .42 - s * h, q + u * .42 + N[i] * h * .35, q + u * .42 + s * h, q + u - N[i] * h * .1]
        tt += [[a, a + 1, a + 3], [a, a + 3, a + 2], [a + 1, a + 4, a + 3], [a + 2, a + 3, a + 5], [a + 3, a + 4, a + 5]]; ww += [W[i]] * 6; e = rng.uniform(.90, 1.10); cc += [C[i] * x for x in (1, 1, e, 1.05 * e, e, 1.16 * e)]; nn += [unit(N[i] + s * x) for x in (0, 0, -.35, 0, .35, 0)]
    q = Part(vv, tt, np.zeros((len(tt), 3, 2)), dict(color=CINZA, px=32), np.array(ww), 50, 1, 'tufos'); q.cor = np.clip(cc, 0, .8); q.nor = np.array(nn); c.parts.append(q)
    return q


def lobo_forma(c, juba=.10):
    """Lobo, e não raposa: orelhas curtas e em pé, pescoço e peito cheios, pernas mais grossas."""
    b = c.body; v = b.v; passo = lambda x: np.clip(x, 0, 1) ** 2 * (3 - 2 * np.clip(x, 0, 1)); N = smooth(normals(v, b.t), b.t, 6); N /= np.maximum(np.linalg.norm(N, axis=1, keepdims=True), 1e-9)
    y, z = v[:, 1], v[:, 2]; g = juba * passo((y + 1.42) / .30) * passo((-.15 - y) / .6) * passo((z - 1.25) / .3); g += .045 * passo((y + .6) / .5) * passo((1.7 - y) / .5) * passo((z - 1.2) / .3); g += .022 * passo((1.25 - z) / .3) * passo((z - .25) / .2); g += .05 * passo((y - 1.9) / .4) * passo((3.7 - y) / .5)
    o = np.isin(np.arange(len(v)), np.unique(b.t)); v[o] += (N * g[:, None])[o]
    for s in (-1, 1):
        m = o & (v[:, 0] * s > .13) & (v[:, 2] > 2.72) & (v[:, 1] < -.98); k = passo((v[:, 2] - 2.72) / .22) * m; b0 = V(s * .25, -1.24, 2.76); q = (v - b0) * [1.05, 1, .92]; q = q @ rot(Y, -s * 12).T @ rot(X, -10).T; v += (b0 + q - v) * k[:, None]


def solta(c, m, nome, look):
    """Separa em outra peça os triângulos marcados (olhos, dentes), com material próprio."""
    b = c.body; q = Part(b.v, b.t[m], b.uv[m], look, b.w, 80, 1, nome); q.cor = b.cor; b.only(~m); c.parts.append(q)
    return q


def lobo_corpo(costas, lado, barriga, focinho, escuro, olho, luz=None, pelo=260, comp=.30, semente=0, tom_olho=(.02, .02, .02)):
    c, n = lobo_base(); lobo_forma(c); b = c.body; v = b.v
    def cor(v):
        q = ruido(v, 4.5, 1); z = v[:, 2] + .22 * (q - .5); C = mistura(barriga, lado, (z - 1.38) / .22); C = mistura(C, costas, (z - 1.78) / .24)
        perna = (v[:, 2] < 1.25); C = np.where(perna[:, None], mistura(np.array(barriga) * .8 + np.array(lado) * .2, lado, (z - .35) / .75), C)
        rabo = v[:, 1] > 1.75; C = np.where(rabo[:, None], mistura(mistura(lado, costas, (z - 1.8) / .3), escuro, (v[:, 1] - 3.05) / .35), C)
        # Cabeça: testa escura, máscara clara no focinho e nas bochechas.
        H = mistura(focinho, costas, (v[:, 2] - 2.42 - .28 * np.clip(v[:, 1] + 1.75, 0, 1) + .12 * (q - .5)) / .12); C = np.where((v[:, 1] < -1.05)[:, None] & (v[:, 2] > 2.02)[:, None], H, C)
        nariz = np.linalg.norm((v - [0, -1.93, 2.50]) * [1, 1, 1.1], axis=1) < .075; C[nariz] = (.05, .05, .055)
        return C * (.86 + .28 * ruido(v, 14, 5))[:, None]
    b.cor = np.clip(cor(v), 0, .8); grao(b, .55, 'pelo', .42, 1, 1, 256)
    q = v[b.t].mean(1); den = np.isin(n, [12])[b.t].all(1); solta(c, den, 'dentes', dict(color=(.86, .82, .70)))
    ol = np.isin(n, [353])[b.t].all(1); o = solta(c, ol, 'olhos', dict(color=CINZA)); C = np.tile(np.array(olho, float), (len(v), 1))
    for s in (-1, 1):
        k = (n == 353) & (v[:, 0] * s > 0); m = (v[k].min(0) + v[k].max(0)) / 2; d = unit(V(s * .42, -1, .05)); R = np.ptp(v[k], axis=0).max() / 2; a = (v[k] - m) @ d / R; C[k] = np.where((a > .93)[:, None], tom_olho, np.where((a > .55)[:, None], olho, np.array(olho) * .5))
    o.cor = np.clip(C, 0, .8)
    if luz: o.cor = None; o.looks = [dict(color=luz, luz=1)]
    def onde(v):
        d = np.zeros(len(v)); d += 2.4 * ((v[:, 1] > -1.3) & (v[:, 1] < -.35) & (v[:, 2] > 1.35)); d += 1. * ((v[:, 1] >= -.35) & (v[:, 1] < 1.6) & (v[:, 2] > 1.25)); d += 1.6 * (v[:, 1] >= 1.6) * (v[:, 2] > 1.3)
        d += .6 * ((v[:, 1] > 1.0) & (v[:, 2] > .8) & (v[:, 2] <= 1.4)); d += 1.2 * ((v[:, 1] > -1.35) & (v[:, 1] < -1.05) & (abs(v[:, 0]) > .17)); return d * ~((v[:, 1] < -.98) & (v[:, 2] > 2.66)) + 1e-9
    def tam(v): return comp * (.75 + .55 * ((v[:, 1] > -1.2) & (v[:, 1] < -.3)) + .5 * (v[:, 1] > 1.7) - .3 * (v[:, 1] < -1.1))
    return c, tufos(c, b, onde, tam, .16, pelo, .22, semente)


def lobo_pose(c, passo, cabeca=(0, 0), pescoco=0, rabo=(0, 0), agacha=.06, boca=0):
    """passo: deslocamento (y, altura) de cada pata: dianteira L, R, traseira L, R."""
    c.anda((0, 0, -agacha))
    c.gira('b_Neck', rot(X, pescoco)); c.gira('b_Head', rot(Z, cabeca[1]) @ rot(X, cabeca[0])); c.gira('b_Jaw', rot(X, boca))
    for i, n in enumerate(('b_Tail01', 'b_Tail02', 'b_Tail03', 'b_Tail04')): c.gira(n, rot(X, rabo[0] * (1.2 if i == 0 else .8)) @ rot(Z, rabo[1]))
    for (s, up, lo, foot, joelho), (dy, dz) in zip((('Left', 'UpperArm', 'ForeArm', 'Hand01', 1), ('Right', 'UpperArm', 'ForeArm', 'Hand01', 1), ('Left', 'Leg01', 'Leg02', 'Foot01', -1), ('Right', 'Leg01', 'Leg02', 'Foot01', -1)), passo):
        f = f'b_{s}{foot}'; alvo = c.H[f] + V(0, dy, dz); R0 = c.R(f).copy(); c._dois(f'b_{s}{up}', f'b_{s}{lo}', f, alvo, V(0, joelho, .1), None)
        c.gira(f, rot(X, -28 if dz > .03 else 0) @ c.R(f).T)


# ------------------------------------------------------------ Dragão

def dragao_malha():
    v, t, *_ = abre('dragon.blend', ['Dragon.001']); r = ilhas(t, len(v)); n = np.bincount(r, minlength=len(v))[r]
    return v, t, n


def curva(P, n):
    """Curva suave (Catmull-Rom) por alguns pontos."""
    P = np.asarray(P, float); P = np.concatenate([[2 * P[0] - P[1]], P, [2 * P[-1] - P[-2]]]); out = []
    for t in np.linspace(0, len(P) - 3, n):
        i = min(int(t), len(P) - 4); u = t - i; a, b, c, d = P[i:i + 4]; out.append(.5 * (2 * b + (c - a) * u + (2 * a - 5 * b + 4 * c - d) * u ** 2 + (3 * b - a - 3 * c + d) * u ** 3))
    return np.array(out)


def asa_dragao(s, osso, pele, borda, garra):
    """Asa de morcego: braço, garra, quatro dedos compridos e a membrana esticada entre eles, com a barra recortada."""
    m = lambda *p: V(*p) * [s, 1, 1]; O, C, P = m(1.3, 8.2, .2), m(6.2, 10.6, 4.6), m(8.0, 7.6, 10.2); B = m(1.7, 14.2, -.2); out = []
    dedos = [curva([P, m(12.4, 7.2, 12.6), m(16.6, 9.6, 10.6), m(19.0, 12.0, 6.6)], 15), curva([P, m(12.2, 9.6, 10.4), m(15.2, 13.0, 6.6), m(15.8, 15.2, 1.8)], 15), curva([P, m(10.4, 11.0, 8.6), m(11.8, 14.6, 4.2), m(11.4, 17.0, -.6)], 15), curva([P, m(8.4, 11.6, 7.2), m(7.8, 15.2, 3.0), m(6.8, 17.4, -.8)], 15)]
    braco = curva([O, m(3.6, 10.0, 2.0), C, m(7.4, 9.0, 7.6), P], 15); u = np.linspace(0, 1, 15); pinta = lambda p, c: (setattr(p, 'cor', np.tile(np.array(c, float), (len(p.v), 1))), out.append(grao(p, 5., 'escamas', .5, 4, 1, 128)))
    pinta(tubo(braco, np.interp(u, [0, .2, .5, .75, 1], [1.0, .95, .66, .52, .55]), None, 10, name='asa', ang=80), osso)
    for d, r in zip(dedos, (.40, .34, .32, .32)): pinta(tubo(d, r * (1 - .82 * u), None, 7, name='dedo', ang=80), osso)
    out.append(tubo(curva([P, P + m(.3, -1.2, .9), P + m(.1, -2.2, .5)], 5), [.42, .34, .22, .12, .02], dict(color=garra), 7, name='garra'))
    # Membrana: linhas do pulso para a barra, colunas de um dedo ao outro.
    raiz = braco[::-1]; barra = lambda a, b, h: a * (1 - h) + b * h
    for i, (A, D) in enumerate(zip(dedos, dedos[1:] + [None])):
        nc = 7 if D is not None else 9; G = []
        for q in np.linspace(0, 1, 10):
            linha = []
            for h in np.linspace(0, 1, nc):
                f = q * (1 - .20 * math.sin(math.pi * h)); g = lambda K: np.array([np.interp(f, u, K[:, k]) for k in range(3)])
                if D is not None: x = barra(g(A), g(D), h)
                else: r0 = np.array([np.interp(h, u, raiz[:, k]) for k in range(3)]); x = barra(r0 + (g(A) - P) * (1 - h), r0 * (1 - f) + B * f, h) if h < 1 else barra(O, B, f)
                linha.append(x + V(-s * .25, -.75, .15) * math.sin(math.pi * h) * math.sin(math.pi * min(f * 1.1, 1)))
            G.append(linha)
        G = np.array(G); p = grade(G, None, name='membrana', ang=180); H = np.repeat(np.linspace(0, 1, 10), nc); J = np.tile(np.linspace(0, 1, nc), 10); p.cor = mistura(borda, pele, (np.sin(np.pi * J) * .9 + .15) * (1 - .55 * H ** 3)) * (.85 + .3 * ruido(p.v, 1.3, 7))[:, None]
        grao(p, 7., 'carne', .35, 2, 2, 128); out.append(p)
    return out


# ------------------------------------------------------------ Aranha

def aranha_partes():
    preto = dict(color=(.13, .10, .10), det='carne', k=.7, rep=2); out = []
    def mancha(a):
        s = a.shape[0]; y, x = np.mgrid[0:s, 0:s] / s * 2 - 1; ax = abs(x); w = .06 * np.sin(17 * y + 3) + .04 * np.sin(31 * ax + 11 * y)
        m = np.zeros((s, s), bool)
        for y0, L in ((-.62, .30), (-.28, .46), (.08, .54), (.42, .42)): m |= (abs(y - y0 - .55 * ax + w) < .085 * (1.25 - ax / L)) & (ax < L)
        m |= (ax < .055 + .04 * np.sin(13 * y)) & (abs(y) < .72); a[m] = np.array([.50, .13, .05]) * (.8 + .4 * np.random.default_rng(1).random((m.sum(), 1))); b = (~m) & (np.hypot(x * .9, y) > .80); a[b] = a[b] * .8; return a
    ab = bola((0, .50, .50), (.40, .50, .36), None, 36, 24, 'abdome'); q = (ab.v - [0, .50, .50]) / [.40, .50, .36]; ab.v[:, 2] += .05 * np.exp(-((q[:, 1] + .1) / .5) ** 2) * np.clip(q[:, 2], 0, 1); ab.v[:, 0] *= 1 - .14 * np.clip(-q[:, 1], 0, 1)
    f = ab.v[ab.t]; ab.uv = np.stack([(f[..., 0] / .42 + 1) / 2, (f[..., 1] - .5) / .52 / 2 + .5], -1).clip(0, 1); ab.looks = [dict(color=(.12, .09, .09), det='carne', k=.8, rep=3, pinta=mancha, px=512)]; out.append(ab)
    ct = bola((0, -.20, .36), (.215, .27, .135), preto, 24, 14, 'torax'); q = ct.v - [0, -.20, .36]; ct.v[:, 2] += .035 * np.exp(-((q[:, 1] + .16) / .09) ** 2) * (q[:, 2] > 0) - .022 * np.exp(-((q[:, 1] - .05) / .05) ** 2 - (q[:, 0] / .03) ** 2) * (q[:, 2] > 0); out.append(ct)
    out += [tubo([(0, .00, .37), (0, .07, .39), (0, .13, .41)], [.07, .045, .07], preto, 10), bola((0, .99, .44), (.05, .06, .05), preto, 10, 7)]
    for s in (-1, 1):
        # Olhos em duas fileiras, quelíceras com presas e palpos.
        for x, y, z, r in ((.035, -.452, .425, .024), (.088, -.432, .428, .018), (.045, -.418, .468, .016), (.105, -.385, .466, .014)): out.append(bola((s * x, y, z), r, dict(color=(.75, .10, .04), luz=1), 9, 7, 'olho'))
        out += [tubo([(s * .058, -.40, .36), (s * .066, -.475, .335), (s * .064, -.495, .25), (s * .055, -.480, .195)], [.050, .062, .055, .030], preto, 10, name='quelicera'), tubo([(s * .055, -.485, .205), (s * .050, -.502, .150), (s * .030, -.490, .095), (s * .018, -.470, .070)], [.024, .018, .010, .001], dict(color=(.30, .06, .04)), 7, name='presa')]
        out.append(perna_aranha([V(s * .115, -.37, .33), V(s * .175, -.50, .40), V(s * .185, -.62, .36), V(s * .150, -.70, .22), V(s * .125, -.73, .135)], [.034, .036, .033, .028, .018], 6))
        for a, L, h in ((28, 1.02, .56), (64, .90, .60), (106, .88, .60), (148, 1.08, .56)):
            d = V(s * math.sin(math.radians(a)), -math.cos(math.radians(a)), 0); o = V(0, -.17, .33) + d * [.165, .20, 0]; e = unit(d + V(0, 0, 0)); g = V(-d[1], d[0], 0) * s * (.10 if a < 90 else -.10)
            out.append(perna_aranha([o, o + e * .10 + Z * .05, o + e * (L * .42) + Z * (h - .02) * .72, o + e * (L * .54) + Z * (h - .02) * .76 + g * .3, o + e * (L * .86) + V(0, 0, -.06) + g * .8, V(*(o + e * L * 1.02 + g)[:2], .015)], [.050, .054, .046, .042, .029, .012], 8))
    return out


def perna_aranha(P, r, n):
    """Perna em segmentos: gorda no meio, fina e marcada de vermelho em cada junta."""
    pts, rr, cc = [], [], []
    for i in range(len(P) - 1):
        for u in (0, .10, .32, .68, .92):
            pts.append(P[i] * (1 - u) + P[i + 1] * u); q = r[i] * (1 - u) + r[i + 1] * u; rr.append(q * (.80 if u == 0 else .95 if u in (.10, .92) else 1.10)); cc.append((.50, .13, .06) if u in (0, .10) and i else (.15, .12, .12))
    pts.append(P[-1]); rr.append(r[-1] * .4); cc.append((.10, .08, .08)); p = tubo(pts, rr, None, n, name='perna', ang=70); m = len(p.v) // n; cc = [cc[0]] + cc + [cc[-1]]; p.cor = np.repeat(np.array(cc)[:m], n, 0) * .9; return grao(p, .25, 'carne', .7, 2, 2, 64)


def cerdas(parts, n, comp, cor, semente=2):
    """Pelos duros espetados (aranha)."""
    rng = np.random.default_rng(semente); ps = [p for p in parts if p.name in ('abdome', 'torax', 'perna')]; vv, tt = [], []; A = [np.linalg.norm(np.cross(p.v[p.t[:, 1]] - p.v[p.t[:, 0]], p.v[p.t[:, 2]] - p.v[p.t[:, 0]]), axis=1) for p in ps]; S = np.array([a.sum() for a in A]); S /= S.sum()
    for p, a, s in zip(ps, A, S):
        N = normals(p.v, p.t); C = p.v.mean(0)
        for f in rng.choice(len(p.t), int(n * s), p=a / a.sum()):
            o = p.v[p.t[f]].mean(0); m = unit(N[p.t[f]].mean(0)); d = unit(m + V(0, .35, -.2) + rng.normal(0, .25, 3)); u = unit(np.cross(d, m) + 1e-6); w = .0045; L = comp * rng.uniform(.6, 1.3); k = len(vv); o = o - m * .004
            vv += [o - u * w, o + u * w, o + np.cross(d, u) * w * 1.6, o + d * L]; tt += [[k, k + 1, k + 3], [k + 1, k + 2, k + 3], [k + 2, k, k + 3]]
    return Part(vv, tt, np.zeros((len(tt), 3, 2)) + .5, dict(color=cor), None, 60, 1, 'cerdas')
