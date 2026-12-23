"""Armas e objetos modelados para as miniaturas. Medidas em metros.
Nas armas a mão fica na origem, o cabo corre em z e a ponta fica em +z; o fio, em +y."""
import math
import numpy as np
from corpo import Part, V, X, Y, Z, rot, unit, grade, frame

ACO = dict(color=(.62, .64, .68), det='Metal038', k=.8, rep=2)
FERRO = dict(color=(.34, .35, .38), det='Metal046B', k=.6, rep=2)
OURO = dict(color=(.80, .58, .20), det='Metal038', k=.7, rep=2)
COURO = dict(color=(.30, .17, .09), det='Leather033A', k=.6, rep=2)
MADEIRA = dict(color=(.36, .21, .11), det='Wood066', k=.9, rep=1)
PRETO = dict(color=(.07, .07, .08))
BRANCO = dict(color=(.86, .84, .78))
FERRUGEM = dict(color=(.42, .27, .18), det='Rust004', k=1.1, rep=2)


def tubo(path, r, look, n=8, tampa=True, name='', ang=60, achata=1.0):
    """Tubo por uma lista de pontos; r = raio ou lista de raios."""
    P = np.asarray(path, float); r = np.broadcast_to(r, len(P)).astype(float)
    d = np.gradient(P, axis=0); rows = []; u = None
    for p, t, q in zip(P, d, r):
        t = unit(t)
        if u is None: u = unit(np.cross(t, X if abs(t[0]) < .8 else Y))
        u = unit(u - t * (u @ t)); w = np.cross(t, u); a = np.linspace(0, 2 * math.pi, n, endpoint=False)
        rows.append(p + q * (np.outer(np.cos(a), u) + np.outer(np.sin(a), w) * achata))
    if tampa: rows = [np.repeat(P[:1], n, 0)] + rows + [np.repeat(P[-1:], n, 0)]
    return limpa(grade(np.array(rows), look, True, name, ang))


def limpa(p):
    a = np.linalg.norm(np.cross(p.v[p.t[:, 1]] - p.v[p.t[:, 0]], p.v[p.t[:, 2]] - p.v[p.t[:, 0]]), axis=1)
    return p.only(a > 1e-12)


def torno(prof, look, n=12, name='', ang=50, eixo=None):
    """Sólido de revolução em z: prof = [(z, raio)]."""
    a = np.linspace(0, 2 * math.pi, n, endpoint=False)
    return limpa(grade(np.array([np.stack([r * np.cos(a), r * np.sin(a), np.full(n, z)], 1) for z, r in prof]), look, True, name, ang, flip=prof[-1][0] < prof[0][0]))


def bola(c, r, look, n=12, m=8, name=''):
    r = np.broadcast_to(r, 3); t = np.linspace(0, math.pi, m)
    p = torno([(-math.cos(a), max(math.sin(a), 0)) for a in t], look, n, name, 80); p.v = p.v * r + np.asarray(c, float)
    return p


def caixa(c, s, look, chanfro=.12, R=None, name=''):
    """Caixa com quinas chanfradas."""
    c, s = np.asarray(c, float), np.asarray(s, float) / 2; b = min(s) * chanfro; rows = []
    def ring(x, y, z): return np.array([[x - b, -y, z], [x, -y + b, z], [x, y - b, z], [x - b, y, z], [-x + b, y, z], [-x, y - b, z], [-x, -y + b, z], [-x + b, -y, z]])
    z = s[2]; rows = [np.zeros((8, 3)) + [0, 0, -z], ring(s[0] - b, s[1] - b, -z), ring(s[0], s[1], -z + b), ring(s[0], s[1], z - b), ring(s[0] - b, s[1] - b, z), np.zeros((8, 3)) + [0, 0, z]]
    p = limpa(grade(np.array(rows), look, True, name, 30))
    p.v = (p.v if R is None else p.v @ R.T) + c
    # UV por projeção em caixa
    n = np.abs(np.cross(p.v[p.t[:, 1]] - p.v[p.t[:, 0]], p.v[p.t[:, 2]] - p.v[p.t[:, 0]])).argmax(1); q = p.v[p.t]; k = 2 * max(s)
    for ax, (i, j) in enumerate(((1, 2), (0, 2), (0, 1))): p.uv[n == ax] = ((q[n == ax][..., [i, j]] - c[[i, j]]) / k + .5).clip(0, 1)
    return p


