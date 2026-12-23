"""Corpo, pose, roupas e montagem das miniaturas 3D (ver receitas.py).

O corpo vem do MakeHuman (add-on MPFB), com os dedos articulados. Daqui em diante
tudo é feito em numpy: a pose dobra o esqueleto com IK, `segura` fecha os dedos em
volta do cabo e devolve onde a arma fica, e as roupas são cascas tiradas da própria
pele, então nada flutua nem atravessa.

Unidades em metros, z para cima, o personagem olha para -y. O lado R dele fica em -x.
"""
import bpy, os, re, math, glob, importlib, addon_utils
import numpy as np
from mathutils import Matrix, Vector, Quaternion
from mathutils.bvhtree import BVHTree

PACKS = os.environ['MINIATURAS_PACOTES']
MPFB = 'bl_ext.user_default.mpfb'
V = lambda *a: np.array(a, float)
unit = lambda v: np.asarray(v, float) / max(np.linalg.norm(v), 1e-12)
X, Y, Z = V(1, 0, 0), V(0, 1, 0), V(0, 0, 1)


def rot(axis, deg):
    """Matriz 3x3 de rotação em torno de um eixo."""
    a, x = math.radians(deg), unit(axis)
    K = np.array([[0, -x[2], x[1]], [x[2], 0, -x[0]], [-x[1], x[0], 0]])
    return np.eye(3) + math.sin(a) * K + (1 - math.cos(a)) * K @ K


def between(a, b):
    """Menor rotação que leva a direção a até b."""
    a, b = unit(a), unit(b); c = np.cross(a, b); s = np.linalg.norm(c)
    if s < 1e-9: return np.eye(3) if a @ b > 0 else rot(np.cross(a, X if abs(a[0]) < .9 else Y), 180)
    return rot(c, math.degrees(math.atan2(s, a @ b)))


def frame(p, x, y, z):
    M = np.eye(4); M[:3, :3] = np.column_stack([x, y, z]); M[:3, 3] = p
    return M


def move(M, p):
    return p @ M[:3, :3].T + M[:3, 3]


# ------------------------------------------------------------ Peças

class Part:
    """Malha: v (n,3), t triângulos (m,3), uv (m,3,2), look por triângulo, w pesos (n, ossos) ou None (rígida)."""

    def __init__(self, v, t, uv, look, w=None, ang=60, keep=1.0, name=''):
        self.v, self.t, self.uv = np.asarray(v, float), np.asarray(t, int), np.asarray(uv, float)
        self.looks = look if isinstance(look, list) else [look]
        self.m = np.zeros(len(self.t), int)
        self.w, self.ang, self.keep, self.name, self.detail, self.cor, self.nor = w, ang, keep, name, None, None, None  # nor: normais prontas (pelo), no lugar das calculadas

    def only(self, mask):
        self.t, self.uv, self.m = self.t[mask], self.uv[mask], self.m[mask]
        return self

    def at(self, M):
        flip = np.linalg.det(M[:3, :3]) < 0
        p = Part(move(M, self.v), self.t[:, ::-1] if flip else self.t, self.uv[:, ::-1] if flip else self.uv, self.looks, None, self.ang, self.keep, self.name)
        p.m, p.cor = self.m, self.cor
        return p


def normals(v, t):
    n = np.cross(v[t[:, 1]] - v[t[:, 0]], v[t[:, 2]] - v[t[:, 0]])
    out = np.zeros_like(v)
    for k in range(3): np.add.at(out, t[:, k], n)
    return out / np.maximum(np.linalg.norm(out, axis=1, keepdims=True), 1e-12)


def neighbours(t, n):
    e = np.unique(np.sort(np.concatenate([t[:, [0, 1]], t[:, [1, 2]], t[:, [2, 0]]]), axis=1), axis=0)
    return e, np.bincount(e.ravel(), minlength=n)


def smooth(v, t, times, lock=None, k=.5):
    e, deg = neighbours(t, len(v))
    v = v.copy()
    for _ in range(times):
        s = np.zeros_like(v); np.add.at(s, e[:, 0], v[e[:, 1]]); np.add.at(s, e[:, 1], v[e[:, 0]])
        d = s / np.maximum(deg, 1)[:, None] - v; d[deg == 0] = 0
        if lock is not None: d[lock] = 0
        v += d * k
    return v


def border(t):
    """Arestas (dirigidas) da borda aberta de uma malha."""
    d = np.concatenate([t[:, [0, 1]], t[:, [1, 2]], t[:, [2, 0]]])
    s = set(map(tuple, d.tolist()))
    return np.array([p for p in s if (p[1], p[0]) not in s], int).reshape(-1, 2)


