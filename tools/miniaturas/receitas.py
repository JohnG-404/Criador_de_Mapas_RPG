"""As 32 miniaturas. Cada receita: corpo, roupa, pose e objetos. Referência de cada uma: o retrato em assets/tokens.

    MINIATURAS_PACOTES=<pasta> python3 receitas.py <saída> [chaves...]
"""
import sys, os, math
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import numpy as np
from corpo import *
from objetos import *
from roupas import *
from saida import grava, CINZA
from bichos import *

R = {}
def receita(f): R[f.__name__.replace('_', '-')] = f; return f

def olhos(c, cor='brown', **k): c.veste('low-poly', 'eyes', esconde=False, mat=f'../materials/{cor}_eye.png', px=64, **k)

def base(c, L, R, desce=.03, **k):
    """Pés: (x, y, giro). desce = quanto o quadril abaixa (joelhos dobrados)."""
    c.anda((0, 0, -desce * c.tall)); t = c.tall / 1.7
    c.perna('L', L[0] * t, L[1] * t, *L[2:]); c.perna('R', -R[0] * t, R[1] * t, *R[2:])


FORTE = {'lr-upperarm-muscle-incr': .7, 'lr-lowerarm-muscle-incr': .6, 'lr-upperarm-shoulder-muscle-incr': .6, 'torso-muscle-pectoral-incr': .5, 'torso-muscle-dorsi-incr': .5, 'torso-vshape-incr': .4}
CARRANCA = {'eyebrows-angle-down': 1.2, 'eyebrows-trans-down': .8, 'eyebrows-trans-forward': .9, 'eyebrows-left-down': 1, 'eyebrows-right-down': 1, 'mouth-upward-retraction': .7, 'nose-left-elevation': .6, 'nose-right-elevation': .6}
BRAVO = {'eyebrows-angle-down': .8, 'eyebrows-trans-down': .4}

MASSA = {'measure-upperarm-circ-incr': .7, 'measure-neck-circ-incr': .8, 'measure-bust-circ-incr': .7, 'measure-thigh-circ-incr': .6, 'measure-calf-circ-incr': .6, 'measure-shoulder-dist-incr': .7, 'measure-wrist-circ-incr': .6}

def vezes(d, k): return {n: x * k for n, x in d.items()}
def soma(*d): return {n: x for q in d for n, x in q.items()}

def incha(c, *zonas):
    """Engorda o corpo, além do que o MakeHuman permite: (ossos, metros, centro ou None, raio)."""
    for p in {id(q): q for q in (c.body, c.full)}.values():
        n = smooth(normals(p.v, p.t), p.t, 12); n /= np.maximum(np.linalg.norm(n, axis=1, keepdims=True), 1e-9); d = np.zeros(len(p.v))
        for ossos, q, centro, raio in zonas: d += q * smooth(c.weight(p, *ossos)[:, None], p.t, 8)[:, 0] * (1 if centro is None else np.exp(-((p.v - centro) ** 2).sum(1) / raio ** 2))
        p.v = smooth(p.v + n * d[:, None], p.t, 2, d < .002)

# ------------------------------------------------------------ D&D: personagens

@receita
def guerreiro(out):
    c = Corpo('young_caucasian_male', musculo=.75, altura=.62)
    c.veste('short02', 'hair', color=(1.4, 1.0, .75)); olhos(c, 'blue')
    azul, aco = pano((.10, .19, .46)), metal((.62, .65, .70))
    camisa(c, MALHA, 1.9, .009); calca(c, couro((.20, .15, .12)))
    bota(c, metal((.42, .44, .48))); greva(c, aco, OURO); coxote(c, aco)
    luva(c, metal((.42, .43, .47)), 1.7); bracadeira(c, aco, OURO); peitoral(c, aco); joelheira(c, aco); cotoveleira(c, aco); ombreira(c, aco, OURO)
    base(c, (.15, -.20, 15), (.17, .16, 30)); c.coluna(4, 0, 8); c.cabeca(4, -6)
    M = c.segura('R', c.alcance('R', .30, .30, -.72), V(-.18, -.75, -.42), V(.9, -.1, 0), .0145)
    c.poe(M, espada())
    e = c.segura('L', c.alcance('L', .16, .52, -.42), V(-.25, -.15, 1), V(-.5, .85, 0), .013, cotovelo=V(1, .2, -.7))
    F = frame(e[:3, 3] + V(.05, -.075, 0), unit(V(.45, -1, 0)), unit(V(1, .45, 0)), Z)
    c.poe(F, escudo_reto(dict(color=(1, 1, 1), pinta=emblema_leao((.07, .16, .42), (.85, .62, .18)), px=256), borda=OURO)); c.poe(e, alca_escudo())
    saiote(c, azul, .30); cinto(c); capa(c, azul, .16)
    grava(c.pronto(), 'guerreiro', out, altura=.98)

@receita
def patrulheiro(out):
    c = Corpo('young_caucasian_male2', musculo=.55, altura=.6, peso=.4, alvos={'lr-ear-shape-pointed': 1, 'lr-ear-scale-vert-incr': .9, 'lr-ear-trans-up': .3})
    olhos(c, 'green'); c.veste('long01', 'hair', gray=.6, color=(2.3, 1.95, 1.2), lift=.10)
    verde, e = pano((.22, .33, .10)), couro((.36, .22, .11))
    camisa(c, pano((.30, .33, .16)), 1.9); calca(c, couro((.30, .22, .13))); bota(c, e); peitoral(c, e, .12, folga=.014, incha=.004); luva(c, couro((.24, .15, .08))); bracadeira(c, e, couro((.22, .13, .07))); ombreira(c, e, couro((.22, .13, .07)), .9, 2); greva(c, e, folga=.012)
    base(c, (.20, -.20, 25), (.17, .18, 50), .04); c.coluna(5, 0, -28); c.cabeca(6, 22)
    A, a, b = arco(); at = c.alcance('L', .22, .72, -.36)
    M = c.segura('L', at, unit(V(-.42, -.18, .86)), V(-.75, .55, -.3), .0185, cotovelo=V(1, .2, -.5)); c.poe(M, A)
    corda, frente = move(M, V(0, -.30, 0)), move(M, V(0, .012, .035))
    q = c.segura('R', corda, M[:3, 2], unit(corda - frente) * -.2 + V(.5, .3, -.6), .009, cotovelo=V(-1, .5, .1)); p = q[:3, 3]
    c.poe(np.eye(4), flecha(p, p + unit(frente - p) * .74), tubo([move(M, a), p], .0022, dict(color=(.85, .82, .72)), 4), tubo([move(M, b), p], .0022, dict(color=(.85, .82, .72)), 4))
    saiote(c, pano((.24, .29, .11)), .28, rasgo=.03); cinto(c, fivela=ACO); aljava(c); capa(c, verde, .18)
    grava(c.pronto(), 'patrulheiro', out, altura=.98)

