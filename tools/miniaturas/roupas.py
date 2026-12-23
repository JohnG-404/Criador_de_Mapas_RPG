"""Roupas e armaduras sob medida: cada peça é tirada da pele do próprio personagem (Corpo.casca)."""
import numpy as np
from corpo import *
from objetos import *


def pano(cor, det='Fabric066', k=1.0, rep=5, **o): return dict(color=cor, det=det, k=k, rep=rep, **o)
def couro(cor, k=.9, rep=4, **o): return dict(color=cor, det='Leather033A', k=k, rep=rep, **o)
def metal(cor=(.60, .62, .66), k=1.0, rep=3, **o): return dict(color=cor, det='Metal046B', k=k * .55, rep=rep, **o)
MALHA = dict(color=(.40, .41, .44), det='Chainmail004', k=.9, rep=22, px=512)


# As regiões são campos: positivo dentro, zero na borda (o corte sai reto, sem dentes).

def ao_longo(c, b, A, B):
    """Posição de cada vértice entre as bases de dois ossos (0 em A, 1 em B)."""
    a, d = c.H[A], c.H[B] - c.H[A]; return (b.v - a) @ d / (d @ d)

def e(*f): return np.min(f, axis=0)
def altura(c, b):
    """0 = quadril, 1 = base do pescoço."""
    z0, z1 = c.H['upperleg01.L'][2], c.H['neck01'][2]; return (b.v[:, 2] - z0) / (z1 - z0)

def membro(c, b, s, nomes, A, M, P):
    """0 na raiz do membro, 1 no meio (cotovelo, joelho), 2 na ponta; e o quanto o vértice é dele."""
    up, low = c.weight(b, nomes[0], side=s), c.weight(b, nomes[1], side=s)
    t1, t2 = ao_longo(c, b, A + s, M + s), ao_longo(c, b, M + s, P + s); f = low / np.maximum(up + low, 1e-9)
    return np.where(f < .5, np.minimum(t1, 1 + np.maximum(t2, 0)), 1 + np.maximum(t2, 0)), up + low - .5


def tronco(c, baixo=0., alto=1., braco=0., gola=.09):
    """Região do tronco; braco = quanto desce pelo braço (1 = cotovelo, 2 = pulso)."""
    def f(b):
        h = altura(c, b); arm = c.weight(b, *c.ARM[2:]); neck = c.weight(b, 'x', under='neck01')
        far = np.linalg.norm((b.v - c.H['neck01']) * [1, .85, .8], axis=1) - gola * c.tall / 1.7
        body = np.minimum(.5 - neck, far * 8); out = e(h - baixo, alto - h, .5 - arm, body)
        if braco > 0: out = np.maximum(out, e(c_braco(c, -.5, braco)(b), body))
        return out
    return f


def c_braco(c, lo, hi, s=None):
    def f(b):
        o = []
        for x in 'LR' if s is None else s:
            t, w = membro(c, b, x, ('upperarm', 'lowerarm'), 'upperarm01.', 'lowerarm01.', 'wrist.'); hand = c.weight(b, 'wrist', side=x)
            o.append(e(w + hand, t - lo, hi - t, .55 - hand) if hi < 2 else e(w + hand, t - lo, .5 - hand + (hi - 2) * 9))
        return np.max(o, 0)
    return f


def c_perna(c, lo, hi, s=None, quadril=None):
    """0 = virilha, 1 = joelho, 2 = tornozelo. quadril: altura até onde sobe no tronco."""
    def f(b):
        o = []
        for x in 'LR' if s is None else s:
            t, w = membro(c, b, x, ('upperleg', 'lowerleg'), 'upperleg01.', 'lowerleg01.', 'foot.'); foot = c.weight(b, 'foot', 'toe', side=x)
            o.append(e(w + foot, t - lo if quadril is None else t * 0 + 1, hi - t))
        if quadril is not None: o = [np.maximum(np.max(o, 0), e(quadril - altura(c, b), c.weight(b, 'spine', 'pelvis', 'root') - .5))]
        return np.max(o, 0)
    return f


def c_pe(c, s=None): return lambda b: c.weight(b, 'foot', 'toe', side=s) - .5
def c_mao(c, s=None): return lambda b: c.weight(b, 'wrist', side=s) - .5
def ou(*f): return lambda b: np.max([g(b) for g in f], 0)
def e_nao(f, g): return lambda b: np.minimum(f(b), -g(b))


def camisa(c, look, manga=1.95, folga=.008, baixo=-.12, gola=.085, **k):
    return c.casca(tronco(c, baixo, 1.2, manga, gola), folga, look, name='camisa', **{'keep': .6, 'liso': 6, **k})

def calca(c, look, folga=.008, ate=1.95, cintura=.22, **k):
    return c.casca(c_perna(c, 0, ate, quadril=cintura), folga, look, name='calca', **{'keep': .5, 'liso': 6, **k})