def placa(poly, grossura, look, fio=0, name='', meio=None):
    """Chapa no plano yz a partir de um contorno (y, z); fio > 0 afina a borda até virar lâmina."""
    P = np.asarray(poly, float); n = len(P); c = P.mean(0) if meio is None else np.asarray(meio, float); g = grossura / 2
    lados = []
    for s in (1, -1):
        inner = c + (P - c) * (1 - fio) if np.isscalar(fio) else P * 0 + np.asarray(fio)
        lados.append((s * g, inner))
    rows = [np.column_stack([np.full(n, -g), np.repeat(c[None], n, 0)]), np.column_stack([np.full(n, -g), lados[1][1]])]
    if np.isscalar(fio) and fio == 0: rows += [np.column_stack([np.full(n, g), P])]
    else: rows += [np.column_stack([np.zeros(n), P]), np.column_stack([np.full(n, g), lados[0][1]])]
    rows += [np.column_stack([np.full(n, g), np.repeat(c[None], n, 0)])]
    area = ((P[:, 0] * np.roll(P[:, 1], -1)) - (np.roll(P[:, 0], -1) * P[:, 1])).sum()
    p = limpa(grade(np.array(rows), look, True, name, 25, flip=area < 0))
    lo, hi = P.min(0), P.max(0); k = max(hi - lo); q = p.v[p.t]; p.uv = ((q[..., 1:] - lo) / k).clip(0, 1)
    return p


def lamina(z0, z1, larg, gross, look, ponta=.12, curva=0, serra=0, name='lamina', um_fio=False):
    """Lâmina de espada com nervura no meio (losango)."""
    zs = np.append(np.linspace(z0, z1 - ponta, 7), [z1 - ponta * .45, z1]); rows = []; rng = np.random.default_rng(3)
    for i, z in enumerate(zs):
        u = (z - z0) / (z1 - z0); w = larg / 2 * (1 - .22 * u) * (1 if i < 7 else .68 if i == 7 else .02); g = gross / 2 * (1 - .3 * u) * (1 if i < 8 else .1); y = curva * u * u
        j = serra * rng.uniform(-1, .3) if 0 < i < 8 else 0
        rows.append([[0, y + w + j, z], [g, y + (w * .1 if not um_fio else -w * .5), z], [0, y - w, z], [-g, y + (w * .1 if not um_fio else -w * .5), z]])
    rows = [[[0, 0, z0]] * 4] + rows
    return limpa(grade(np.array(rows, float), look, True, name, 12))


def espada(comp=.92, larg=.05, metal=ACO, guarda=OURO, cabo=COURO, r=.0145, mao=.10, **k):
    return [lamina(mao * .5 + .012, mao * .5 + comp, larg, .011, metal, **k), tubo([(0, 0, -mao * .5), (0, 0, mao * .5)], [r * .9, r], cabo, 8),
            tubo([(0, -.10, mao * .5 + .020), (0, -.05, mao * .5 + .010), (0, .05, mao * .5 + .010), (0, .10, mao * .5 + .020)], [.007, .011, .011, .007], guarda, 6),
            bola((0, 0, -mao * .5 - .016), (.017, .021, .02), guarda, 10, 7)]


def adaga(comp=.30, metal=ACO, guarda=FERRO, cabo=COURO, r=.012, **k):
    return [lamina(.055, .055 + comp, .034, .008, metal, ponta=.10, **k), tubo([(0, 0, -.05), (0, 0, .05)], [r * .85, r], cabo, 8),
            tubo([(0, -.045, .056), (0, .045, .056)], .008, guarda, 6), bola((0, 0, -.056), .015, guarda, 8, 6)]


def cabo(z0, z1, r, look=MADEIRA, n=8, torto=0, name='cabo'):
    zs = np.linspace(z0, z1, 7 if torto else 3); return tubo([(torto * math.sin(5 * z), torto * math.cos(7 * z + 1) - torto * math.cos(1), z) for z in zs], r, look, n, name=name)