@receita
def mago(out):
    c = Corpo('old_caucasian_male', idade=.9, musculo=.4, peso=.5, altura=.55)
    olhos(c, 'blue'); c.veste('long01', 'hair', gray=1, gain=2.2, lift=.22)
    azul = pano((.08, .15, .44)); camisa(c, azul, 1.3, .016); bota(c, couro((.25, .15, .09))); barba(c, (.80, .80, .80), .36)
    cone(c, azul, dict(color=(.72, .50, .16)), aba=.16)
    base(c, (.10, -.14, 12), (.12, .12, 20), .01); c.coluna(6); c.cabeca(2)
    M = c.segura('L', c.alcance('L', .18, .62, -.12), Z + V(.04, 0, 0), V(-.8, .5, 0), .016)
    c.poe(M, cajado(-M[2, 3] + .005, .42))
    c.mao('R', c.alcance('R', .30, .45, -.42), V(.15, -.9, .25), V(.6, 0, .7), (10, 18, 14), 10)
    mangas(c, azul, dict(color=(.72, .50, .16)))
    c.manto(c.p('spine04')[2], .05, azul, folga=.018, abre=.16, dobras=(.012, 9), name='tunica'); barrado(c, 'tunica', dict(color=(.72, .50, .16))); cinto(c, couro((.42, .27, .10)))
    grava(c.pronto(), 'mago', out, altura=1.12)

@receita
def ladino(out):
    c = Corpo('young_caucasian_male', musculo=.6, altura=.5)
    olhos(c); e = couro((.19, .13, .10)); p = pano((.14, .12, .12))
    mascara(c, pano((.16, .12, .11))); c.veste('donitz_monk_robe_hood', gray=.5, gain=.9)
    camisa(c, p, 1.9); calca(c, p); bota(c, e); peitoral(c, couro((.27, .17, .12)), .15, folga=.014, incha=.004); luva(c, e, 1.8); bracadeira(c, couro((.30, .19, .13)), couro((.16, .10, .08))); ombreira(c, couro((.27, .17, .12)), FERRO, .95, 2); bandoleira(c, couro((.34, .22, .14)))
    base(c, (.19, -.18, 20), (.20, .16, 35), .06); c.coluna(16); c.cabeca(-10)
    for s in 'RL':
        g = -1 if s == 'R' else 1; M = c.segura(s, c.alcance(s, .48, .22, -.66), V(g * .30, -.62, -.62), V(-g, -.1, 0), .012); c.poe(M, adaga(.32))
    saiote(c, couro((.22, .14, .11)), .30, de=28, ate=332, rasgo=.05); cinto(c, fivela=ACO)
    grava(c.pronto(), 'ladino', out, altura=.92)

@receita
def clerigo(out):
    c = Corpo('young_caucasian_female', sexo=0, musculo=.6, altura=.6, busto=.4)
    olhos(c); c.veste('long01', 'hair', gray=.3, color=(1.0, .72, .52))
    b, m = pano((.80, .77, .70)), metal((.78, .76, .70), .8)
    camisa(c, b, 1.9); calca(c, b); bota(c, couro((.40, .28, .16))); peitoral(c, m, .08); luva(c, couro((.55, .42, .25))); bracadeira(c, m, OURO); ombreira(c, m, OURO, .95); greva(c, m, OURO)
    base(c, (.12, -.16, 12), (.13, .14, 25), .02); c.coluna(3, 0, 6); c.cabeca(6, -5)
    M = c.segura('R', c.alcance('R', .34, .28, -.74), V(-.30, -.62, -.62), V(.9, -.1, 0), .0145); c.poe(M, maca(.46))
    e = c.segura('L', c.alcance('L', .14, .52, -.36), V(-.25, -.15, 1), V(-.5, .85, 0), .013, cotovelo=V(1, .2, -.7))
    F = frame(e[:3, 3] + V(.05, -.075, 0), unit(V(.45, -1, 0)), unit(V(1, .45, 0)), Z); c.poe(e, alca_escudo())
    c.poe(F, escudo_reto(dict(color=(1, 1, 1), pinta=emblema_sol((.84, .81, .74), (.80, .56, .16)), px=256), .62, .24, OURO))
    c.manto(c.p('spine04')[2], .10, b, folga=.012, abre=.15, dobras=(.010, 8), name='tunica'); barrado(c, 'tunica', OURO); cinto(c, OURO, fivela=OURO)
    grava(c.pronto(), 'clerigo', out, altura=.95)

@receita
def barbaro(out):
    c = Corpo('mindfront_aksel_skin', musculo=1, peso=.95, altura=.75, proporcao=.8, alvos=soma(FORTE, BRAVO, vezes(MASSA, 1.7)))
    olhos(c); c.veste('long01', 'hair', gray=.6, gain=.62, color=(1.1, .85, .7)); barba(c, (.20, .13, .08), .10, ponta=.5)
    e = couro((.32, .19, .11)); calca(c, couro((.30, .21, .14)), .010); bota(c, tipo='rehmanpolanski_viking_boots'); bracadeira(c, e, FERRO); bandoleira(c, e, larg=.04, folga=.012); gola_pelo(c)
    base(c, (.20, -.16, 20), (.22, .14, 35), .05); c.coluna(8); c.cabeca(6)
    ax = unit(V(.95, -.18, .10)); M = c.segura('R', c.alcance('R', -.08, .50, -.60), ax, V(-.1, .35, -.9), .0165)
    c.poe(M, machado(-.25, .84)); c.segura('L', M[:3, 3] + M[:3, 2] * .42, M[:3, 2], V(0, .4, .9), .0165)
    saiote(c, pelame((.40, .29, .18)), .26, rasgo=.03); cinto(c, larg=.09, fivela=FERRO)
    grava(c.pronto(), 'barbaro', out, altura=1.04)

@receita
def bardo(out):
    c = Corpo('young_caucasian_male2', musculo=.5, altura=.55, peso=.45)
    olhos(c, 'bluegreen'); c.veste('short03', 'hair', color=(.8, .6, .45)); vinho = pano((.42, .07, .13))
    camisa(c, pano((.78, .74, .64)), 1.9, .013); calca(c, pano((.13, .17, .33))); bota(c, couro((.40, .24, .12))); peitoral(c, pano((.12, .19, .42)), .10, folga=.022, incha=.003); bracadeira(c, couro((.36, .21, .11)), lo=1.5)
    m, z, w, d = chapeu_aba(c, vinho, OURO); q = m + V(w * 1.05, -.01, z - m[2] + .03); P = [q, q + V(.03, .05, .09), q + V(.05, .15, .15), q + V(.05, .25, .15)]; pena = []
    for s in (-1, 1): pena.append(grade(np.array([[p, p + V(s * l, .01, .012)] for p, l in zip(P, (.006, .034, .036, .002))]), dict(color=(.80, .86, .95), fim=(.25, .50, .85), px=32), name='pena'))
    c.osso('head', *pena)
    base(c, (.13, -.17, 15), (.14, .14, 30), .02); c.coluna(4, 0, -6); c.cabeca(8, 10)
    p = c.p('spine03') + V(-.03, -.235, -.05); ax = unit(V(.88, -.10, .46)); n = unit(V(0, -1, 0) - ax * (V(0, -1, 0) @ ax)); F = frame(p, n, np.cross(ax, n), ax); c.poe(F, alaude())
    c.segura('L', move(F, V(-.006, 0, .47)), ax, unit(n * .75 + V(0, 0, .8)), .022, cotovelo=V(.8, .3, -.8), folga=.004)
    h = move(F, V(.030, 0, -.02)); c.mao('R', h + V(-.12, -.035, .10), unit(V(.72, -.05, -.62)), V(0, 1, -.1), (32, 34, 20), 14, cotovelo=V(-1, -.1, -.2))
    saiote(c, pano((.12, .19, .42)), .20); cinto(c); capa(c, vinho, .42)
    grava(c.pronto(), 'bardo', out, altura=1.0)