def _bota(c, look, alt=1.45, folga=.010, virada=None):
    p = c.casca(ou(c_pe(c), c_perna(c, alt, 2.6)), lambda v: folga + .004 * (v[:, 2] < .03), look, name='bota', liso=12, keep=.55)
    # Sola reta, sem dedos aparentes.
    if virada: c.casca(c_perna(c, alt - .02, alt + .16), folga + .010, virada, name='virada', keep=.5)
    return p

def bota(c, look=None, tipo='culturalibre_male_boots', virada=None, **k):
    """Bota do MakeHuman (com sola); look troca a cor."""
    look = dict(look or {}); 
    if 'det' in look: look = dict(gray=.7, contraste=1.1, color=tuple(min(3.2, x * 3.4) for x in look['color']))
    return c.veste(tipo, keep=.8, **{**look, **k})

def pelame(cor, k=.8): return dict(color=cor, det='pelo', k=k, rep=1)

def cone(c, look, fita, alt=.36, aba=.20, tomba=25, tam=1.06):
    """Chapéu de mago: copa pontuda, dobrada na ponta, e aba larga."""
    m, topo, w, d = c.cranio(); z = m[2] + (topo - m[2]) * .42; rows = []; a = np.linspace(0, 2 * math.pi, 24, endpoint=False); k = c.tall / 1.7
    for r, dz in ((1, .0), (1 + aba * k / w, .012), (1 + aba * k / w, .018), (1.0, .010)):
        wob = .012 * np.sin(3 * a + 1) * (r > 1); rows.append(np.stack([m[0] + np.sin(a) * w * tam * (r if r == 1 else 1 + (r - 1)), m[1] - np.cos(a) * (d * tam + (r - 1) * w), z + dz * k + wob], 1))
    for u in np.linspace(.08, 1, 8):
        r = max((1 - u) ** .9, .02); b = max(0, u - .45); o = V(0, alt * k * b * b * math.sin(math.radians(tomba)) * 2.2, alt * k * u * (1 - .15 * b)); q = 1 + .05 * np.sin(5 * u * 6)
        rows.append(np.stack([m[0] + np.sin(a) * w * tam * r * q, m[1] - np.cos(a) * d * tam * r * q + o[1], np.full(24, z + .01) + o[2]], 1))
    g = grade(np.array(rows), look, True, 'chapeu', 70); n = normals(g.v, g.t)
    if (n[4 * 24:6 * 24, 0] * (g.v[4 * 24:6 * 24, 0] - m[0])).sum() < 0: vira(g)
    f = grade(np.array([[p * [1, 1, 0] + [0, 0, z + h * k] + (p - m) * [.045, .045, 0] for p in rows[3]] for h in (.055, .035, .012)]), fita, True, 'fita'); n = normals(f.v, f.t)
    if (n[:, 0] * (f.v[:, 0] - m[0])).sum() < 0: vira(f)
    c.osso('head', g, f); return z

def chapeu_aba(c, look, fita, copa=.12, aba=.15, tam=1.06, levanta=.05):
    """Chapéu de copa redonda e aba larga, com um lado erguido."""
    m, topo, w, d = c.cranio(); k = c.tall / 1.7; z = m[2] + (topo - m[2]) * .45; a = np.linspace(0, 2 * math.pi, 24, endpoint=False); rows = []
    def ring(r, dz, up=0): return np.stack([m[0] + np.sin(a) * (w * tam * min(r, 1) + max(r - 1, 0)), m[1] - np.cos(a) * (d * tam * min(r, 1) + max(r - 1, 0)), z + dz * k + up * (np.clip(np.sin(a), 0, 1) ** 2 * levanta - .012 * np.cos(2 * a))], 1)
    rows = [ring(1, 0), ring(1 + aba * k * .5, -.004, .35), ring(1 + aba * k, 0, 1), ring(1 + aba * k, .008, 1), ring(1 + aba * k * .5, .006, .35), ring(1, .010), ring(1.0, copa * .6), ring(.93, copa * .92), ring(.7, copa * 1.12), ring(.02, copa * 1.06)]
    g = grade(np.array(rows), look, True, 'chapeu', 70); n = normals(g.v, g.t)
    if (n[6 * 24:8 * 24, 0] * (g.v[6 * 24:8 * 24, 0] - m[0])).sum() < 0: vira(g)
    f = grade(np.array([ring(1 + .006, .05), ring(1 + .006, .030), ring(1 + .006, .010)]), fita, True, 'fita'); n = normals(f.v, f.t)
    if (n[:, 0] * (f.v[:, 0] - m[0])).sum() < 0: vira(f)
    c.osso('head', g, f); return m, z, w, d