def machado(z0=-.45, z1=.62, r=.0165, larg=.21, metal=ACO, duplo=True):
    c = z1 - .10; up = [(.018, .03), (.07, .045), (.13, .10), (larg - .02, .175), (larg + .012, .09), (larg + .02, 0)]
    poly = up + [(y, -z) for y, z in up[-2::-1]]; poly = [(y, c + z) for y, z in poly]
    out = [cabo(z0, z1, r), placa(poly, .020, metal, fio=.16, meio=(.09, c), name='lamina')]
    if duplo: out.append(placa([(-y, z) for y, z in poly], .020, metal, fio=.16, meio=(-.09, c), name='lamina'))
    out += [torno([(c - .05, r + .002), (c - .05, r + .012), (c + .05, r + .012), (c + .05, r + .002)], metal, 8), torno([(z1 - .01, r + .001), (z1, r + .007), (z1 + .05, .001)], metal, 8),
            torno([(z0 - .02, .001), (z0 - .015, r + .006), (z0 + .03, r + .006), (z0 + .03, r)], metal, 8)]
    out += [torno([(z, r), (z, r + .003), (z + .16, r + .003), (z + .16, r)], COURO, 8) for z in (z0 + .10, z0 + .5)]
    return out


def martelo(z0=-.42, z1=.5, r=.0175):
    c = z1 - .05; pedra = dict(color=(.50, .50, .53), det='Metal046B', k=.7, rep=1)
    return [cabo(z0, z1, r), caixa((0, 0, c), (.13, .27, .15), pedra, .22), caixa((0, 0, c), (.145, .055, .165), OURO, .2),
            caixa((0, .125, c), (.142, .03, .162), FERRO, .2), caixa((0, -.125, c), (.142, .03, .162), FERRO, .2),
            torno([(z0 - .02, .001), (z0 - .015, r + .007), (z0 + .03, r + .007), (z0 + .03, r)], OURO, 8),
            torno([(-.30, r), (-.30, r + .003), (.18, r + .003), (.18, r)], COURO, 8)]


def maca(z1=.55, r=.014, metal=OURO):
    c = z1; out = [cabo(-.12, z1, r, metal), torno([(-.055, r), (-.055, r + .003), (.055, r + .003), (.055, r)], COURO, 8), bola((0, 0, c), .052, metal, 12, 9), bola((0, 0, -.13), .02, metal, 8, 6)]
    for d in [(1, 0, 0), (-1, 0, 0), (0, 1, 0), (0, -1, 0), (0, 0, 1), (.7, .7, .1), (-.7, .7, .1), (.7, -.7, .1), (-.7, -.7, .1), (.6, 0, .8), (-.6, 0, .8), (0, .6, .8), (0, -.6, .8)]:
        d = unit(d); out.append(tubo([np.array([0, 0, c]) + d * .04, np.array([0, 0, c]) + d * .095], [.016, .001], ACO, 5))
    return out


def curvo(poly, look, raio=.35, grossura=.018, borda=None, name='escudo', nx=9, nz=11, emblema=None):
    """Escudo: contorno definido por largura(z); curvado em torno de z. Frente em +x."""
    zs = np.linspace(0, 1, nz); rows = [[], []]
    for u in zs:
        z, w = poly(u)
        for k, off in enumerate((0, -grossura)):
            ys = np.linspace(-w, w, nx); a = ys / raio
            rows[k].append(np.stack([(raio + off) * np.cos(a) - raio, (raio + off) * np.sin(a), np.full(nx, z)], 1))
    A, B = np.array(rows[0]), np.array(rows[1])
    f = grade(A, look, name=name, ang=40); bk = grade(B, MADEIRA, name=name, ang=40, flip=True)
    n = normal_x(f); f, bk = (f, bk) if n > 0 else (vira(f), vira(bk))
    edge = np.concatenate([A[0], A[1:-1, -1], A[-1, ::-1], A[1:-1, 0][::-1]])
    out = [f, bk]; m = (A.mean((0, 1)))
    e = np.concatenate([edge, edge[:1]]) - V(grossura / 2, 0, 0)
    e = e[np.append(True, np.linalg.norm(np.diff(e, axis=0), axis=1) > 1e-3)]
    out.append(tubo(e, grossura * .72, borda or ACO, 6, name=name))
    return out