@receita
def anao_guerreiro(out):
    c = Corpo('middleage_caucasian_male', idade=.6, musculo=1, peso=1, altura=.08, proporcao=.2, alvos=FORTE | BRAVO | vezes(MASSA, 1.3) | {'measure-upperleg-height-decr': 1, 'measure-lowerleg-height-decr': 1, 'torso-scale-horiz-incr': 1, 'torso-scale-depth-incr': .6, 'lr-hand-scale-incr': .6, 'lr-foot-scale-incr': .5, 'head-scale-horiz-incr': .7, 'head-scale-depth-incr': .5, 'nose-scale-horiz-incr': .8, 'nose-volume-incr': .5})
    olhos(c); c.veste('short04', 'hair', gray=1, gain=2.0, color=(1.35, .66, .30)); barba(c, (.55, .25, .09), .30, 1.1, trancas=.22)
    aco, e = metal((.55, .57, .61)), couro((.30, .19, .12)); camisa(c, MALHA, 1.95, .010); calca(c, couro((.24, .17, .12))); bota(c, tipo='rehmanpolanski_viking_boots'); peitoral(c, e, .1, folga=.026, incha=.004, gola=.088); luva(c, couro((.22, .14, .09)), 1.8); bracadeira(c, aco, OURO, lo=1.5, folga=.016); ombreira(c, aco, OURO, .84); joelheira(c, aco, .9)
    base(c, (.22, -.16, 20), (.22, .14, 30), .03); c.coluna(6); c.cabeca(2)
    ax = unit(V(.95, -.16, .14)); M = c.segura('R', c.alcance('R', -.05, .58, -.58), ax, V(-.1, .35, -.9), .0175)
    c.poe(M, martelo(-.20, .66)); c.segura('L', M[:3, 3] + M[:3, 2] * .30, M[:3, 2], V(0, .4, .9), .0175)
    saiote(c, e, .22, rasgo=.02); cinto(c, larg=.09)
    grava(c.pronto(), 'anao-guerreiro', out, altura=.76)


# ------------------------------------------------------------ D&D: criaturas

@receita
def goblin(out):
    c = Corpo('spreadcore_green_alien_skin_2', idade=.6, musculo=.6, peso=.35, altura=.05, proporcao=.1, tom=dict(gray=.75, gain=1.55, color=(.92, 1.0, .42)), alvos=BRAVO | {'lr-ear-shape-pointed': 1, 'lr-ear-scale-incr': 1, 'lr-ear-scale-vert-incr': 1, 'lr-ear-wing-incr': 1, 'nose-scale-depth-incr': 1, 'nose-scale-vert-incr': 1, 'nose-hump-incr': 1, 'nose-point-down': 1, 'chin-prominent-incr': 1, 'chin-triangle': .8, 'head-triangular': .7, 'lr-eye-scale-incr': 1, 'mouth-scale-horiz-incr': 1, 'lr-hand-scale-incr': 1, 'lr-foot-scale-incr': 1, 'head-scale-horiz-incr': 1, 'head-scale-vert-incr': .6, 'head-scale-depth-incr': .8, 'measure-upperleg-height-decr': .6})
    orelhas(c, (.30, .36, .10)); olhos(c, 'brownlight', color=(2.6, 1.9, .5)); e = couro((.31, .20, .12)); c.veste('ponytail01', 'hair', gray=1, gain=.45)
    camisa(c, e, .35, .010, gola=.1); bracadeira(c, couro((.26, .16, .09)), lo=1.45); bandoleira(c, couro((.22, .13, .08))); ombreira(c, e, couro((.2, .12, .07)), .95, 2, 'R')
    base(c, (.19, -.20, 25), (.21, .14, 40), .07); c.coluna(26, 0, 5); c.cabeca(-24)
    M = c.segura('R', c.alcance('R', .42, .28, -.70), V(-.25, -.80, -.30), V(.9, -.1, 0), .014); c.poe(M, espada(.50, .045, FERRUGEM, FERRO, serra=.006, um_fio=True, curva=.03))
    c.mao('L', c.alcance('L', .42, .42, -.42), V(-.1, -.9, .1), V(-.4, 0, -.9), (28, 38, 30), 16, abre=5)
    saiote(c, pano((.30, .20, .12)), .26, rasgo=.05); cinto(c, fivela=FERRO)
    grava(c.pronto(), 'goblin', out, altura=.70)

@receita
def orc(out):
    c = Corpo('sonntag78_orkifyheadtarget_custom_skin', idade=.55, musculo=1, peso=1, altura=.7, proporcao=.7, tom=dict(gray=.6, gain=1.15, color=(.84, 1.0, .62)), alvos=vezes(FORTE, 1.5) | BRAVO | vezes(MASSA, 2.2) | {'chin-prognathism-incr': 1, 'chin-width-incr': 1, 'chin-bones-incr': 1, 'chin-height-incr': .6, 'head-square': .8, 'nose-scale-horiz-incr': 1, 'nose-flaring-incr': 1, 'nose-scale-vert-decr': .6, 'nose-point-up': .6, 'lr-ear-shape-pointed': 1, 'lr-ear-scale-incr': .6, 'forehead-nubian-incr': .6, 'neck-scale-horiz-incr': 1, 'mouth-scale-horiz-incr': 1, 'lr-hand-scale-incr': .6, 'torso-scale-horiz-incr': .6})
    olhos(c, 'brownlight', color=(1.8, .9, .3)); presas(c); e = couro((.31, .19, .11))
    calca(c, couro((.27, .19, .13)), .010); bota(c, tipo='rehmanpolanski_viking_boots'); peitoral(c, e, .16, .82, folga=.014, incha=.002, gola=.16); bracadeira(c, e, FERRO); gola_pelo(c, (.33, .23, .15), 1.1)
    base(c, (.23, -.16, 22), (.24, .14, 35), .05); c.coluna(12); c.cabeca(-2)
    M = c.segura('R', c.alcance('R', .32, .38, -.68), V(.10, -.82, -.42), V(.9, -.1, 0), .018); c.poe(M, cutelo())
    c.segura('L', c.alcance('L', .50, .26, -.78), V(.10, -.88, .45), V(-.9, .1, .1), .010)
    saiote(c, pelame((.34, .24, .15)), .28, rasgo=.05); cinto(c, larg=.09, fivela=FERRO)
    grava(c.pronto(), 'orc', out, altura=1.05)