def barba(c, cor, comp=.24, larg=1., trancas=0, ponta=.25):
    """Barba cheia: nasce no queixo e cai sobre o peito."""
    b = c.full; k = c.tall / 1.7; face = b.v[c.weight(b, 'head', under='head') > .6]; ex = c.H['eye.L']; f = face[(abs(face[:, 0]) < .02) & (face[:, 2] < ex[2] - .07 * k)]
    q = f[f[:, 1].argmin()]; m, topo, w, d = c.cranio(); L = dict(color=cor, det='pelo', k=.9, rep=1); rows = []; a = np.linspace(-1.9, 1.9, 15); z0 = ex[2] - .062 * k
    for u in np.linspace(0, 1, 10):
        W = w * larg * (.98 + .10 * math.sin(min(u * 3, 1) * math.pi)) * (1 - (1 - ponta) * max(0, u - .30) / .70); D = (.050 + .028 * math.sin(min(1, u * 1.8) * math.pi / 1.3)) * k * (1 - .55 * u ** 2)
        y = q[1] + .035 * k - .018 * k * u; j = .006 * k * np.sin(a * 9 + u * 7); rows.append(np.stack([np.sin(a) * (W + j), y - np.cos(a) * (D + j) + .035 * k * (abs(a) / 1.9) ** 2, np.full(15, z0) - (comp * u) * k + .055 * k * (abs(a) / 1.9) ** 2 * (1 - u)], 1))
    rows.append(rows[-1] * [.1, 1, 1] + [0, 0, -.02 * k]); g = grade(np.array(rows), L, name='barba', ang=80); n = normals(g.v, g.t)
    if n[:, 1].sum() > 0: vira(g)
    out = [g]
    for s in (-1, 1):  # bigode
        P = [V(s * x, q[1] - .004 * k + y * k, ex[2] + z * k) for x, y, z in ((.002, -.012, -.060), (.022, -.012, -.066), (.042, .000, -.085), (.054, .008, -.125))]; out.append(tubo(P, [.010 * k, .012 * k, .010 * k, .002], L, 6, name='barba'))
    for s in ([-1, 1] if trancas else []):
        P = [V(s * w * .52, q[1] - .012 * k, z0 - z * k) for z in np.linspace(.09, .09 + trancas, 9)]; out += [tubo(P, [.017 * k * (1 + .25 * (-1) ** i) for i in range(9)], L, 7, name='barba'), torno([(-.012, .012 * k), (-.012, .021 * k), (.012, .021 * k), (.012, .012 * k)], OURO, 8).at(frame(P[-1], X, Y, Z))]
    c.osso('head', *out)

def luva(c, look, ate=1.75, folga=.0025, s=None):
    return c.casca(ou(c_mao(c, s), c_braco(c, ate, 2.6, s)), folga, look, name='luva', liso=1, keep=1.1, aba=.003)

def cinto(c, look=None, z=.17, larg=.055, folga=.008, fivela=OURO, cobre=('saiote', 'tunica')):
    """Cinto, posto depois da pose e da saia: abraça o que estiver por baixo."""
    k = c.tall / 1.7; h = c.p('spine05')[2] + (z - .17) * .5 * k; look = look or couro((.26, .15, .08))
    p = c.manto(h + larg * k / 2, h - larg * k / 2, look, folga=folga, abre=0, dobras=(0, 1), nz=3, na=40, name='cinto', cobre=cobre)
    if fivela:
        f = p.v[p.v[:, 1].argmin()]; c.poe(np.eye(4), caixa((c.p('spine05')[0], f[1] - .003, h), (.062 * k, .014, larg * k * 1.12), fivela, .3))
    return p

def peitoral(c, look, baixo=.20, alto=1.02, folga=.020, gola=.10, incha=.018):
    """Couraça: lisa, com o peito levemente estufado e uma quina no meio."""
    z0, z1 = c.H['upperleg01.L'][2], c.H['neck01'][2]
    def onde(b):
        return e(tronco(c, baixo, alto, 0, gola)(b), (abs(c.H['upperarm01.L'][0]) * .93 - abs(b.v[:, 0])) * 4)
    def puxa(v):
        h = np.clip((v[:, 2] - z0) / (z1 - z0), 0, 1); f = np.clip(-(v[:, 1] - v[:, 1].mean()) * 9, 0, 1); v = v.copy()
        v[:, 1] -= f * incha * np.exp(-((h - .68) / .25) ** 2) * np.clip(1.3 - abs(v[:, 0]) * 8, .2, 1.3); return v
    return c.casca(onde, folga, look, name='peitoral', liso=16, aba=.01, keep=.6, puxa=puxa)

def ombreira(c, look, borda=None, tam=1., lames=3, s=None):
    """Ombreira de lâminas sobrepostas, em volta do deltoide."""
    for e in ('L', 'R') if s is None else (s,):
        sg = 1 if e == 'L' else -1; o = c.H['upperarm01.' + e]; d = unit(c.H['lowerarm01.' + e] - o); k = c.tall / 1.72 * tam
        up = unit(V(sg * .55, 0, .85)); fwd = -Y
        # Raio do braço vestido aqui, para a peça assentar por fora.
        v = np.concatenate([p.v[np.unique(p.t)][p.w[np.unique(p.t)][:, [c.ix['upperarm01.' + e], c.ix['shoulder01.' + e]]].sum(1) > .5] for p in c.parts if p.w is not None])
        q = v - o; t = q @ d; k2 = (t > -.02) & (t < .10); r = np.percentile(np.linalg.norm(q[k2] - np.outer(t[k2], d), axis=1), 93)
        for j in range(lames)[::-1]:
            cen = o + d * (.012 + .046 * j) * k; R = (r + .020 + .004 * (lames - j)) * tam; rows = []; a0 = 104 - 6 * j
            for u in np.linspace(0, 1, 6):
                row = []
                for a in np.linspace(-a0, a0, 13):
                    n = rot(d, a) @ unit(up - d * (up @ d))
                    if j == 0: row.append(cen + (n * math.sin(u * 1.62) + -d * math.cos(u * 1.62) * .92) * R + d * max(0, u - .8) * .03)
                    else: row.append(cen + n * (R + .006 * u) + d * (u * .058 - .012) * k)
                rows.append(row)
            g = grade(np.array(rows), look, name='ombreira', ang=50); n = normals(g.v, g.t)
            if ((g.v - o) * n).sum() < 0: vira(g)
            c.osso('upperarm01.' + e, g, tubo(np.array(rows)[-1], .0055 * k, borda or look, 5, name='ombreira'))