def normal_x(p):
    q = p.v[p.t]; return np.cross(q[:, 1] - q[:, 0], q[:, 2] - q[:, 0])[:, 0].sum()


def vira(p):
    p.t, p.uv = p.t[:, ::-1], p.uv[:, ::-1]; return p


def emblema_leao(campo, ouro):
    """Cabeça de leão de frente: juba em pontas, orelhas, focinho."""
    def f(a):
        s = a.shape[0]; y, x = np.mgrid[0:s, 0:s] / s - .5; y = y - .04; ax = abs(x); r, t = np.hypot(x, y * .92), np.arctan2(x, y); a[:] = campo; esc = np.array(ouro) * .42; T = lambda m, c: a.__setitem__(m, c)
        T(r < .235 + .055 * abs(np.cos(t * 6.5)) ** .6 + .045 * np.clip(-np.cos(t), 0, 1), ouro); T((r < .235) & (abs(np.sin(t * 6.5)) < .16) & (r > .165), esc)
        T(np.hypot(ax - .125, y - .135) < .045, ouro); T(np.hypot(ax - .125, y - .135) < .024, esc); rosto = np.hypot(x / .135, (y + .015) / .165); T((rosto < 1.08) & (rosto > .97), esc); T(rosto <= .97, np.array(ouro) * 1.12)
        T((abs(y - .045 - .35 * (ax - .06)) < .014) & (abs(ax - .062) < .034), esc); T((y < -.045) & (y > -.085) & (ax < .036 + (y + .045) * .7), esc); T((ax < .007) & (y < -.08) & (y > -.12), esc); T((abs(y + .118 - 1.6 * (ax - .03) ** 2 * 8) < .008) & (ax < .062), esc)
        return a
    return f


def emblema_sol(campo, ouro):
    def f(a):
        s = a.shape[0]; y, x = np.mgrid[0:s, 0:s] / s - .5; r, t = np.hypot(x, y * 1.0), np.arctan2(y, x); a[:] = campo
        ray = .13 + .2 * np.clip(np.cos(t * 8) * 1.4 - .3, 0, 1); a[(r < ray)] = ouro; a[(r < .105)] = np.array(campo) * .9; a[r < .08] = ouro
        return a
    return f


def escudo_reto(look, alt=.72, larg=.27, borda=ACO):
    """Escudo de cavaleiro, com ponta embaixo."""
    def f(u):
        z = alt / 2 - u * alt; w = larg * (1 if u < .45 else math.sqrt(max(1 - ((u - .45) / .56) ** 2, .0005)))
        return z, w
    return curvo(f, look, .5, .016, borda)


def escudo_redondo(look, r=.25, borda=FERRO):
    d = [torno([(.0, .001), (.004, r * .55), (-.012, r)][::-1], look, 20, 'escudo', 60), torno([(-.030, r), (-.014, .001)], MADEIRA, 20, 'escudo', 60), torno([(-.004, .06), (.02, .05), (.042, .02), (.046, .001)][::-1], borda, 12, 'escudo')]
    a = np.linspace(0, 2 * math.pi, 21); d.append(tubo(np.stack([r * np.cos(a), r * np.sin(a), a * 0 - .015], 1), .013, borda, 6, name='escudo'))
    R = np.eye(4); R[:3, :3] = np.column_stack([-Z, Y, X]); return [p.at(R) for p in d]


def arco(alt=1.35):
    look = dict(color=(.40, .22, .10), det='Wood066', k=.8, rep=1); s = np.linspace(-1, 1, 23)
    y = .02 - .30 * abs(s) ** 1.8 + .16 * np.clip(abs(s) - .72, 0, 1) ** 1.2 * 1.6
    P = np.stack([s * 0, y, s * alt / 2], 1); r = .0165 - .0085 * abs(s) ** 1.5
    P[:, 1] -= P[11, 1]
    return [tubo(P, r, look, 8, name='arco'), tubo([(0, 0, -.06), (0, 0, .06)], .0185, COURO, 8, name='arco')], P[0], P[-1]