def recorta(b, s, n):
    """Parte da malha onde o campo s é positivo, com os triângulos da borda cortados na linha s = 0."""
    s = np.where(abs(s) < 1e-9, 1e-9, s); on = s[b.t] > 0; k = on.sum(1); v, w, m, new = [b.v], [b.w], [n], {}
    T, U = [b.t[k == 3]], [b.uv[k == 3]]; tt, uu = [], []
    def mid(i, j):
        key = (min(i, j), max(i, j))
        if key not in new:
            a, c = key; f = s[a] / (s[a] - s[c]); new[key] = len(b.v) + len(new)
            v.append((b.v[a] * (1 - f) + b.v[c] * f)[None]); w.append((b.w[a] * (1 - f) + b.w[c] * f)[None]); m.append((n[a] * (1 - f) + n[c] * f)[None])
        return new[key]
    for f in np.nonzero((k > 0) & (k < 3))[0]:
        t, u, o = b.t[f], b.uv[f], on[f]; q, r = [], []
        for i in range(3):
            j = (i + 1) % 3
            if o[i]: q.append(t[i]); r.append(u[i])
            if o[i] != o[j]: g = s[t[i]] / (s[t[i]] - s[t[j]]); q.append(mid(int(t[i]), int(t[j]))); r.append(u[i] * (1 - g) + u[j] * g)
        for i in range(1, len(q) - 1): tt.append([q[0], q[i], q[i + 1]]); uu.append([r[0], r[i], r[i + 1]])
    if tt: T.append(np.array(tt)); U.append(np.array(uu))
    return np.concatenate(v), np.concatenate(w), np.concatenate(T), np.concatenate(U), np.concatenate(m)


# ------------------------------------------------------------ MakeHuman

def mpfb():
    addon_utils.extensions_refresh()
    addon_utils.enable(MPFB, default_set=True)
    bpy.context.preferences.addons[MPFB].preferences.mpfb_user_data = PACKS
    svc = lambda f, c: getattr(importlib.import_module(f'{MPFB}.services.{f}'), c)
    svc('locationservice', 'LocationService').__init__()
    return svc('humanservice', 'HumanService'), svc('targetservice', 'TargetService')


def mhmat(folder, name=None):
    """Textura de cor de um material do MakeHuman."""
    for f in sorted(glob.glob(os.path.join(folder, name or '*.mhmat'))):
        m = re.search(r'^diffuseTexture\s+(.+?)\s*$', open(f, errors='ignore').read(), re.M)
        if m: return os.path.normpath(os.path.join(os.path.dirname(f), m[1]))