@receita
def ogro(out):
    c = Corpo('middleage_caucasian_male', idade=.6, musculo=1, peso=1, altura=.95, proporcao=.1, tom=dict(gray=.25, gain=1.0, color=(1.02, .93, .84), suja=.5), alvos=vezes(FORTE, 1.6) | CARRANCA | vezes(MASSA, 3) | {'stomach-pregnant-incr': 1.8, 'stomach-tone-decr': 1, 'measure-waist-circ-incr': 2.6, 'measure-hips-circ-incr': 1.8, 'neck-scale-horiz-incr': 1, 'chin-width-incr': 1.4, 'chin-prognathism-incr': 1, 'chin-bones-incr': 1, 'chin-height-incr': .6, 'head-scale-horiz-incr': 1, 'head-scale-depth-incr': .8, 'forehead-scale-vert-decr': 1, 'head-fat-incr': .7, 'forehead-nubian-incr': 1, 'lr-cheek-bones-incr': 1, 'nose-flaring-incr': 1, 'nose-volume-incr': 1, 'nose-compression-compress': .6, 'nose-scale-horiz-incr': 1.3, 'mouth-scale-horiz-incr': 1.4, 'mouth-laugh-lines-in': 1, 'lr-ear-scale-incr': .6, 'lr-hand-scale-incr': 1, 'lr-foot-scale-incr': 1, 'torso-scale-horiz-incr': 1, 'torso-scale-depth-incr': .6, 'lr-upperarm-fat-incr': .6, 'measure-upperleg-height-decr': .5, 'measure-lowerleg-height-decr': .5})
    m = c.H['spine04']; incha(c, (('spine', 'pelvis', 'root', 'upperleg01'), .15, m + V(0, -.14, -.02), .24), (('spine', 'pelvis'), .05, None, 0), (('upperarm', 'shoulder01', 'clavicle'), .045, None, 0), (('lowerarm',), .022, None, 0), (('upperleg',), .035, None, 0), (('lowerleg',), .02, None, 0), (('neck',), .03, None, 0))
    olhos(c, gain=1.5); c.veste('teeth_base', 'teeth', esconde=False, px=64); c.gira('jaw', rot(X, 15)); presas(c, 1.6); e = couro((.29, .18, .11)); bracadeira(c, e, FERRO, lo=1.4, folga=.016); bandoleira(c, pelame((.34, .25, .16)), s='R', larg=.075, folga=.018)
    base(c, (.26, -.14, 25), (.27, .14, 35), .04); c.coluna(20); c.cabeca(-8)
    M = c.segura('R', c.alcance('R', .34, .36, -.66), V(.20, -.80, -.34), V(.9, -.1, 0), .022); c.poe(M, clava(-.14, .95, .022, .10))
    c.segura('L', c.alcance('L', .58, .22, -.74), V(.10, -.88, .45), V(-.9, .1, .1), .010)
    saiote(c, pelame((.36, .26, .17)), .34, rasgo=.06); cinto(c, e, larg=.11, fivela=FERRO)
    grava(c.pronto(), 'ogro', out, altura=1.0)

@receita
def zumbi(out):
    c = Corpo('naim_abbassi_zombie_skin', musculo=.35, peso=.15, altura=.5, tom=dict(gain=.72, color=(.95, 1.0, .72)), alvos={'head-fat-decr': 1, 'cheek-volume-decr': 1} if False else {'head-fat-decr': 1, 'lr-cheek-volume-decr': 1})
    olhos(c, 'ice', gain=1.2); trapo = pano((.36, .33, .22), suja=.6); calca(c, pano((.27, .24, .19)), ate=1.15); camisa(c, trapo, .75, .012, -.16)
    base(c, (.10, -.24, -5), (.14, .20, 45), .04); c.coluna(20, 8, 8); c.cabeca(-14, 6, 16); c.gira('jaw', rot(X, 14))
    c.mao('R', c.alcance('R', .10, .82, -.16), V(.1, -.9, -.25), V(.1, 0, -1), (14, 32, 26), 8, abre=6)
    c.mao('L', c.alcance('L', .18, .62, -.42), V(-.05, -.8, -.5), V(-.1, 0, -1), (20, 36, 28), 8, abre=6)
    grava(c.pronto(), 'zumbi', out, altura=.93)

@receita
def cultista_medieval(out):
    c = Corpo('middleage_caucasian_male', idade=.6, musculo=.5, altura=.55)
    olhos(c); r = pano((.36, .05, .05)); v = dict(gray=1, gain=1.15, color=(1.6, .20, .20)); c.hide |= c_braco(c, 0, 1.8)(c.full) > .05; c.veste('donitz_monk_robe', **v); c.veste('donitz_monk_robe_hood', **v); bota(c, couro((.26, .16, .10)))
    base(c, (.11, -.13, 10), (.12, .10, 20), .01); c.coluna(8); c.cabeca(-4)
    M = c.segura('R', c.alcance('R', .34, .36, -.66), V(-.12, -.78, -.55), V(.9, -.1, 0), .012); c.poe(M, adaga(.30, dict(color=(.55, .30, .28), det='Rust004', k=.5), OURO))
    c.mao('L', c.alcance('L', .22, .46, -.46), V(-.3, -.85, .2), V(-.5, 0, .9), (22, 30, 22), 12); colar(c)
    c.manto(c.p('spine04')[2] - .02, .04, r, folga=.012, abre=.15, dobras=(.012, 9), rasgo=.03, name='tunica'); cinto(c, couro((.24, .13, .07)), z=.235, larg=.075)
    grava(c.pronto(), 'cultista-medieval', out, altura=.96)


# ------------------------------------------------------------ Horror: investigadores

@receita
def investigador(out):
    c = Corpo('middleage_caucasian_male', idade=.6, musculo=.5, altura=.6)
    olhos(c); c.veste('short04', 'hair', color=(1.1, .9, .8)); c.veste('toigo_male_suit_tie_and_jacket', gain=1.15); c.veste('shoes01'); sobretudo = pano((.40, .27, .14))
    casaco(c, sobretudo); base(c, (.12, -.17, 12), (.13, .13, 25), .015); c.coluna(4); c.cabeca(4, 6)
    M = c.segura('R', c.alcance('R', .26, .50, -.52), V(.02, -.95, -.28), V(.6, 0, -.8), .0155); c.poe(M, lanterna())
    c.mao('L', c.alcance('L', .12, .50, -.42), V(-.45, -.85, .15), V(-.35, .25, .9), (3, 9, 12), 16); P = c.palma('L'); c.poe(P, caixa((.004, .026, .008), (.085, .12, .012), dict(color=(.88, .85, .76)), .1), caixa((.004, .092, .008), (.085, .014, .016), PRETO, .1))
    aba_casaco(c, sobretudo)
    grava(c.pronto(), 'investigador', out, altura=.98)

@receita
def atirador(out):
    c = Corpo('young_caucasian_male', musculo=.7, altura=.62)
    n, k = pano((.13, .16, .25)), couro((.10, .10, .12), .5); olhos(c); camisa(c, n, 1.95, .010); calca(c, n, .011); bota(c, couro((.09, .09, .10))); luva(c, k, 1.85); mascara(c, pano((.07, .08, .11))); colete(c, pano((.09, .11, .16), 'Fabric066', .8)); capacete(c, dict(color=(.13, .16, .23), det='Metal046B', k=.4)); joelheira(c, dict(color=(.08, .08, .09)), .9)
    base(c, (.15, -.24, 8), (.18, .16, 35), .05); c.coluna(8, 0, 10); c.cabeca(2, -8)
    M = c.segura('R', c.p('spine01') + V(-.02, -.52, -.03), V(.0, .12, 1), V(.95, -.1, 0), .017, cotovelo=V(-.6, .1, -.9)); c.poe(M, pistola())
    c.segura('L', M[:3, 3] + M[:3, 2] * -.016 + V(.022, -.020, 0), M[:3, 2], V(-.9, .45, 0), .034, cotovelo=V(.6, .1, -.9))
    cinto(c, couro((.07, .07, .08)), fivela=FERRO); coldre(c)
    grava(c.pronto(), 'atirador', out, altura=.96)

@receita
def medico(out):
    c = Corpo('young_caucasian_female', sexo=0, musculo=.5, altura=.5, busto=.4)
    olhos(c, 'green'); c.veste('ponytail01', 'hair', color=(.9, .7, .6)); verde = pano((.28, .34, .17)); c.veste('female_casualsuit01', gain=.9); c.veste('toigo_ankle_boots_female', gray=1, gain=.35, color=(1.2, .8, .55)); casaco(c, verde, 1.93, .013, curto=True)
    base(c, (.10, -.15, 8), (.11, .12, 22), .01); c.coluna(3); c.cabeca(6, -6)
    M = c.segura('L', c.alcance('L', .20, .10, -.90), V(.12, -1, 0), V(-1, 0, .1), .013); F = frame(M[:3, 3], -M[:3, 2] if False else unit(V(.12, -1, 0)), unit(V(1, .12, 0)), Z); c.poe(F @ frame(V(0, 0, 0), X, Y, Z), *girar(bolsa_medica(), 180), alca_mao())
    c.mao('R', c.alcance('R', .16, .56, -.36), V(.35, -.8, .35), V(.75, .1, .3), (20, 26, 20), 12)
    aba_casaco(c, verde, .20); capuz_caido(c, verde)
    grava(c.pronto(), 'medico', out, altura=.92)