def flecha(a, b):
    """Flecha de a (corda) até b (ponta)."""
    a, b = np.asarray(a, float), np.asarray(b, float); d = unit(b - a); u = unit(np.cross(d, Z)); w = np.cross(d, u)
    out = [tubo([a, b], .0055, dict(color=(.55, .42, .25)), 6, name='flecha'), tubo([b - d * .01, b + d * .05], [.013, .0005], ACO, 4, name='flecha')]
    for k in range(3):
        n = math.cos(2.094 * k) * u + math.sin(2.094 * k) * w; P = np.array([[a + d * .02, a + d * .02 + n * .022], [a + d * .10, a + d * .10 + n * .016], [a + d * .13, a + d * .13 + n * .001]])
        out.append(grade(P, dict(color=(.75, .72, .62)), name='flecha'))
    return out


def cajado(z0, z1, r=.016, gema=(.15, .55, 1.0)):
    w = dict(color=(.30, .18, .09), det='Bark012', k=.9, rep=2); out = [cabo(z0, z1, r, w, 8, torto=.012)]
    for k in range(4):
        a = k * math.pi / 2 + .4; d = V(math.cos(a), math.sin(a), 0)
        out.append(tubo([V(0, 0, z1 - .05) + d * .008, V(0, 0, z1 + .02) + d * .045, V(0, 0, z1 + .09) + d * .056, V(0, 0, z1 + .16) + d * .028], [.013, .012, .009, .004], w, 6))
    out.append(torno([(z1 + .0, .001), (z1 + .055, .036), (z1 + .10, .034), (z1 + .165, .001)], dict(color=gema, luz=1), 6, 'gema', 20))
    return out


def lanca(z0, z1, r=.013):
    w = dict(color=(.36, .25, .13), det='Bark012', k=.8, rep=2)
    return [cabo(z0, z1, r, w, 8, torto=.006), placa([(0, z1 + .2), (.034, z1 + .06), (.012, z1 - .02), (-.012, z1 - .02), (-.034, z1 + .06)], .014, FERRUGEM, fio=.35), torno([(z1 - .07, r + .001), (z1 - .07, r + .006), (z1 + .005, r + .006), (z1 + .005, r)], COURO, 8)]


def clava(z0=-.12, z1=.85, r=.022, R=.085):
    w = dict(color=(.36, .22, .12), det='Bark012', k=1, rep=2); zs = np.linspace(z0, z1, 9); u = (zs - z0) / (z1 - z0)
    prof = r + (R - r) * u ** 1.5; prof[-1] *= .7
    out = [tubo(np.stack([.012 * np.sin(5 * u), .012 * np.cos(6 * u) - .012, zs], 1), prof, w, 11, name='clava')]
    rng = np.random.default_rng(2)
    for k in range(11):
        z = z0 + (z1 - z0) * rng.uniform(.58, .95); a = k * 2.4; d = V(math.cos(a), math.sin(a), .1); rr = np.interp(z, zs, prof)
        out.append(tubo([V(0, 0, z) + d * rr * .8, V(0, 0, z) + d * (rr + .05)], [.013, .001], FERRO, 5))
    return out


def cutelo(comp=.50, larg=.17):
    m = dict(color=(.42, .39, .36), det='Rust004', k=.7, rep=1); z0 = .075
    return [placa([(-.035, z0), (.05, z0), (larg - .03, z0 + .07), (larg - .02, z0 + .26), (larg - .045, z0 + .30), (larg - .01, z0 + comp - .05), (.02, z0 + comp), (-.04, z0 + comp - .03)], .014, m, fio=.1, meio=(.04, z0 + comp * .5), name='lamina'),
            tubo([(0, 0, -.075), (0, 0, z0 + .02)], .018, COURO, 8), torno([(-.10, .001), (-.095, .026), (-.07, .024), (-.07, .015)], FERRO, 8), caixa((0, 0, z0), (.03, .09, .03), FERRO, .2)]