def bracadeira(c, look, borda=None, lo=1.18, hi=1.93, folga=.013, s=None):
    c.casca(c_braco(c, lo, hi, s), folga, look, name='bracadeira', liso=12, keep=.5)
    if borda:
        for a in (lo, hi - .09): c.casca(c_braco(c, a, a + .10, s), folga + .006, borda, name='bracadeira', liso=8, esconde=False, keep=.4)

def greva(c, look, borda=None, lo=1.16, hi=1.93, folga=.014):
    c.casca(c_perna(c, lo, hi), folga, look, name='greva', liso=12, keep=.5)
    if borda: c.casca(c_perna(c, lo, lo + .09), folga + .006, borda, name='greva', liso=8, esconde=False, keep=.4)

def coxote(c, look, lo=.32, hi=.86, folga=.016): c.casca(c_perna(c, lo, hi), folga, look, name='coxote', liso=14, keep=.45)

def joelheira(c, look, tam=1.):
    for e in 'LR':
        h = c.H['lowerleg01.' + e]; v = c.full.v; near = v[(abs(v[:, 2] - h[2]) < .03) & (v[:, 0] * h[0] > 0) & (c.weight(c.full, 'upperleg', 'lowerleg') > .5)]
        f = near[:, 1].min(); w = np.ptp(near[:, 0]) / 2; k = c.tall / 1.72
        c.osso('lowerleg01.' + e, bola((near[:, 0].mean(), f + .026 * k, h[2] + .012), ((w * .62 + .014) * tam, .046 * k * tam, .062 * k * tam), look, 12, 8, 'joelheira'))

def cotoveleira(c, look):
    for e in 'LR':
        h = c.H['lowerarm01.' + e]; k = c.tall / 1.72; c.osso('lowerarm01.' + e, bola(h + V(0, .012, 0), .056 * k, look, 10, 7, 'cotoveleira'))

def saiote(c, look, comp=.36, z=.10, **k):
    """Saia ou aba de túnica que cai da cintura, por fora das pernas já posadas."""
    top = c.p('upperleg01.L')[2] * .5 + c.p('upperleg01.R')[2] * .5 + z * c.tall / 1.7; o = dict(folga=.016, abre=.18, dobras=(.007, 8), nz=9, na=52, name='saiote'); o.update(k)
    return c.manto(top, top - comp * c.tall / 1.7, look, **o)

def capa(c, look, ate=.10, de=78, a=282, **k):
    top = c.p('neck01')[2] - .005; o = dict(folga=.022, abre=.16, dobras=(.013, 8), nz=20, na=50, name='capa', gola=.8, sem=('wrist', 'finger', 'metacarpal')); o.update(k)
    return c.manto(top, ate * c.tall / 1.7, look, de=de, ate=a, **o)

def bandoleira(c, look, s='L', larg=.028, folga=.026):
    """Correia atravessada no peito, do ombro s ao quadril do outro lado."""
    sg = 1 if s == 'L' else -1; a = c.H['clavicle.' + s] + V(sg * .06, 0, 0); b = c.H['upperleg01.' + ('R' if s == 'L' else 'L')] + V(-sg * .03, 0, .04)
    d = unit((b - a) * [1, 0, 1]); n = V(-d[2], 0, d[0])
    def onde(q): return e((larg - abs((q.v - a) @ n)) * 4, tronco(c, -.05, 1.1, 0, .06)(q))
    return c.casca(onde, folga, look, name='bandoleira', liso=3, esconde=False, keep=.8)