@receita
def ocultista(out):
    c = Corpo('young_caucasian_male', musculo=.4, peso=.35, altura=.6, tom=dict(gray=.25))
    olhos(c, 'grey'); c.veste('bob02', 'hair', gray=1, gain=.20); preto = pano((.105, .085, .12)); c.veste('male_elegantsuit01', gain=.7); c.veste('shoes03'); casaco(c, preto)
    base(c, (.10, -.12, 10), (.11, .10, 18), .005); c.coluna(6); c.cabeca(16)
    p = c.p('spine02') + V(0, -.315, -.12); F = frame(p, X, rot(X, 32) @ Y, rot(X, 32) @ Z); c.poe(F, livro())
    for s, g in (('R', -1), ('L', 1)): c.mao(s, move(F, V(g * .175, -.115, -.058)), F[:3, :3] @ unit(V(-g * .55, 1, -.06)), F[:3, :3] @ V(-g * .1, 0, 1), (0, 3, 3), 0, cotovelo=V(g * .9, .3, -.7), abre=3)
    aba_casaco(c, preto); colar(c)
    grava(c.pronto(), 'ocultista', out, altura=.98, brilho=.55)

@receita
def jornalista(out):
    c = Corpo('young_caucasian_female2', sexo=0, musculo=.5, altura=.5, busto=.4)
    olhos(c, 'blue'); c.veste('ponytail01', 'hair', color=(1.0, .75, .6)); c.veste('female_casualsuit01', gain=.95); c.veste('toigo_ankle_boots_female', gray=1, gain=.35, color=(1.2, .8, .55)); casaco(c, pano((.17, .27, .46), 'Fabric061'), 1.93, .011, curto=True)
    mochila_nas_costas(c, (.13, .19, .33)); base(c, (.12, -.17, 8), (.12, .13, 25), .02); c.coluna(3); c.cabeca(2)
    e = (c.p('eye.L') + c.p('eye.R')) / 2; p = e + V(0, -.105, -.045); c.poe(frame(p, X, Y, Z), camera())
    for s, g in (('R', -1), ('L', 1)): c.mao(s, p + V(g * .115, .035, -.075), unit(V(-g * .40, -.42, .75)), unit(V(-g * .9, .1, .1)), (30, 42, 28), 20, cotovelo=V(g * .55, -.05, -1))
    grava(c.pronto(), 'jornalista', out, altura=.92)

@receita
def policial(out):
    c = Corpo('middleage_caucasian_male', idade=.55, musculo=.75, peso=.6, altura=.65)
    n = pano((.10, .13, .24)); olhos(c); c.veste('short04', 'hair'); camisa(c, n, .62, .011, gola=.075); calca(c, pano((.08, .10, .18)), .011); bota(c, couro((.08, .08, .09))); colete(c, pano((.07, .09, .15)), leve=True); quepe(c, dict(color=(.08, .10, .20)))
    base(c, (.15, -.17, 14), (.17, .13, 25), .02); c.coluna(3); c.cabeca(4, 4)
    d = unit(V(.80, -.42, -.40)); up = unit(V(.40, .0, .90) - d * (V(.40, 0, .90) @ d)); g = c.p('spine03') + V(-.14, -.27, .02); g = c.poe_arma(espingarda(), g, d, up, .016, .0215)
    cinto(c, couro((.07, .07, .08)), fivela=ACO); coldre(c)
    grava(c.pronto(), 'policial', out, altura=.98)

@receita
def estudante(out):
    c = Corpo('young_caucasian_male', idade=.42, musculo=.45, peso=.45, altura=.5)
    olhos(c); c.veste('short01', 'hair', color=(1.5, 1.05, .8), lift=.02); m = pano((.36, .09, .12)); c.veste('male_casualsuit04', gain=.95); c.veste('shoes05'); casaco(c, m, 1.93, .012, curto=True); capuz_caido(c, m)
    mochila_nas_costas(c, (.15, .16, .20)); base(c, (.11, -.18, 10), (.12, .13, 22), .015); c.coluna(5); c.cabeca(12)
    c.mao('R', c.alcance('R', .04, .60, -.44), unit(V(.28, -.85, .32)), V(.35, .35, .85), (3, 9, 12), 16); P = c.palma('R')
    c.poe(P, caixa((.004, .030, .008), (.078, .155, .010), dict(color=(.08, .08, .09)), .2), caixa((.004, .030, .0136), (.068, .140, .002), dict(color=(.70, .88, 1), luz=1), .1))
    c.mao('L', c.alcance('L', .22, .10, -.92), V(.05, -.25, -1), V(-.9, .1, 0), (18, 24, 18), 10); cinto_mochila = None
    grava(c.pronto(), 'estudante', out, altura=.95, brilho=1.4)


# ------------------------------------------------------------ Horror: ameaças

@receita
def cultista(out):
    c = Corpo('old_caucasian_male', idade=.7, musculo=.5, altura=.7, tom=dict(gray=.7))
    v = dict(gray=1, gain=.62); c.veste('donitz_monk_robe', **v); c.veste('donitz_monk_robe_hood', **v); bota(c, couro((.07, .07, .08))); c.hide |= c_braco(c, 0, 1.8)(c.full) > .05; mascara_caveira(c)
    base(c, (.11, -.13, 10), (.12, .10, 20), .01); c.coluna(8); c.cabeca(-8)
    M = c.segura('R', c.alcance('R', .34, .38, -.66), V(-.08, -.70, -.68), V(.9, -.1, 0), .012); c.poe(M, adaga(.34, dict(color=(.66, .52, .52), det='Rust004', k=.4), OURO))
    c.mao('L', c.alcance('L', .32, .20, -.80), V(0, -.4, -.9), V(-.9, .1, 0), (22, 30, 22), 12); cinto(c, dict(color=(.55, .40, .18)), larg=.03, fivela=None); colar(c)
    c.manto(c.p('spine04')[2] - .02, .03, pano((.085, .08, .09)), folga=.014, abre=.20, dobras=(.014, 9), rasgo=.05, name='tunica')
    grava(c.pronto(), 'cultista', out, altura=1.02)

@receita
def possuido(out):
    c = Corpo('young_caucasian_female', sexo=0, idade=.45, musculo=.35, peso=.3, altura=.45, busto=.35, tom=dict(gray=.75, gain=.95, color=(.92, .97, 1.02)), alvos=BRAVO)
    olhos(c, 'ice', gain=1.5, gray=1); c.veste('long01', 'hair', gray=.8, gain=.42); p = pano((.62, .66, .74), 'Fabric030', 1.0, suja=.35); calca(c, p, .013, 1.85); camisa(c, p, 1.85, .017, -.17, gola=.10)
    base(c, (.14, -.18, 0), (.15, .13, 25), .05); c.coluna(20, 6); c.cabeca(-14, 0, 14); c.gira('jaw', rot(X, 18))
    c.mao('R', c.alcance('R', .48, .66, -.08), V(-.25, -.9, .15), V(.2, -.35, -.8), (4, 26, 22), 0, abre=9); c.mao('L', c.alcance('L', .55, .55, .02), V(.35, -.85, .2), V(-.2, -.35, -.8), (4, 26, 22), 0, abre=9)
    grava(c.pronto(), 'possuido', out, altura=.88)