def alaude():
    """Bojo na origem, tampo para +x, braço em +z."""
    w = dict(color=(.72, .42, .16), det='Wood049', k=.5, rep=1); dark = dict(color=(.24, .13, .06), det='Wood066', k=.6, rep=1)
    t = np.linspace(0, math.pi, 12); zs = -np.cos(t) * .20; ry = .150 * np.sin(t) ** .75 * (1 - .28 * (zs / .2 + 1) / 2 * 1.2); rows = []
    for z, r in zip(zs, ry):
        a = np.linspace(math.pi / 2, 3 * math.pi / 2, 10); rows.append(np.stack([np.cos(a) * r * .8, np.sin(a) * r, np.full(10, z)], 1))
    back = grade(np.array(rows), dark, name='alaude', ang=80); back = back if normal_x(back) < 0 else vira(back)
    top = grade(np.array([[(0, y, z) for y in np.linspace(-r, r, 6)] for z, r in zip(zs, ry)]), w, name='alaude'); top = limpa(top); top = top if normal_x(top) > 0 else vira(top)
    R = np.eye(4); R[:3, :3] = np.column_stack([-Z, Y, X]); R[:3, 3] = (0, 0, .04)
    out = [limpa(back), top, torno([(.002, .001), (.003, .046), (.0, .047)][::-1], dict(color=(.12, .07, .04)), 14).at(R), caixa((.006, 0, -.12), (.012, .11, .018), dark), caixa((-.006, 0, .37), (.022, .042, .40), dark, .3),
           caixa((-.035, 0, .60), (.02, .055, .11), dark, .2, rot(Y, -40))]
    for y in (-.012, -.004, .004, .012): out.append(tubo([(.013, y, -.12), (.007, y * .8, .56)], .0012, dict(color=(.9, .86, .7)), 3))
    for z in (.575, .60, .625): out.append(tubo([(-.035 - (z - .6) * .6, -.05, z), (-.035 - (z - .6) * .6, .05, z)], .006, OURO, 5))
    return out


def livro(aberto=True, capa=(.32, .10, .07)):
    """Livro aberto: páginas para +z, lombada em y."""
    c = dict(color=capa, det='Leather033A', k=.6, rep=1); out = []
    def glow(a):
        s = a.shape[0]; y, x = np.mgrid[0:s, 0:s] / s - .5; r = np.hypot(x, y); t = np.arctan2(y, x); a[:] = (.60, .48, .28)
        k = (abs(r - .36) < .022) | (abs(r - .29) < .012) | ((r < .3) & (abs(np.cos(t * 2.5)) * r < .035)); a[k] = (1, .55, .08); return a
    for s in (-1, 1):
        R = rot(Y, -s * 14)
        out += [caixa(R @ V(s * .078, 0, -.004), (.160, .225, .008), c, .2, R), caixa(R @ V(s * .074, 0, .011), (.144, .205, .022), dict(color=(.83, .74, .55)), .1, R)]
    y, z = .10, .0235; P = []
    for x in np.linspace(-.146, .146, 9):
        R = rot(Y, -14 * np.sign(x) if x else 0); q = V(x, 0, .0235); P.append([(R @ V(x, -.10, .0235)), (R @ V(x, .10, .0235))])
    g = grade(np.array(P), dict(color=(1, 1, 1), pinta=glow, luz=1, px=128), name='pagina', ang=80); nz = np.cross(g.v[g.t[:, 1]] - g.v[g.t[:, 0]], g.v[g.t[:, 2]] - g.v[g.t[:, 0]])[:, 2].sum()
    out.append(g if nz > 0 else vira(g)); return out


def lanterna():
    k = dict(color=(.10, .10, .11)); return [tubo([(0, 0, -.07), (0, 0, .08), (0, 0, .10), (0, 0, .135)], [.0155, .0155, .025, .027], k, 10, tampa=False), torno([(-.071, .001), (-.07, .0155)], k, 10), torno([(.133, .025), (.134, .001)], dict(color=(1, .93, .65), luz=1), 10)]


def pistola():
    """Cabo em z (a mão segura em z = 0), cano para +y, no alto."""
    k = dict(color=(.10, .10, .115)); R = rot(X, -8)
    return [caixa((0, -.004, -.005), (.026, .036, .10), k, .3, R), caixa((0, .062, .066), (.027, .185, .034), dict(color=(.16, .16, .18)), .25), caixa((0, .055, .044), (.022, .13, .016), k, .2),
            tubo([(0, .15, .068), (0, .162, .068)], .008, PRETO, 8), tubo([(0, .022, .036), (0, .045, .012), (0, .062, .034)], .004, k, 5)]