class Corpo:
    ARM = ('clavicle', 'shoulder01', 'upperarm01', 'upperarm02', 'lowerarm01', 'lowerarm02', 'wrist', 'metacarpal', 'finger')

    def __init__(self, pele, sexo=1, idade=.5, musculo=.6, peso=.5, altura=.5, proporcao=.6, raca=(0, 1, 0), alvos=None, busto=.45, tom=None):
        bpy.ops.wm.read_factory_settings(use_empty=True)
        self.HS, self.TS = mpfb()
        self.h = h = self.HS.create_human(macro_detail_dict=dict(
            gender=sexo, age=idade, muscle=musculo, weight=peso, proportions=proporcao, height=altura, cupsize=busto, firmness=.6,
            race=dict(asian=raca[0], caucasian=raca[1], african=raca[2])))
        for name, w in (alvos or {}).items():
            # "lr-" aplica nos dois lados.
            for n in (('l-' + name[3:], 'r-' + name[3:]) if name.startswith('lr-') else (name,)):
                f = self.TS.target_full_path(n) or next(iter(glob.glob(os.path.join(os.path.dirname(importlib.import_module(MPFB).__file__), 'data/targets/expression/units/caucasian', n + '.target.gz'))), None)
                if not f: raise KeyError(n)
                self.TS.load_target(h, f, weight=w)
        self.TS.bake_targets(h)
        self.rig = self.HS.add_builtin_rig(h, 'default')
        B = self.rig.data.bones
        self.bones = [b.name for b in B]; self.ix = {n: i for i, n in enumerate(self.bones)}
        W = self.rig.matrix_world
        self.H = {b.name: np.array(W @ b.head_local) for b in B}; self.T = {b.name: np.array(W @ b.tail_local) for b in B}
        self.kids = {b.name: [b.name] + [c.name for c in b.children_recursive] for b in B}
        self.D = np.tile(np.eye(4), (len(B), 1, 1))
        body = self._read(h, dict(img=mhmat(os.path.join(PACKS, 'data/skins', pele)), **(tom or {})))
        inside = self._group(h, 'body')
        body.only(inside[body.t].all(1))
        # A cabeça tem a sua própria fatia da textura, para o rosto ficar nítido.
        self.full = Part(body.v, body.t.copy(), body.uv.copy(), body.looks, body.w)
        head = self.weight(body, 'neck02', 'neck03', 'head', under='head')
        body.looks = [body.looks[0], dict(body.looks[0], px=512, face=1)]
        body.m = (head[body.t].mean(1) > .5).astype(int)
        body.detail = np.clip(head * 1.0 + self.weight(body, 'wrist', side=None) * .8, 0, 1)
        body.name = 'pele'
        self.body, self.parts, self.hide, self.props = body, [body], np.zeros(len(body.v), bool), []
        self.camadas = set()
        self.tall = body.v[np.unique(body.t)][:, 2].max()

    def _group(self, o, name):
        i = o.vertex_groups[name].index; out = np.zeros(len(o.data.vertices), bool)
        for v in o.data.vertices:
            if any(g.group == i and g.weight > .5 for g in v.groups): out[v.index] = True
        return out

    def _read(self, o, look):
        me = o.data; M = np.array(o.matrix_world)
        v = np.empty(len(me.vertices) * 3); me.vertices.foreach_get('co', v); v = move(M, v.reshape(-1, 3))
        me.calc_loop_triangles(); n = len(me.loop_triangles)
        t = np.empty(n * 3, np.int64); me.loop_triangles.foreach_get('vertices', t)
        l = np.empty(n * 3, np.int64); me.loop_triangles.foreach_get('loops', l)
        uv = np.zeros((len(me.loops), 2))
        if me.uv_layers.active:
            a = np.empty(len(me.loops) * 2); me.uv_layers.active.data.foreach_get('uv', a); uv = a.reshape(-1, 2)
        w = np.zeros((len(v), len(self.bones)))
        names = {g.index: self.ix.get(g.name) for g in o.vertex_groups}
        for p in me.vertices:
            for g in p.groups:
                b = names.get(g.group)
                if b is not None: w[p.index, b] = g.weight
        s = w.sum(1); w[s < 1e-6, self.ix['spine03']] = 1
        return Part(v, t.reshape(-1, 3), uv[l].reshape(-1, 3, 2), look, w / np.maximum(w.sum(1, keepdims=True), 1e-9))

    def weight(self, part, *prefixes, side=None, under=None):
        """Quanto cada vértice obedece aos ossos com esses começos de nome."""
        under = set(self.kids[under]) if under else ()
        k = [i for i, b in enumerate(self.bones) if (b.startswith(prefixes) or b in under or (('finger' in b or 'metacarpal' in b) and 'wrist' in prefixes))
             and (side is None or b.endswith('.' + side))]
        return part.w[:, k].sum(1)

    def veste(self, nome, tipo='clothes', esconde=True, keep=1.0, mat=None, inflar=0, ang=75, **look):
        """Veste uma peça do MakeHuman, já ajustada a este corpo."""
        folder = os.path.join(PACKS, 'data', tipo, nome)
        f = sorted(glob.glob(folder + '/*.mhclo'))[0]
        old = {g.name for g in self.h.vertex_groups}
        o = self.HS.add_mhclo_asset(f, self.h, asset_type={'clothes': 'Clothes', 'hair': 'Hair', 'eyes': 'Eyes', 'teeth': 'Teeth', 'eyebrows': 'Eyebrows'}[tipo],
                                    subdiv_levels=0, material_type='MAKESKIN')
        img = os.path.join(folder, mat) if mat else mhmat(folder)
        if tipo in ('hair', 'eyebrows'): look = dict(alfa=True, **look)
        p = self._read(o, dict(img=img, **look) if img and 'det' not in look else look)
        p.keep, p.ang, p.name = keep, ang, nome
        if inflar: p.v = p.v + normals(p.v, p.t) * inflar
        if esconde:
            for g in self.h.vertex_groups:
                if g.name not in old and g.name.startswith('Delete'): self.hide |= self._group(self.h, g.name)
        if tipo == 'hair':
            # O couro cabeludo recua, para não furar o cabelo.
            b = self.body; k = self._group(self.h, 'scalp') & (b.v[:, 2] > self.H['eye.L'][2] + .03); b.v[k] -= normals(b.v, b.t)[k] * .011
        elif tipo == 'clothes' and esconde: self.camadas.add(nome)
        self.parts.append(p)
        return p

    def casca(self, onde, folga, look, liso=4, aba=.004, esconde=True, keep=.5, ang=60, name='casca', puxa=None):
        """Peça tirada da própria pele: `onde` (função dos vértices) escolhe a região; ela é alisada, afastada e ganha espessura."""
        b = self.full; s = onde(b); bv, bw, T, uv, cut = recorta(b, s, normals(b.v, b.t))
        ids = np.unique(T); back = np.full(len(bv), -1); back[ids] = np.arange(len(ids)); T = back[T]
        n = cut[ids]; bv, w = bv[ids], bw[ids]
        rim = border(T); lock = np.zeros(len(ids), bool); lock[rim.ravel()] = True
        v = smooth(bv, T, liso, lock); off = smooth(n, T, liso + 2)
        off /= np.maximum(np.linalg.norm(off, axis=1, keepdims=True), 1e-9)
        # Alisar encolhe: garante a folga sobre a pele original.
        d = ((v - bv) * n).sum(1); g = folga(bv) if callable(folga) else folga
        out = v + off * (g + np.maximum(-d, 0))[:, None]
        if puxa is not None: out = puxa(out)
        # Por fora das camadas que já existem aqui.
        for q in self.parts:
            if q is self.body or q.name not in self.camadas or not len(q.t) or q.w is None: continue
            near = onde(q) > -.3; t = q.t[near[q.t].any(1)]
            if not len(t): continue
            qn = normals(q.v, q.t); tree = BVHTree.FromPolygons(q.v.tolist(), t.tolist())
            for _ in range(2):
                for i in range(len(out)):
                    h = tree.find_nearest(Vector(out[i]), .05)
                    if h[0] is None: continue
                    m = qn[t[h[2]]].mean(0); gap = (out[i] - np.array(h[0])) @ m
                    if gap < .0075 and m @ off[i] > .3: out[i] += off[i] * (.0075 - gap)
        if aba and len(rim):
            # Borda dobrada para dentro, para a peça ter espessura.
            r = np.unique(rim); k = np.full(len(ids), -1); k[r] = np.arange(len(r)) + len(out)
            inner = bv[r] - n[r] * .002
            q = np.concatenate([np.stack([rim[:, 1], rim[:, 0], k[rim[:, 0]]], 1), np.stack([rim[:, 1], k[rim[:, 0]], k[rim[:, 1]]], 1)])
            vu = np.zeros((len(ids) + len(r), 2)); vu[T.ravel()] = uv.reshape(-1, 2); vu[len(ids):] = vu[r]
            out, w, T, uv = np.concatenate([out, inner]), np.concatenate([w, w[r]]), np.concatenate([T, q]), np.concatenate([uv, vu[q]])
        if esconde:
            inside = s > 0; t = b.t[~inside[b.t].all(1)]; edge = np.zeros(len(b.v), bool); edge[t.ravel()] = True; inside &= ~edge
            self.hide |= inside
            for q in self.parts:
                if q is self.body or q.w is None or q.name not in self.camadas: continue
                k = onde(q) > 0
                for _ in range(2): r = q.t[~k[q.t].all(1)]; k[r.ravel()] = False
                q.only(~k[q.t].all(1))
            self.camadas.add(name)
        p = Part(out, T, uv, look, w, ang, keep, name); self.parts.append(p)
        return p

    # -------------------------------------------------------- Pose

    def p(self, bone, tail=False):
        """Onde está a base (ou a ponta) de um osso agora."""
        return move(self.D[self.ix[bone]], (self.T if tail else self.H)[bone])

    def R(self, bone):
        return self.D[self.ix[bone]][:3, :3]

    def gira(self, bone, R, pivot=None):
        """Gira um osso e tudo que pende dele, em eixos do mundo."""
        if not isinstance(R, np.ndarray): R = rot(*R)
        c = self.p(bone) if pivot is None else pivot
        M = np.eye(4); M[:3, :3] = R; M[:3, 3] = c - R @ c
        k = [self.ix[n] for n in self.kids[bone]]
        self.D[k] = M @ self.D[k]

    def anda(self, d):
        self.D[:, :3, 3] += np.asarray(d, float)

    def coluna(self, curva=0, lado=0, torce=0):
        """Dobra a coluna: graus para a frente, para o lado e de torção."""
        for b in ('spine04', 'spine03', 'spine02', 'spine01'):
            self.gira(b, rot(X, curva / 4) @ rot(Y, lado / 4) @ rot(Z, torce / 4))

    def cabeca(self, baixo=0, vira=0, tomba=0):
        for b in ('neck01', 'neck02', 'head'): self.gira(b, rot(Z, vira / 3) @ rot(X, baixo / 3) @ rot(Y, tomba / 3))

    def _dois(self, a, m, e, alvo, dica, twist):
        """IK de dois ossos: raiz a, meio m, ponta e."""
        A, J, E = self.p(a), self.p(m), self.p(e)
        l1, l2 = np.linalg.norm(J - A), np.linalg.norm(E - J)
        d = alvo - A; L = np.linalg.norm(d)
        if L > (l1 + l2) * .995:
            print(f'  aviso: {e} não alcança por {L - (l1 + l2) * .995:.3f} m'); L = (l1 + l2) * .995
        L = max(L, abs(l1 - l2) * 1.05); d = unit(d)
        x = (l1 ** 2 - l2 ** 2 + L ** 2) / (2 * L); hh = math.sqrt(max(l1 ** 2 - x ** 2, 0))
        s = unit(dica - d * (dica @ d))
        bend0 = np.cross(J - A, E - J); local = self.R(a).T @ bend0
        self.gira(a, between(J - A, d * x + s * hh))
        self.gira(m, between(self.p(e) - self.p(m), A + d * L - self.p(m)))
        # O cotovelo (ou joelho) dobra no eixo dele: a sobra vira torção do osso de cima.
        ax = unit(self.p(m) - A); want = np.cross(ax, unit(self.p(e) - self.p(m)))
        if np.linalg.norm(want) > .08:
            have = self.R(a) @ local; have = unit(have - ax * (have @ ax)); want = unit(want)
            deg = math.degrees(math.atan2(np.cross(have, want) @ ax, have @ want))
            lower = self.D[[self.ix[n] for n in self.kids[m]]].copy()
            self.gira(a, rot(ax, deg * .5)); self.gira(twist or a, rot(ax, deg * .5), A)
            # O antebraço já estava no lugar; só o músculo de cima torce.
            self.D[[self.ix[n] for n in self.kids[m]]] = lower
            self.gira(m, rot(unit(self.p(e) - self.p(m)), 0))

    def braco(self, s, pulso, cotovelo=None, ombro=.18):
        """Leva o pulso a um ponto. O ombro acompanha um pouco."""
        side = -1 if s == 'R' else 1
        dica = V(side * .7, .35, -.8) if cotovelo is None else np.asarray(cotovelo, float)
        now, goal = self.p('wrist.' + s) - self.p('upperarm01.' + s), pulso - self.p('upperarm01.' + s)
        q = Matrix(between(now, goal)).to_quaternion(); ax, an = q.to_axis_angle()
        self.gira('clavicle.' + s, rot(np.array(ax), math.degrees(an) * ombro * .5)); self.gira('shoulder01.' + s, rot(np.array(ax), math.degrees(an) * ombro * .5))
        self._dois('upperarm01.' + s, 'lowerarm01.' + s, 'wrist.' + s, np.asarray(pulso, float), dica, 'upperarm02.' + s)

    def perna(self, s, x, y, vira=0, sobe=0, ponta=0, joelho=None):
        """Põe o pé no chão em (x, y), virado `vira` graus para fora; sobe levanta e ponta inclina o pé."""
        side = -1 if s == 'R' else 1
        R = rot(Z, side * vira) @ rot(X, ponta)
        toe, ank = self.H['toe2-1.' + s], self.H['foot.' + s]
        alvo = V(x, y, 0) + V(0, 0, toe[2] + sobe) + R @ (ank - toe) - V(0, 0, 0)
        dica = R @ V(side * .12, -1, 0) if joelho is None else np.asarray(joelho, float)
        self._dois('upperleg01.' + s, 'lowerleg01.' + s, 'foot.' + s, alvo, dica, 'upperleg02.' + s)
        self.gira('foot.' + s, R @ self.R('foot.' + s).T)

    # -------------------------------------------------------- Mãos

    def _mao(self, s):
        """Eixos da mão em repouso: f (dedos), a (para o indicador), n (para fora da palma), nós dos dedos."""
        k = np.mean([self.H[f'finger{i}-1.{s}'] for i in (2, 3, 4, 5)], 0)
        f = unit(k - self.H['wrist.' + s]); a = self.H[f'finger2-1.{s}'] - self.H[f'finger5-1.{s}']
        a = unit(a - f * (a @ f)); n = np.cross(f, a) * (1 if s == 'L' else -1)
        return f, a, n, k

    def vira_mao(self, s, Rt):
        """Orienta a mão; parte do giro vai para o antebraço, como no corpo de verdade."""
        w = 'wrist.' + s; ax = unit(self.p(w) - self.p('lowerarm01.' + s))
        q = Matrix(Rt @ self.R(w).T).to_quaternion()
        tw = 2 * math.degrees(math.atan2(np.array(q.axis if False else (q.x, q.y, q.z)) @ ax, q.w)); tw = (tw + 180) % 360 - 180
        if abs(tw) > 125: print(f'  aviso: antebraço {s} torcido {tw:.0f} graus')
        self.gira('lowerarm01.' + s, rot(ax, tw * .25)); self.gira('lowerarm02.' + s, rot(ax, tw * .4))
        self.gira(w, Rt @ self.R(w).T)

    def segura(self, s, onde, eixo, palma, raio=.015, cotovelo=None, inclina=.22, ombro=.18, folga=.0, dedos=True):
        """Segura um cabo que passa por `onde` na direção `eixo` (a ponta da arma sai pelo lado do indicador),
        com a palma virada para `palma`. Fecha os dedos no cabo e devolve a matriz da arma: origem no punho, +z = ponta, +y = fio."""
        f, a, n, k = self._mao(s)
        skin = BVHTree.FromPolygons(self.full.v.tolist(), self.full.t.tolist())
        hit = skin.ray_cast(Vector(k - f * .012), Vector(n), .08)
        thick = hit[3] if hit[0] else .014
        ax0 = unit(a + f * inclina); y0 = unit(f - ax0 * (f @ ax0))
        c0 = k - f * .010 + n * (thick + raio + folga)
        z = unit(eixo); nn = np.asarray(palma, float); nn = unit(nn - z * (nn @ z)); sg = np.sign(np.cross(y0, ax0) @ n)
        y = np.cross(z, nn) * sg
        F0, F1 = np.column_stack([np.cross(y0, ax0), y0, ax0]), np.column_stack([np.cross(y, z), y, z])
        Rt = F1 @ F0.T
        self.braco(s, np.asarray(onde, float) - Rt @ (c0 - self.H['wrist.' + s]), cotovelo, ombro)
        self.vira_mao(s, Rt)
        D = self.D[self.ix['wrist.' + s]]; c = move(D, c0); z = D[:3, :3] @ ax0; y = D[:3, :3] @ y0; nn = D[:3, :3] @ n
        if dedos: self._fecha(s, c, z, D[:3, :3] @ f, nn, raio)
        return frame(c, np.cross(y, z), y, z)

    def _fecha(self, s, c, z, f, n, r):
        far = lambda p: np.linalg.norm((p - c) - z * ((p - c) @ z))
        girth = np.linalg.norm(self.H[f'finger2-1.{s}'] - self.H[f'finger3-1.{s}']) * .42
        want = r + girth; ax = np.cross(f, n)
        for i in (2, 3, 4, 5):
            for j in (1, 2, 3):
                b = f'finger{i}-{j}.{s}'; h, t = self.p(b), self.p(b, True); best = None
                for d in range(0, 104, 3):
                    q = rot(ax, d) @ (t - h) + h; mid = (q + h) / 2
                    cost = (far(q) - want) ** 2 + 3 * max(0, want - far(mid)) ** 2 + 2 * max(0, want * .98 - far(q)) ** 2 + (d * 2e-5) ** 2
                    if best is None or cost < best[0]: best = (cost, d)
                self.gira(b, rot(ax, best[1]))
        # Polegar: fecha por cima, do outro lado do cabo.
        B = [f'finger1-{j}.{s}' for j in (1, 2, 3)]
        goal = c + n * want * .8 + f * want * -.35 + z * .012
        P = [self.p(b) for b in B] + [self.p(B[2], True)]
        rng = np.random.default_rng(1); best, x = None, np.zeros(5); span = 45.
        def bend(x):
            q = [P[0]]; R = rot(f, x[0]) @ rot(z, x[1]) @ rot(n, x[2]); e = unit(np.cross(P[2] - P[1], n) + 1e-6)
            Rs = [R]; Rs.append(R @ rot(e, x[3])); Rs.append(Rs[1] @ rot(e, x[4]))
            for k in range(3): q.append(q[-1] + Rs[k] @ (P[k + 1] - P[k]))
            return q, Rs
        for it in range(1500):
            y = x + rng.normal(0, span, 5) * (.05 + .95 * (1 - it / 1500)) if it else x
            y[:3] = np.clip(y[:3], -65, 65); y[3:] = np.clip(y[3:], -5, 70) * 1.
            q, _ = bend(y)
            cost = 40 * ((q[3] - goal) ** 2).sum() + 60 * (far(q[3]) - want) ** 2 + 80 * sum(max(0, want * 1.02 - far((q[k] * (1 - u) + q[k + 1] * u))) ** 2 for k in range(3) for u in (.5, 1)) \
                + 1e-7 * (y ** 2).sum()
            if best is None or cost < best: best, x = cost, y
        _, Rs = bend(x); prev = np.eye(3)
        for b, R in zip(B, Rs): self.gira(b, R @ prev.T); prev = R

    def mao(self, s, onde, dedos, palma, curva=(18, 25, 18), polegar=0, cotovelo=None, abre=0, ombro=.18):
        """Mão livre: pulso em `onde`, dedos e palma apontados, dedos meio dobrados."""
        f, a, n, k = self._mao(s)
        F = unit(dedos); N = np.asarray(palma, float); N = unit(N - F * (N @ F))
        Rt = np.column_stack([F, N, np.cross(F, N)]) @ np.column_stack([f, n, np.cross(f, n)]).T
        self.braco(s, np.asarray(onde, float), cotovelo, ombro); self.vira_mao(s, Rt)
        self.dobra(s, curva, polegar, abre)

    def dobra(self, s, curva, polegar=0, abre=0):
        f, a, n, k = self._mao(s); R = self.R('wrist.' + s); f, a, n = R @ f, R @ a, R @ n
        ax = np.cross(f, n)
        for i in (2, 3, 4, 5):
            self.gira(f'finger{i}-1.{s}', rot(n, abre * (3.5 - i) * (-1 if s == 'R' else 1)))
            for j in (1, 2, 3): self.gira(f'finger{i}-{j}.{s}', rot(ax, curva[j - 1] * (1 + .12 * (i - 2))))
        if polegar:
            for j in (1, 2, 3): self.gira(f'finger1-{j}.{s}', rot(unit(np.cross(a, n) * -1 + ax * .5), polegar * (.7 if j > 1 else .4)))

    def palma(self, s):
        """Matriz da mão agora: origem no meio da palma, x = indicador, y = dedos, z = para fora da palma."""
        f, a, n, k = self._mao(s); R = self.R('wrist.' + s); w = self.H['wrist.' + s]
        return frame(move(self.D[self.ix['wrist.' + s]], w + (k - w) * .62 + n * .02), R @ a, R @ f, R @ n)

    def alcance(self, s, fora, frente, cima):
        """Ponto medido a partir do ombro, em comprimentos de braço."""
        L = np.linalg.norm(self.H['wrist.' + s] - self.H['lowerarm01.' + s]) + np.linalg.norm(self.H['lowerarm01.' + s] - self.H['upperarm01.' + s])
        return self.p('upperarm01.' + s) + V(fora * (-1 if s == 'R' else 1), -frente, cima) * L

    def poe(self, M, *parts):
        """Põe peças rígidas (armas, objetos) na cena, no sistema de coordenadas M."""
        out = []
        for p in parts:
            for q in (p if isinstance(p, (list, tuple)) else [p]): out.append(q.at(M)); self.props.append(out[-1])
        return out

    def poe_arma(self, partes, punho, d, cima, r, r2, longe=.42, queda=.05):
        """Arma longa: punho na mão direita, cano em d, guarda-mão na esquerda."""
        M = self.segura('R', punho, cima, V(1, .1, 0) - cima * cima[0], r, inclina=.1, cotovelo=V(-1, .35, -.5))
        F = frame(M[:3, 3], np.cross(d, cima), d, cima); self.poe(F, partes)
        g = move(F, V(0, longe, queda)); self.segura('L', g, d * -1 if False else d, V(-.35, .1, .9), r2, inclina=.0, cotovelo=V(1, .1, -.7))
        return F

    def osso(self, bone, *parts):
        """Prende peças modeladas no corpo em repouso a um osso: acompanham a pose sem deformar."""
        for p in parts:
            for q in (p if isinstance(p, (list, tuple)) else [p]):
                q.w = np.zeros((len(q.v), len(self.bones))); q.w[:, self.ix[bone]] = 1; self.parts.append(q)

    def cranio(self):
        """Caixa da cabeça em repouso: centro, topo, meia largura, frente e trás (sem orelhas nem nariz)."""
        b = self.full; v = b.v[self.weight(b, 'head', under='head') > .6]; e = self.H['eye.L'][2]; v = v[v[:, 2] > e + .012]
        return V((v[:, 0].min() + v[:, 0].max()) / 2, (v[:, 1].min() + v[:, 1].max()) / 2, e), v[:, 2].max(), np.ptp(v[:, 0]) / 2, np.ptp(v[:, 1]) / 2

    # -------------------------------------------------------- Montagem

    def posa(self, part):
        """Dobra a malha com o esqueleto: metade linear, metade dual quaternion (junta sem murchar nem inchar)."""
        if part.w is None: return part.v
        use = np.nonzero(part.w.max(0) > 1e-4)[0]; w = part.w[:, use]; D = self.D[use]
        lin = np.einsum('vb,bij,vj->vi', w, D[:, :3, :3], part.v) + w @ D[:, :3, 3]
        q = np.array([tuple(Matrix(d[:3, :3]).to_quaternion()) for d in D])
        main = part.w[:, use].sum(0).argmax(); q[(q @ q[main]) < 0] *= -1
        t = D[:, :3, 3]
        def mul(a, b):
            w0, x0, y0, z0 = a.T; w1, x1, y1, z1 = b.T
            return np.stack([w0 * w1 - x0 * x1 - y0 * y1 - z0 * z1, w0 * x1 + x0 * w1 + y0 * z1 - z0 * y1, w0 * y1 - x0 * z1 + y0 * w1 + z0 * x1, w0 * z1 + x0 * y1 - y0 * x1 + z0 * w1], 1)
        e = .5 * mul(np.concatenate([np.zeros((len(t), 1)), t], 1), q)
        top = w.argmax(1); sg = np.sign((q[top] @ q.T)); sg[sg == 0] = 1
        Q, E = (w * sg) @ q, (w * sg) @ e; L = np.linalg.norm(Q, axis=1, keepdims=True); Q, E = Q / L, E / L
        c, u = Q[:, :1], Q[:, 1:]
        dq = part.v + 2 * np.cross(u, np.cross(u, part.v) + c * part.v) + 2 * (c * E[:, 1:] - E[:, :1] * u + np.cross(u, E[:, 1:]))
        return lin * .5 + dq * .5

    def pronto(self):
        """Todas as peças posadas, com a pele escondida sob a roupa retirada."""
        out = []
        for p in self.parts:
            q = Part(self.posa(p), p.t, p.uv, p.looks, None, p.ang, p.keep, p.name); q.m = p.m.copy(); q.detail, q.cor = p.detail, p.cor
            if p is self.body: q.only(~self.hide[q.t].all(1))
            q.w0 = p.w
            if p.nor is not None: d = self.posa(Part(p.v + p.nor * .01, p.t, p.uv, p.looks, p.w)) - q.v; q.nor = d / np.maximum(np.linalg.norm(d, axis=1, keepdims=True), 1e-9)
            out.append(q)
        return out + self.props

    def manto(self, z0, z1, look, de=0, ate=360, folga=.012, abre=.12, dobras=(.012, 9), rasgo=0, nz=22, na=72, afina=0, sem=('upperarm', 'lowerarm', 'wrist', 'finger', 'metacarpal'),
              semente=1, gola=None, name='manto', cobre=(), tubo=False, aperta=0, ondula=0):
        """Pano que cai em volta do corpo já posado (saia, capa, túnica): em cada altura fica por fora de tudo.
        de/ate em graus: 0 = frente, 90 = esquerda dele (+x), 180 = costas."""
        rng = np.random.default_rng(semente)
        pts = []
        for p in self.parts:
            v = self.posa(p); ids = np.unique(p.t)
            k = [i for i, b in enumerate(self.bones) if b.startswith(sem)]
            ids = ids[p.w[ids][:, k].sum(1) < .25]
            # Pontos também no meio dos triângulos, para o pano não encostar entre vértices.
            keep = np.zeros(len(v), bool); keep[ids] = True; t = p.t[keep[p.t].all(1)]
            pts += [v[ids], v[t].mean(1)]
        for p in self.props:
            if p.name in cobre: pts.append(p.v)
        pts = np.concatenate(pts)
        zs = np.linspace(z0, z1, nz); th = np.radians(np.linspace(de, ate, na))
        ring = np.radians(np.arange(0, 360, 4)); c_hi, c_lo = self.p('spine01')[:2], self.p('spine05')[:2]
        zh, zl = self.p('spine01')[2], self.p('spine05')[2]
        ph = rng.uniform(0, 6.28, 6); prev = None; rows = []; tiras = np.interp(np.arange(na), np.arange(0, na + 3, 3), rng.uniform(0, 1, len(np.arange(0, na + 3, 3))))
        for i, z in enumerate(zs):
            u = np.clip((z - zl) / (zh - zl), 0, 1.2); c = c_lo + (c_hi - c_lo) * u
            s = pts[abs(pts[:, 2] - z) < max(.028, abs(z1 - z0) / nz * .7)]
            r = np.zeros(len(ring)); justo = None
            if len(s):
                d = s[:, :2] - c; an = np.arctan2(d[:, 0], -d[:, 1]) % (2 * math.pi); R = np.linalg.norm(d, axis=1)
                j = (an / math.radians(4)).round().astype(int) % len(ring)
                np.maximum.at(r, j, R)
                if i < 3 and (r > 0).sum() > 8: on = r > 0; justo = np.interp(ring, ring[on], r[on], period=2 * math.pi)
                # Suporte convexo suave: o pano estica entre as pernas em vez de entrar no vão.
                k = np.cos(ring[:, None] - ring[None]); h = np.maximum((k * r[None]).max(1), .01)
                with np.errstate(divide='ignore'): r = np.where(k > .05, h[None] / np.maximum(k, .05), 9).min(1)
            r = r + folga
            # A cintura assenta no corpo, sem beirada solta.
            if justo is not None and name not in ('capa', 'cinto'): r = (justo + folga * (.3 + .25 * i)) * (1 - i / 3) + r * (i / 3)
            if prev is not None: r = np.maximum(r, prev - aperta * abs(z1 - z0) / nz)
            fall = abs(z - z0) / abs(z1 - z0)
            if prev is not None: r = np.maximum(r, prev + abre * abs(z1 - z0) / nz)
            r = np.maximum(r, (np.roll(r, 1) + r + np.roll(r, -1)) / 3); prev = r
            if afina: r = r * (1 - afina * (abs(z - z0) / abs(z1 - z0)) ** 1.6)
            rr = np.interp(th % (2 * math.pi), np.append(ring, 2 * math.pi), np.append(r, r[0]))
            amp, nf = dobras; nf = int(nf)
            rr = rr + amp * min(1, fall * 1.6) * (1.2 + np.sin(nf * th + ph[0] + .6 * math.sin(3 * fall)) + .5 * np.sin((2 * nf + 1) * th + ph[1]))
            x = c[0] + rr * np.sin(th); y = c[1] - rr * np.cos(th); zz = np.full(na, z)
            if ondula: y = y + ondula * fall ** 2; x = x + ondula * .25 * fall ** 2 * np.sin(4 * th + ph[2])
            if rasgo: zz = zz - (z1 - z0) * 0 + rasgo * fall ** 6 * abs(tiras if i == nz - 1 or rasgo > .15 else 0)
            rows.append(np.stack([x, y, zz], 1))
        if gola is not None: rows.insert(0, np.stack([c_hi[0] + (rows[0][:, 0] - c_hi[0]) * gola, c_hi[1] + (rows[0][:, 1] - c_hi[1]) * gola, rows[0][:, 2] + .012], 1))
        p = grade(np.array(rows), look, name=name); self.props.append(p)
        return p


def grade(P, look, fecha=False, name='', ang=70, flip=False):
    """Superfície a partir de uma grade de pontos (linhas, colunas, 3)."""
    r, c = P.shape[:2]; i, j = np.meshgrid(np.arange(r - 1), np.arange(c - 1 if not fecha else c), indexing='ij'); i, j = i.ravel(), j.ravel(); j2 = (j + 1) % c
    a, b, d, e = i * c + j, i * c + j2, (i + 1) * c + j, (i + 1) * c + j2
    n = c if fecha else c - 1
    uv = lambda i, j: np.stack([j / n, 1 - i / (r - 1)], -1)
    t = np.concatenate([np.stack([a, d, e], 1), np.stack([a, e, b], 1)])
    u = np.concatenate([np.stack([uv(i, j), uv(i + 1, j), uv(i + 1, j + 1)], 1), np.stack([uv(i, j), uv(i + 1, j + 1), uv(i, j + 1)], 1)])
    if flip: t, u = t[:, ::-1], u[:, ::-1]
    return Part(P.reshape(-1, 3), t, u, look, None, ang, 1.0, name)