@receita
def morto_vivo(out):
    c = Corpo('sohh_female_zombie_skin', idade=.7, musculo=.45, peso=.3, altura=.6, tom=dict(gray=.55, gain=.85, color=(1.0, .98, .82), suja=.6), alvos={'head-fat-decr': 1})
    olhos(c, 'ice', gain=1.2); c.veste('toigo_male_suit_3', gray=.75, gain=.85, suja=.7, sangue=.45); c.veste('shoes03', suja=.5)
    base(c, (.09, -.22, -4), (.13, .18, 40), .03); c.coluna(14, -8); c.cabeca(-6, 0, -16); c.gira('jaw', rot(X, 12))
    c.mao('R', c.alcance('R', .30, .34, -.80), V(.1, -.45, -.85), V(.7, .3, -.3), (16, 30, 26), 8, abre=6); c.mao('L', c.alcance('L', .32, .48, -.66), V(-.1, -.75, -.6), V(-.5, .2, -.7), (16, 30, 26), 8, abre=6)
    grava(c.pronto(), 'morto-vivo', out, altura=.97)

@receita
def espectro(out):
    f = dict(gray=1, gain=1.1, lift=.10, color=(.62, .90, 1.08)); c = Corpo('young_caucasian_female', sexo=0, musculo=.4, peso=.3, altura=.7, tom=f)
    olhos(c, 'ice', gray=1, gain=2, color=(.7, 1, 1.2)); c.veste('long01', 'hair', gray=1, gain=1.6, lift=.22, color=(.6, .95, 1.2)); g = dict(color=(.62, .86, 1.0), det='Fabric066', k=.6, rep=5, fim=(.35, .66, .95)); camisa(c, g, 1.6, .010, gola=.12)
    c.coluna(-4); c.cabeca(10); c.gira('upperleg01.L', rot(X, 14)); c.gira('upperleg01.R', rot(X, 20)); c.gira('lowerleg01.R', rot(X, 14))
    for s, x in (('R', -1), ('L', 1)): c.mao(s, c.alcance(s, .62, .38, -.36), V(x * .45, -.6, -.35), V(-x * .2, -.3, -.8), (8, 16, 14), 4, abre=6)
    c.hide |= c.weight(c.full, 'lowerleg', 'foot', 'toe') > .5; mangas(c, g, None, .13, rasgo=True)
    c.manto(c.p('spine04')[2], -.02, g, folga=.012, abre=.10, dobras=(.022, 7), rasgo=.30, nz=26, name='tunica', ondula=.26, afina=.55); saiote(c, dict(g, color=(.72, .92, 1)), .50, z=.12, rasgo=.34, nz=16, na=72, abre=.05, folga=.020, ondula=.10, name='nevoa', semente=5)
    grava(c.pronto(), 'espectro', out, altura=1.0, flutua=.10, opaco=.72, centro='meio')

@receita
def sombra(out):
    k = dict(color=(.045, .045, .055)); c = Corpo('old_caucasian_male', idade=.8, musculo=.45, peso=0, altura=1, proporcao=.9, tom=dict(gray=1, gain=.16), alvos={'lr-hand-fingers-length-incr': 1, 'measure-lowerarm-length-incr': 1, 'measure-upperarm-length-incr': 1, 'head-scale-vert-incr': .8, 'head-fat-decr': 1})
    c.body.looks[1].update(gain=.16); mascara_caveira(c, (.62, .64, .66), .85); c.coluna(12); c.cabeca(4)
    for s, x in (('R', -1), ('L', 1)): c.mao(s, c.alcance(s, .44, .34, -.74), V(x * .1, -.5, -.85), V(-x * .6, .2, -.5), (10, 26, 26), 6, abre=8); garras(c, s, k)
    c.gira('upperleg01.L', rot(X, 8)); c.gira('upperleg01.R', rot(X, -4)); c.hide |= c.weight(c.full, 'lowerleg', 'foot', 'toe') > .5
    p = pano((.06, .06, .072), k=1.2); camisa(c, p, 1.9, .010, gola=.05); c.manto(c.p('spine03')[2], 0, p, folga=.012, abre=-.02, dobras=(.022, 6), rasgo=.34, nz=26, name='tunica', aperta=.25, ondula=.20, afina=.80); saiote(c, p, .55, z=.14, rasgo=.36, nz=16, na=72, abre=.0, folga=.016, ondula=.08, name='nevoa', semente=5); c.manto(c.p('neck01')[2] - .02, c.p('spine04')[2] - .05, p, folga=.014, abre=.02, dobras=(.012, 7), rasgo=.34, nz=16, gola=.8, name='capa', sem=('lowerarm', 'wrist', 'finger', 'metacarpal'), semente=8)
    grava(c.pronto(), 'sombra', out, altura=1.15, opaco=.9, centro='meio')

# ------------------------------------------------------------ Criaturas

@receita
def esqueleto(out):
    c, de = esqueleto_humano(); b = c.body; v = b.v; q = ruido(v, 40, 2); fundo = np.clip((q - .35) * 2, 0, 1)
    b.cor = np.clip(mistura((.80, .74, .58), (.42, .31, .19), fundo * .55), 0, .8); buraco = (v[:, 2] > 1.60) & (v[:, 1] > -.062) & (v[:, 1] < -.01) & (abs(v[:, 0]) > .010) & (abs(v[:, 0]) < .055) & (normals(v, b.t)[:, 1] < -.2); b.cor[buraco] *= .25
    grao(b, .22, 'carne', .7, 2, 2, 256); b.ang = 75
    e = couro((.33, .18, .11)); base(c, (.10, -.24, 8), (.15, .17, 35), .05); c.coluna(16, 0, 6); c.cabeca(-8, -4); c.gira('jaw', rot(X, 10))
    M = c.segura('R', c.alcance('R', .42, .30, -.70), V(-.30, -.66, -.62), V(.9, -.1, 0), .013); c.poe(M, espada(.72, .058, FERRUGEM, FERRO, COURO, .013, serra=.007))
    m = c.segura('L', c.alcance('L', .30, .42, -.52), V(-.2, -.2, 1), V(-.6, .8, 0), .012, cotovelo=V(1, .3, -.7)); c.poe(m, alca_escudo())
    F = frame(m[:3, 3] + V(.045, -.062, 0), unit(V(.55, -1, 0)), unit(V(1, .55, 0)), Z); c.poe(F, escudo_redondo(dict(color=(.40, .22, .15), det='Wood026', k=1, rep=1, px=256), .235, FERRUGEM))
    ombreira(c, e, FERRUGEM, .62, 2); saiote(c, pano((.34, .17, .11), suja=.5), .30, rasgo=.12, z=.12); cinto(c, couro((.22, .13, .08)), fivela=FERRUGEM)
    grava(c.pronto(), 'esqueleto', out, altura=.95, tris=8600)

@receita
def lobo(out):
    c, t = lobo_corpo((.36, .35, .34), (.58, .56, .53), (.80, .78, .73), (.80, .78, .74), (.16, .15, .15), (.80, .56, .10), pelo=780, comp=.34)
    lobo_pose(c, ((-.45, 0), (.22, .10), (.30, 0), (-.40, 0)), (12, -8), 20, (-9, 5), .10)
    grava(c.pronto(), 'lobo', out, comprimento=1.05, centro='meio', tris=9000)