def gola_pelo(c, cor=(.42, .30, .19), tam=1., n=170, semente=1, baixo=.80):
    """Gola de pele: tufos presos aos ombros, em volta do pescoço."""
    k = c.tall / 1.7; b = c.full; base = c.casca(lambda q: tronco(c, baixo, 1.3, .16, .055)(q), .022 * tam, dict(color=cor, det='pelo', k=.8, rep=1), name='gola', liso=6, keep=.4)
    rng = np.random.default_rng(semente); nn = normals(base.v, base.t); ids = np.unique(base.t); pick = rng.choice(ids, min(n, len(ids)), replace=False); V_, T_, U_, W_ = [], [], [], []
    for i in pick:
        p, m = base.v[i], nn[i]; out = unit(p - c.H['spine01']); d = unit(m * .5 + out * .5 + V(0, 0, -.75) + rng.normal(0, .18, 3)); L = rng.uniform(.05, .085) * k * tam; w = unit(np.cross(d, m) + 1e-6) * .017 * k * tam
        q = p - m * .006; o = len(V_); V_ += [q - w, q + w, q + m * .016 * tam, q + d * L]; T_ += [[o, o + 1, o + 3], [o + 1, o + 2, o + 3], [o + 2, o, o + 3]]; s = rng.uniform(0, .9); U_ += [[(s, 1), (s + .08, 1), (s + .04, 0)]] * 3; W_ += [base.w[i]] * 4
    c.parts.append(Part(V_, T_, np.array(U_, float), dict(color=tuple(x * 1.15 for x in cor), fim=tuple(x * 1.7 for x in cor), px=32), np.array(W_), 40, 1, 'gola'))

def alca_escudo(): return [tubo([(0, 0, -.075), (0, 0, .075)], .013, COURO, 7), tubo([(-.0, 0, .075), (-.0, -.0, .076)], .013, COURO, 7)]
def alca_mao(): return tubo([(-.10, 0, -.06), (-.085, 0, -.008), (0, 0, .002), (.085, 0, -.008), (.10, 0, -.06)], .012, couro((.26, .16, .09)), 7)

def girar(parts, g):
    M = np.eye(4); M[:3, :3] = rot(Z, g); return [p.at(M) for p in parts]

def tufo(c, look, bone, a, d, L, r, n=3, sem=0):
    rng = np.random.default_rng(sem); return [tubo([a, a + d * L * .5 + rng.normal(0, .01, 3), a + d * L], [r, r * .7, .001], look, 5) for _ in range(n)]

def presas(c, tam=1.):
    """Presas que saem do lábio de baixo."""
    b = c.full; e = c.H['eye.L']; v = b.v[c.weight(b, 'head', under='head') > .5]; k = c.tall / 1.7
    for s in (-1, 1):
        q = v[(abs(v[:, 0] - s * .020 * k) < .008 * k) & (abs(v[:, 2] - (e[2] - .078 * k)) < .010 * k)]; y = q[:, 1].min()
        c.osso('jaw', tubo([(s * .021 * k, y + .008, e[2] - .088 * k), (s * .025 * k, y - .007 * k, e[2] - .072 * k), (s * .027 * k, y - .006 * k, e[2] - .048 * k)], [.0065 * k, .006 * k, .0008], dict(color=(.86, .80, .62)), 6, name='presa'))

def orelhas(c, cor, comp=.17):
    """Orelhas compridas de goblin, coladas na base das naturais."""
    m, topo, w, d = c.cranio(); b = c.full; k = c.tall / 1.35
    for s in (-1, 1):
        v = b.v[c.weight(b, 'head', under='head') > .6]; v = v[(v[:, 0] * s > w * .8) & (abs(v[:, 2] - m[2]) < .04)]; o = V(s * (abs(v[:, 0]).max() - .022), v[abs(v[:, 0]).argmax(), 1] - .004, m[2] - .008); dr = unit(V(s * .86, .34, .32)); up = unit(Z - dr * dr[2]); nn = np.cross(dr, up) * s
        def row(sig, dp): return [[o + dr * comp * k * u + up * (h * W * k) - nn * sig * (dp * W * k * (1 - (2 * h) ** 2)) for h in np.linspace(-.5, .5, 7)] for u, W in ((0, .055), (.18, .078), (.42, .068), (.7, .038), (1, .002))]
        for sig, dp, col in ((1, -.10, tuple(x * 1.15 for x in cor)), (1, .22, cor)):
            g = grade(np.array(row(sig, dp)), dict(color=col, det='carne', k=.4), name='orelha', ang=80); n = normals(g.v, g.t); 
            if ((n @ nn).sum() > 0) != (dp < 0): vira(g)
            c.osso('head', g)

def mangas(c, look, borda=None, comp=.16, rasgo=False):
    """Boca larga da manga, pendendo do antebraço já posado."""
    for s in 'LR':
        a, b = c.p('lowerarm01.' + s), c.p('wrist.' + s); d = unit(b - a); a = a - d * .01; L = np.linalg.norm(b - a) * .96; u = unit(np.cross(d, Z) + 1e-6); w = np.cross(u, d); w = w if w[2] > 0 else -w; rows = []; t = np.linspace(0, 2 * math.pi, 18, endpoint=False); k = c.tall / 1.7
        for q in np.linspace(0, 1, 7):
            r = (.056 + .022 * q) * k; drop = np.clip(-np.sin(t), 0, 1) ** 1.5 * comp * q ** 1.6 * k; j = (.03 * np.sin(5 * t) if rasgo else 0) * q ** 3
            rows.append([a + d * (L * q + jj) + u * math.cos(x) * r * (1 - .25 * q) + w * math.sin(x) * r - Z * dr for x, dr, jj in zip(t, drop, np.broadcast_to(j, 18))])
        g = grade(np.array(rows), look, True, 'manga', 80); n = normals(g.v, g.t); m = g.v - (a + np.outer((g.v - a) @ d, d))
        if (n * m).sum() < 0: vira(g)
        c.props.append(g)
        if borda: c.props.append(tubo(np.array(rows[-1] + rows[-1][:1]), .0065 * k, borda, 5, False, 'manga'))