def espingarda():
    """Punho em z = 0, cano para +y."""
    k = dict(color=(.10, .10, .115)); w = dict(color=(.13, .12, .12), det='Leather026', k=.5)
    return [caixa((0, .0, -.002), (.028, .036, .10), k, .3, rot(X, -18)), caixa((0, .09, .062), (.036, .24, .055), k, .2), caixa((0, -.15, .038), (.032, .26, .055), w, .2, rot(X, 8)), caixa((0, -.285, .02), (.036, .02, .11), k, .2),
            tubo([(0, .2, .078), (0, .66, .078)], .0125, dict(color=(.17, .17, .19)), 8), tubo([(0, .2, .050), (0, .60, .050)], .0115, k, 8), caixa((0, .40, .050), (.040, .15, .040), w, .3), caixa((0, .655, .094), (.005, .012, .012), k)]


def camera():
    """Corpo centrado na origem, lente para -y."""
    k = dict(color=(.09, .09, .10), det='Leather026', k=.5)
    R = np.eye(4); R[:3, :3] = np.column_stack([X, Z, -Y])
    return [caixa((0, 0, 0), (.140, .052, .09), k, .25), caixa((0, -.004, .055), (.05, .05, .035), k, .3), torno([(.02, .036), (.06, .038), (.075, .034), (.075, .028), (.068, .001)][::-1], dict(color=(.14, .14, .15)), 14).at(R),
            torno([(.0705, .026), (.071, .001)][::-1], dict(color=(.25, .35, .55)), 12).at(R), torno([(.045, .0008), (.053, .014), (.045, .014)][::-1], ACO, 8).at(frame((.048, 0, 0), X, Y, Z))]


def mochila(cor, alt=.44):
    """Mochila atrás das costas: encosta em y = 0 e cresce para +y."""
    k = dict(color=cor, det='Fabric066', k=1.1, rep=3); d = dict(color=tuple(c * .7 for c in cor), det='Fabric066', k=1, rep=2); t = np.linspace(0, math.pi, 9); rows = []
    for a in t:
        z = -math.cos(a) * alt / 2; r = math.sin(a) ** .45 if 0 < a < math.pi else .02; b = np.linspace(0, 2 * math.pi, 14, endpoint=False)
        sx, sy = np.sign(np.cos(b)) * abs(np.cos(b)) ** .6, np.sign(np.sin(b)) * abs(np.sin(b)) ** .6; rows.append(np.stack([sx * .155 * r, .085 + sy * .085 * r, np.full(14, z)], 1))
    p = grade(np.array(rows), k, True, 'mochila', 60); n = np.cross(p.v[p.t[:, 1]] - p.v[p.t[:, 0]], p.v[p.t[:, 2]] - p.v[p.t[:, 0]])
    if ((p.v[p.t].mean(1) - p.v.mean(0)) * n).sum() < 0: vira(p)
    return [p, caixa((0, .175, -.07), (.22, .06, .20), d, .5, name='mochila'), caixa((0, .165, .11), (.20, .05, .10), d, .5, name='mochila'), tubo([(-.04, .06, alt / 2 - .01), (-.03, .06, alt / 2 + .03), (.03, .06, alt / 2 + .03), (.04, .06, alt / 2 - .01)], .008, d, 6, name='mochila')]


def bolsa_medica():
    """Topo da bolsa (a alça) na origem; o corpo pende em -z; frente em -y."""
    k = dict(color=(.38, .24, .14), det='Leather033A', k=.5, rep=2)
    def cruz(a):
        s = a.shape[0]; y, x = np.mgrid[0:s, 0:s] / s - .5; a[:] = (.92, .90, .85); a[((abs(x) < .11) & (abs(y) < .33)) | ((abs(y) < .11) & (abs(x) < .33))] = (.75, .05, .05); return a
    out = [caixa((0, 0, -.17), (.36, .14, .24), k, .35), caixa((0, -.003, -.08), (.37, .15, .07), dict(k, color=(.32, .20, .11)), .35)]
    P = np.array([[(x, -.0745, z) for x in (-.065, .065)] for z in (-.255, -.125)]); g = grade(P, dict(color=(1, 1, 1), pinta=cruz, px=64), name='cruz'); n = np.cross(g.v[g.t[0, 1]] - g.v[g.t[0, 0]], g.v[g.t[0, 2]] - g.v[g.t[0, 0]])
    return out + [g if n[1] < 0 else vira(g)]