@receita
def cao_sombrio(out):
    c, t = lobo_corpo((.055, .052, .06), (.075, .07, .08), (.10, .095, .105), (.09, .08, .09), (.03, .03, .035), (.9, .1, .05), luz=(1, .10, .04), pelo=700, comp=.46, semente=5)
    lobo_pose(c, ((-.50, 0), (.25, .10), (.32, 0), (-.42, 0)), (14, 6), 24, (-5, -6), .16, 24); p = pano((.05, .048, .055), 'nada'); rng = np.random.default_rng(4); v = c.posa(c.body); k = np.unique(c.body.t); k = k[(v[k][:, 1] > -.4) & (v[k][:, 2] > 1.2)]
    for i in [rng.choice(q) for q in np.array_split(k[np.argsort(v[k][:, 1])], 13)]:
        L = rng.uniform(.7, 1.3); u = np.linspace(0, 1, 11); h = rng.uniform(0, 6); c.props.append(tubo([v[i] * [.8, 1, 1] + V(.30 * math.sin(5 * a + h) * a, L * .75 * a + .16 * math.sin(7 * a + h) * a, L * .60 * a + .10 * math.sin(6 * a + 2 * h) * a - .05) for a in u], .15 * (1 - u) ** .8 * rng.uniform(.6, 1.1) + .002, p, 5, name='fumaca'))
    grava(c.pronto(), 'cao-sombrio', out, comprimento=1.15, centro='meio', brilho=2.2, tris=9000)

@receita
def aranha_gigante(out):
    P = aranha_partes(); P.append(cerdas(P, 420, .05, (.20, .16, .15)))
    grava(P, 'aranha-gigante', out, largura=1.15, centro='meio', brilho=.8)

def cor_dragao(v, t, n, costas, barriga, chifre, asa=None):
    N = normals(v, t); C = mistura(costas, tuple(x * .55 for x in costas), (ruido(v, 1.1, 2) - .45) * 2); cor = lambda m, c: C.__setitem__(m, c)
    corpo = abs(v[:, 0]) < 3.2; frente = corpo & (N[:, 2] < -.55) & (abs(v[:, 0]) < 1.9) & (v[:, 1] > 1.5) & (v[:, 2] > -10.5); peito = corpo & (N[:, 1] < -.5) & (abs(v[:, 0]) < 1.7) & (v[:, 1] > 3) & (v[:, 1] < 9) & (v[:, 2] > -9); s = .5 + .5 * np.sign(np.sin(v[:, 1] * 4.5 + v[:, 2] * 1.5))
    k = frente | peito; C[k] = (np.array(barriga) * (.75 + .25 * s)[:, None])[k]
    return C, N

@receita
def dragao_jovem(out):
    v, t, n = dragao_malha(); C, N = cor_dragao(v, t, n, (.62, .10, .06), (.78, .54, .24), (.75, .66, .48)); osso, chifre = (.44, .06, .045), (.74, .64, .46)
    cab = v[:, 1] < 2.6; C[cab & (v[:, 2] > 1.75)] = chifre; C[(v[:, 2] < -13.0) & (N[:, 1] < -.35)] = (.16, .12, .10); C[np.isin(n, [242])] = (.8, .62, .08)
    # As asas da malha de origem saem: as novas são modeladas em asa_dragao.
    fora = (abs(v[:, 0]) > 2.7) & (v[:, 1] > 4.8) & (v[:, 1] < 18.5) & (v[:, 2] > -3.3); t = t[~fora[t].any(1)]
    # Dragão jovem: cabeça maior. O rabo faz a curva.
    k = np.clip((4.2 - v[:, 1]) / 2.6, 0, 1); w = v + (v - [0, 3.4, .2]) * (.24 * k * k * (3 - 2 * k))[:, None]
    r = w[:, 1] - 19; raio = 11.; m = r > 0; ang = r[m] / raio; x = w[m, 0].copy(); w[m, 0] = raio * (1 - np.cos(ang)) + x * np.cos(ang); w[m, 1] = 19 + raio * np.sin(ang) - x * np.sin(ang)
    c = Bicho(w, t, np.ones((len(v), 1)), {'x': (V(0, 0, 0), Z, None)}, dict(color=CINZA)); b = c.body; b.cor = np.clip(C, 0, .8); grao(b, 5.0, 'escamas', .55, 4, 1, 512); b.ang = 75; b.detail = np.clip(1 - (v[:, 1] - 2) / 2, 0, 1)
    for s in (-1, 1): c.props += asa_dragao(s, osso, (.74, .30, .13), (.42, .09, .05), chifre)
    # Crista ao longo da espinha e ponta de lança no rabo.
    fim = v[:, 1].max(); esp = []
    for y in np.linspace(3.4, fim - 1.2, 30):
        q = np.nonzero((abs(v[:, 1] - y) < .7) & (abs(v[:, 0]) < .8) & (N[:, 2] > .3))[0]
        if len(q): esp.append((y, w[q[v[q][:, 2].argmax()]]))
    P = np.array([p for _, p in esp]); T = np.gradient(P, axis=0)
    for (y, p), d in zip(esp, T):
        d = unit(d); h = 1.55 * (1 - .75 * abs(y - 9) / 25); up = unit(Z - d * d[2]); c.props.append(tubo([p - up * .5, p + up * h * .35 + d * h * .10, p + up * h * .75 + d * h * .40, p + up * h + d * h * .85], [h * .46, h * .32, h * .16, .02], dict(color=(.30, .055, .045)), 6, name='crista', achata=.45))
    q = v[:, 1] > fim - .5; p = w[q].mean(0); d = unit(p - w[(v[:, 1] > fim - 3) & (v[:, 1] < fim - 2)].mean(0)); sd = unit(np.cross(d, Z)); up = np.cross(sd, d); lan = [(-1.6, .42, .42), (-.5, .55, .42), (.1, .95, .36), (-.45, 1.85, .10), (.9, 1.25, .30), (2.1, .62, .20), (3.3, .02, .02)]
    G = np.array([[p + d * a + sd * l * math.cos(q) + up * e * math.sin(q) for q in np.linspace(0, 2 * math.pi, 10, endpoint=False)] for a, l, e in lan]); c.props.append(grade(G, dict(color=(.36, .06, .05)), True, 'ponta', 40))
    grava(c.pronto(), 'dragao-jovem', out, largura=1.5, centro='meio', tris=9200)