def barrado(c, nome, look, larg=.03):
    """Faixa na barra de um pano já posto."""
    p = next(q for q in c.props if q.name == nome); na = 72; r = p.v[-na:]; k = c.tall / 1.7; c.props.append(tubo(r + V(0, 0, .008), .0085 * k, look, 5, False, 'barra'))

def casaco(c, look, manga=1.94, folga=.015, curto=False):
    """Paletó ou sobretudo: corpo e mangas, aberto na frente."""
    def onde(b):
        h = altura(c, b); ab = abs(b.v[:, 0]) - (.028 + .045 * np.clip(h - .55, 0, 1)) * c.tall / 1.7; frente = np.where(b.v[:, 1] < c.H['spine03'][1], ab * 5, 1); frente = np.maximum(frente, c.weight(b, *c.ARM[2:]) - .3)
        return e(tronco(c, .02 if curto else -.02, 1.25, manga, .068)(b), frente)
    p = c.casca(onde, folga, look, name='casaco', liso=8, esconde=False, keep=.75, aba=.01)
    for q in c.parts:   # tira do meio o que ficou embaixo das mangas
        if q is c.body: c.hide |= (onde(q) > .12)
        elif q is not p and q.name in c.camadas:
            k = onde(q) > .05; q.only(~k[q.t].all(1))
    c.casca(lambda b: e(onde(b), .16 - altura_pescoco(c, b)), folga + .012, dict(look, color=tuple(x * .85 for x in look['color'])), name='lapela', liso=4, esconde=False, keep=.6)
    c.camadas |= {'casaco', 'lapela'}; return p

def altura_pescoco(c, b):
    """Distância à linha do pescoço, para golas."""
    return np.linalg.norm((b.v - c.H['neck01']) * [1, .85, .8], axis=1) / (c.tall / 1.7) - .0

def aba_casaco(c, look, comp=.62, abre=.13):
    """Abas do casaco, abertas na frente, por fora das pernas."""
    k = c.tall / 1.7; top = (c.p('upperleg01.L')[2] + c.p('upperleg01.R')[2]) / 2 + .035 * k
    return c.manto(top, max(top - comp * k, .1), look, de=14, ate=346, folga=.013, abre=abre, dobras=(.006, 7), nz=14, na=64, name='casaco', cobre=())

def capuz_caido(c, look):
    """Capuz jogado para trás, embolado na nuca."""
    k = c.tall / 1.7; o = c.H['neck01'] + V(0, .055, .035) * k; t = np.linspace(-2.3, 2.3, 15); P = [o + V(math.sin(a) * .105, (math.cos(a) * .075), -.012 - .055 * math.cos(a) * (math.cos(a) > 0) + .0 * a) * k for a in t]
    c.osso('spine01', tubo(P, [(.012 + .032 * math.cos(a / 2.3 * 1.45)) * k for a in t], look, 9, name='capuz', achata=.8))

def _costas(c, z):
    """y das costas (com roupa) na altura z, em repouso."""
    return max(p.v[(abs(p.v[:, 2] - z) < .05) & (abs(p.v[:, 0]) < .10)][:, 1].max(initial=-9) for p in c.parts if p.w is not None)

def mochila_nas_costas(c, cor):
    k = c.tall / 1.7; z = c.H['spine02'][2] + .015; y = _costas(c, z); M = np.eye(4) * k; M[3, 3] = 1; M[:3, 3] = (0, y - .008, z)
    c.osso('spine02', *[p.at(M) for p in mochila(cor)]); look = dict(color=tuple(x * .75 for x in cor))
    for s in (-1, 1):
        x0 = s * .085 * k; f = lambda b: e((.017 * k - abs(b.v[:, 0] - x0)) * 6, tronco(c, .42, 1.25, 0, .055)(b), (c.H['spine02'][1] + .03 - b.v[:, 1]) * 8 + np.clip(altura(c, b) - .9, 0, 1) * 30)
        c.casca(f, .024, look, name='alca', liso=3, esconde=False, keep=1)

def aljava(c):
    k = c.tall / 1.7; z = c.H['spine02'][2]; y = _costas(c, z); d = unit(V(-.45, .06, .9)); o = V(-.02, y + .055, z); t = couro((.33, .20, .11)); F = frame(o, unit(np.cross(d, Y)), np.cross(d, unit(np.cross(d, Y))), d)
    out = [torno([(-.24, .001), (-.24, .040), (.22, .052), (.225, .056), (.24, .056), (.24, .045), (.15, .04)], t, 11).at(F)]
    for i, (a, r) in enumerate(((0, 0), (1.2, .024), (2.6, .026), (3.9, .024), (5.2, .025))):
        p = V(math.cos(a) * r, math.sin(a) * r, .1); out += [q.at(F) for q in flecha(p + V(0, 0, .30 + .015 * (i % 3)), p + V(0, 0, 0))]
    c.osso('spine02', *out); bandoleira(c, t, s='R', larg=.018, folga=.024)