@receita
def kobold(out):
    c = Corpo('young_caucasian_male', musculo=.35, peso=.1, altura=.02, proporcao=.2, alvos={'lr-hand-scale-incr': 1, 'lr-hand-fingers-length-incr': .6, 'lr-foot-scale-incr': 1})
    verde, escuro, claro = (.36, .40, .17), (.20, .24, .10), (.62, .58, .34); b = c.body; v = b.v; N = normals(v, b.t); b.cor = mistura(escuro, verde, ruido(v, 14, 2) * 1.6); k = (N[:, 1] < -.35) & (abs(v[:, 0]) < .13) & (v[:, 2] > c.H['upperleg01.L'][2] * .85); b.cor[k] = mistura(claro, tuple(x * .75 for x in claro), .5 + .5 * np.sin(v[:, 2] * 190))[k]; grao(b, .20, 'escamas', .7, 3, 2, 512); c.hide |= c.weight(c.full, 'neck02', 'neck03', 'head', under='head') > .4
    e = couro((.38, .24, .14)); peitoral(c, e, .12, .86, folga=.012, incha=.002, gola=.15); bracadeira(c, couro((.28, .17, .10)), lo=1.4); ombreira(c, e, couro((.2, .12, .07)), .9, 2)
    base(c, (.17, -.20, 25), (.20, .14, 40), .08); c.coluna(30, 0, -6)
    M = c.segura('R', c.alcance('R', .28, .52, -.42), unit(V(.16, -.78, -.58)), V(.6, .5, -.6), .0125); c.poe(M, lanca(-.62, .55, .0125)); c.mao('L', c.alcance('L', .42, .36, -.62), V(-.05, -.8, -.5), V(-.4, .1, -.8), (28, 36, 30), 14, abre=6)
    for s in 'RL': garras(c, s, dict(color=(.16, .13, .10)))
    D, t, n = dragao_malha(); C, ND = cor_dragao(D, t, n, verde, claro, None); C[D[:, 2] > 1.75] = (.60, .54, .40); C[np.isin(n, [242])] = (.80, .55, .08); inf = (D[:, 2] < .1); C[inf & (D[:, 1] < 3)] = claro; h = t[(D[t][..., 1] < 2.5).all(1) & (abs(D[t][..., 0]) < 4).all(1)]
    esc = .047; p0 = c.p('neck02') + V(0, -.055, .045); F = frame(p0, X, rot(X, 8) @ Y, rot(X, 8) @ Z); q = Part(D * esc, h, np.zeros((len(h), 3, 2)), dict(color=CINZA), None, 60, 1, 'cabeca'); q.cor = np.clip(C, 0, .8); grao(q, .16, 'escamas', .6, 3, 1, 256); c.poe(F, q)
    nk = tubo([c.p('spine01') + V(0, .01, -.03), c.p('neck01') + V(0, -.005, .01), move(F, V(0, 3.1, -.35) * esc), move(F, V(0, 1.4, .1) * esc)], [.075, .060, .050, .045], None, 14, name='pescoco'); nk.cor = np.tile(verde, (len(nk.v), 1)); c.props.append(grao(nk, .20, 'escamas', .7, 3, 2, 256))
    a = c.p('spine05') + V(0, .045, -.05); u = np.linspace(0, 1, 16); R = [a + V(.10 * math.sin(3.2 * x) * x, .52 * x - .10 * x ** 3, -.30 * x + .72 * x ** 2.4) for x in u]; r = .056 * (1 - u) ** .75 + .004; tl = tubo(R, r, None, 10, name='rabo'); tl.cor = np.tile(verde, (len(tl.v), 1)) * .95; c.props.append(grao(tl, .20, 'escamas', .7, 3, 2, 256))
    for i in range(1, 14): c.props.append(tubo([R[i] - Z * .01, R[i] + V(0, -.012, 0) + unit(V(0, -.5, 1) if i > 9 else V(0, .2, 1)) * (r[i] + .022)], [.014, .001], dict(color=(.22, .16, .09)), 4, name='crista'))
    saiote(c, couro((.27, .17, .10)), .24, rasgo=.06); cinto(c, fivela=FERRO)
    grava(c.pronto(), 'kobold', out, altura=.72, tris=7800)

@receita
def aberracao(out):
    c = Corpo('sohh_female_zombie_skin', sexo=1, idade=.6, musculo=1, peso=.45, altura=.7, proporcao=.5, tom=dict(gray=.45, gain=.92, color=(1.12, .74, .68), sangue=.55), alvos=FORTE | {'head-fat-decr': 1, 'lr-hand-scale-incr': 1, 'lr-hand-fingers-length-incr': 1, 'torso-scale-depth-incr': .6})
    olhos(c, 'ice', gain=1.3); base(c, (.24, -.18, 25), (.26, .16, 40), .12); c.coluna(20); c.cabeca(-14, 0, 6); c.gira('jaw', rot(X, 26)); D0 = c.D.copy()
    # Braços a mais: cópias do braço posadas de outro jeito, nascendo de dentro do corpo.
    arm = lambda s: (c.weight(c.full, 'upperarm', 'lowerarm', 'wrist', side=s) > .5)
    def extra(s, onde, alvo, dedos, palma, tam, curva=(14, 26, 22), cot=None):
        c.D = D0.copy(); o = c.p('upperarm01.' + s); c.mao(s, o + np.array(alvo) * .56, dedos, palma, curva, 8, cotovelo=cot, abre=7); m = arm(s); f = c.full; k = m[f.t].all(1); q = Part((c.posa(f) - o) * tam + onde, f.t[k], f.uv[k], dict(c.body.looks[0], px=256), None, 60, .55, 'braco'); 
        q.detail = c.weight(f, 'wrist', side=s); c.props.append(q); bd = c.posa(f); r = .075 * tam; c.props.append(limpa(bola(onde, (r, r, r), carne, 12, 9)))
    carne = dict(color=(.56, .27, .25), det='carne', k=.9, rep=2); P = c.p('spine02'); S = c.p('spine01')
    extra('R', S + V(-.10, .10, .05), (-.50, .05, .80), V(-.35, -.35, .8), V(.3, -.8, -.2), .92, cot=V(-1, .6, -.3)); extra('L', S + V(.10, .10, .05), (.46, -.05, .84), V(.35, -.45, .8), V(-.3, -.8, -.2), .92, cot=V(1, .6, -.3))
    extra('L', P + V(.13, .02, -.06), (.70, -.45, -.25), V(.4, -.8, -.4), V(-.5, -.2, -.8), .74, cot=V(.6, .5, .8)); extra('L', P + V(.10, .02, -.20), (.60, -.35, -.62), V(.2, -.6, -.8), V(-.8, -.2, .1), .62, cot=V(1, .4, .3)); extra('R', P + V(-.12, .03, -.18), (-.64, -.40, -.52), V(-.2, -.7, -.7), V(.8, -.2, 0), .66, cot=V(-1, .4, .3))
    c.D = D0; c.mao('R', c.alcance('R', .62, .36, -.62), V(-.15, -.55, -.8), V(.8, .1, -.3), (12, 30, 26), 8, abre=8); c.mao('L', c.alcance('L', .60, .40, -.60), V(.15, -.6, -.75), V(-.8, .1, -.3), (12, 30, 26), 8, abre=8)
    # Caixa torácica aberta: costelas por cima da carne.
    b = c.full; v = c.posa(b); tr = c.weight(b, *c.ARM[1:]) < .3; T = BVHTree.FromPolygons(v.tolist(), b.t[tr[b.t].all(1)].tolist()); osso = dict(color=(.80, .70, .52), det='carne', k=.5); esp = c.p('spine02'); ax = unit(c.p('spine01') - c.p('spine03')); fr = unit(np.cross(X, ax)); fr = fr if fr[1] < 0 else -fr
    def pele(ang, h, f=.004):
        o = esp + ax * h; d = X * math.sin(ang) + fr * math.cos(ang); q = T.ray_cast(Vector(o + d * .6), Vector(-d), .6); return np.array(q[0]) + d * f if q[0] is not None else o + d * .14
    c.props.append(tubo([pele(0, h, .006) for h in np.linspace(-.02, .13, 6)], [.012, .015, .016, .017, .019, .014], osso, 8, achata=.6))
    for i, h in enumerate(np.linspace(-.075, .115, 6)):
        for s in (-1, 1): a = np.linspace(.10 if i > 1 else .32, 1.25, 8); c.props.append(tubo([pele(s * x, h + .030 - .045 * abs(x - .45), .003) for x in a], .0105 * np.sin(np.linspace(.6, 2.7, 8)), osso, 6))
    grava(c.pronto(), 'aberracao', out, altura=1.15, tris=9000)

if __name__ == '__main__':
    a = sys.argv[1:]
    for k in a[1:] or list(R): R[k](a[0])