def colar(c, look=OURO):
    b = c.full; k = c.tall / 1.7; o = c.p('neck01'); P = []; pts = np.concatenate([c.posa(p)[np.unique(p.t)] for p in c.parts if p.w is not None and p.name not in ('luva',)] + [p.v for p in c.props if p.name == 'tunica'])
    z = c.p('spine02')[2]; pts = pts[(abs(pts[:, 0] - o[0]) < .12) & (pts[:, 2] < o[2] + .04) & (pts[:, 2] > z - .08)]
    for u in np.linspace(-1, 1, 15):
        x = o[0] + u * .085 * k; zz = o[2] - .015 - (1 - u * u) * .20 * k; q = pts[(abs(pts[:, 0] - x) < .022) & (abs(pts[:, 2] - zz) < .022)]
        if len(q): P.append(V(x, q[:, 1].min() - .008, zz))
    if len(P) > 4:
        m = P[len(P) // 2]; c.poe(np.eye(4), tubo(P, .005 * k, look, 5), torno([(-.004, .001), (-.004, .024 * k), (.004, .024 * k), (.004, .001)], look, 10).at(frame(m + V(0, -.004, -.014), X, Z, -Y)))

def mascara(c, look):
    """Balaclava: cobre a cabeça, com a faixa dos olhos aberta."""
    ey = c.H['eye.L']
    def f(b):
        h = c.weight(b, 'neck02', 'neck03', under='neck01') - .4; q = (b.v - V(0, ey[1] - .02, ey[2])) / [.056, .05, .017]; return e(h, np.linalg.norm(q, axis=1) * .3 - .3)
    c.casca(f, .005, look, name='mascara', liso=3, keep=.6)

def mascara_caveira(c, cor=(.80, .77, .68), orbita=1.):
    """Máscara de caveira moldada no rosto, com órbitas e nariz escuros."""
    ey = c.H['eye.L']; k = c.tall / 1.7; osso_, furo = dict(color=cor, det='Leather037', k=.8), dict(color=(.02, .02, .025))
    def rosto(b): h = c.weight(b, under='head') - .4 if False else c.weight(b, 'x', under='head') - .4; q = (b.v - V(0, ey[1] - .035, ey[2] - .030 * k)) / [.066 * k, .075 * k, .098 * k]; return e(h, 1 - np.linalg.norm(q, axis=1))
    def buraco(b):
        x, z = abs(b.v[:, 0]), b.v[:, 2] - ey[2]; o = 1 - np.hypot((x - ey[0]) / (.0165 * k * orbita), (z + .002) / (.0185 * k * orbita)); n = 1 - np.hypot(x / (.008 * k), (z + .042 * k) / (.011 * k)); return e(np.max([o, n], 0), rosto(b))
    def bico(v): v = v.copy(); u = np.clip(-(v[:, 2] - ey[2]) / (.09 * k), 0, 1); v[:, 1] -= .016 * k * u * np.exp(-(v[:, 0] / (.03 * k)) ** 2); return v
    c.casca(rosto, .007, osso_, name='mascara', liso=5, keep=1, puxa=bico, aba=.004, ang=80); c.casca(buraco, .0095, furo, name='orbita', liso=2, esconde=False, keep=1, puxa=bico, aba=0)

def capacete(c, look):
    m, topo, w, d = c.cranio(); k = c.tall / 1.7; g = bola((0, 0, 0), 1, look, 18, 12, 'capacete'); g.v = g.v * V(w + .032, d + .034, topo - m[2] + .026) + V(m[0], m[1] + .004, m[2]); q = g.v[g.t].mean(1)
    g.only(q[:, 2] > m[2] + np.where(q[:, 1] < m[1] - .02, .030, -.045) * k)
    oc = [torno([(0, .031 * k), (.012, .034 * k), (.020, .027 * k), (.021, .001)], dict(color=(.05, .06, .08)), 12).at(frame(V(s * .034 * k, m[1] - d - .016, m[2] + .004), X, Z, -Y)) for s in (-1, 1)]; t = np.linspace(0, 2 * math.pi, 21); tira = tubo(np.stack([np.sin(t) * (w + .032), m[1] - np.cos(t) * (d + .034), np.full(21, m[2] + .006)], 1), .008, PRETO, 5, False)
    c.osso('head', g, *oc, tira, *[bola(V(s * (w + .02), m[1] + .01, m[2] - .012), (.016, .034, .040), look, 9, 7) for s in (-1, 1)])

def quepe(c, look):
    m, topo, w, d = c.cranio(); k = c.tall / 1.7; z = m[2] + (topo - m[2]) * .40; a = np.linspace(0, 2 * math.pi, 22, endpoint=False); R = lambda r, dz, inc=0: np.stack([np.sin(a) * (w * 1.05 + r), m[1] - np.cos(a) * (d * 1.05 + r), z + dz * k + inc * np.cos(a)], 1)
    g = grade(np.array([R(.002, 0), R(.004, .040), R(.030, .072, .012), R(.032, .080, .012), R(.0, .098, .010), R(-w * 1.0, .100, 0)]), look, True, 'quepe', 50); n = normals(g.v, g.t)
    if (n[:22, 0] * g.v[:22, 0]).sum() < 0: vira(g)
    t = np.linspace(-1.15, 1.15, 11); ab = grade(np.array([np.stack([np.sin(t) * (w * 1.05 + r), m[1] - np.cos(t) * (d * 1.05 + r * 1.35), np.full(11, z + .006) - r * .42 * np.cos(t)], 1) for r in (.0, .024, .046)]), dict(color=(.03, .03, .035)), name='aba'); n = normals(ab.v, ab.t)
    if n[:, 2].sum() < 0: vira(ab)
    f = grade(np.array([R(.006, .030), R(.006, .006)]), dict(color=(.04, .05, .09)), True, 'fita'); n = normals(f.v, f.t)
    if (n[:, 0] * f.v[:, 0]).sum() < 0: vira(f)
    c.osso('head', g, ab, f, caixa((0, m[1] - d * 1.05 - .017, z + .052 * k), (.036, .012, .040), OURO, .4))

def colete(c, look, leve=False):
    """Colete tático com bolsos na frente e, no policial, o distintivo."""
    p = c.casca(lambda b: e(tronco(c, .20, 1.0, 0, .105)(b), (abs(c.H['upperarm01.L'][0]) * .84 - abs(b.v[:, 0])) * 4), .026 if not leve else .020, look, name='colete', liso=14, aba=.012, keep=.6); k = c.tall / 1.7; q = p.v; esc = dict(look, color=tuple(x * .8 for x in look['color']))
    def y(x, z): s = q[(abs(q[:, 0] - x) < .035) & (abs(q[:, 2] - z) < .035)]; return s[:, 1].min()
    z0 = c.H['spine03'][2]
    for x in (-.085, 0, .085): c.osso('spine03', caixa((x * k, y(x * k, z0) - .012, z0), (.068 * k, .038, .105 * k), esc, .25), caixa((x * k, y(x * k, z0) - .022, z0 + .038 * k), (.070 * k, .030, .034 * k), look, .25))
    z1 = c.H['spine01'][2] - .10 * k; c.osso('spine02', caixa((.075 * k, y(.075 * k, z1) - .005, z1), (.040 * k, .010, .050 * k), OURO if leve else esc, .35), caixa((-.085 * k, y(-.085 * k, z1) - .010, z1), (.042 * k, .028, .085 * k), dict(color=(.05, .05, .06)), .3), tubo([(-.095 * k, y(-.085 * k, z1) - .010, z1 + .04 * k), (-.095 * k, y(-.085 * k, z1) - .010, z1 + .10 * k)], .004, PRETO, 5))

def coldre(c):
    """Coldre na coxa direita e bolsos no cinto."""
    k = c.tall / 1.7; b = c.parts; h = c.H['upperleg01.R']; v = np.concatenate([p.v[np.unique(p.t)] for p in c.parts if p.w is not None and p.name == 'calca']); z = h[2] - .10 * k; x = v[(abs(v[:, 2] - z) < .03)][:, 0].min(); c.osso('upperleg01.R', caixa((x - .012, h[1] - .01, z), (.034, .07 * k, .14 * k), PRETO, .3), caixa((x - .020, h[1] + .008, z + .085 * k), (.024, .034, .055), dict(color=(.12, .12, .13)), .3))

def garras(c, s, look):
    for i in range(1, 6):
        a, b = c.p(f'finger{i}-3.{s}'), c.p(f'finger{i}-3.{s}', True); d = unit(b - a); c.poe(np.eye(4), tubo([a + d * .005, b, b + d * .05 + V(0, .006, -.012)], [.0085, .007, .0005], look, 6))

def fiapos(c, look, n=9, semente=3):
    """Fiapos de névoa que se soltam da barra."""
    rng = np.random.default_rng(semente); p = next(q for q in c.props if q.name == 'tunica'); r = p.v[-72 * 6:]
    for i in range(n):
        q = r[rng.integers(len(r))]; o = V(c.p('spine05')[0], q[1] * .3, q[2]); d = unit((q - o) * [1, 1, 0]); t = np.linspace(0, 1, 7); L = rng.uniform(.14, .26); ph = rng.uniform(0, 6)
        P = [q - d * .01 + d * L * .5 * u + V(0, .05 * u, L * .55 * u ** 1.6) + V(-d[1], d[0], 0) * .03 * math.sin(4 * u + ph) for u in t]; c.props.append(tubo(P, .020 * (1 - t) ** .8 * rng.uniform(.6, 1.1) + .0006, look, 5, name='fiapo', achata=.5))
