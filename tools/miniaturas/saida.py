"""Junta as peças de uma miniatura numa malha só, com uma textura, e grava o GLB."""
import bpy, os, math
import numpy as np
from mathutils import Vector
from mathutils.bvhtree import BVHTree
from mathutils.kdtree import KDTree
from corpo import PACKS, Part, normals

MARGEM = 3  # pixels repetidos em volta de cada pedaço da textura, para a cor do vizinho não vazar
CINZA = (.8, .8, .8)  # base das peças pintadas por vértice (Part.cor): a textura só leva o grão


def load(path, size=None, box=None):
    im = bpy.data.images.load(path); w, h = im.size
    a = np.empty(w * h * 4, np.float32); im.pixels.foreach_get(a); a = a.reshape(h, w, 4); bpy.data.images.remove(im)
    if box is not None:
        x0, y0, x1, y1 = box
        a = a[int(y0 * h):max(int(math.ceil(y1 * h)), int(y0 * h) + 2), int(x0 * w):max(int(math.ceil(x1 * w)), int(x0 * w) + 2)]
    return resize(a, size) if size else a


def resize(a, s):
    """Reduz por média de área (ou repete o vizinho, ao ampliar)."""
    for ax in (0, 1):
        n = a.shape[ax]
        if n > s:
            e = (np.arange(s + 1) * n / s).astype(int); a = np.add.reduceat(a, e[:-1], axis=ax) / np.diff(e).reshape([-1 if k == ax else 1 for k in range(3)])
        elif n < s:
            x = (np.arange(s) + .5) * n / s - .5; i = np.clip(np.floor(x).astype(int), 0, n - 1); j = np.clip(i + 1, 0, n - 1); f = np.clip(x - i, 0, 1).reshape([-1 if k == ax else 1 for k in range(3)]).astype(np.float32)
            a = np.take(a, i, ax) * (1 - f) + np.take(a, j, ax) * f
    return a.astype(np.float32)


def detail(name, size, rep, k):
    """Grão de um material (couro, pano, metal...), em volta de 1: a cor é da receita."""
    if name in ('escamas', 'carne', 'pelo', 'nada'):
        g = PROC[name](size, rep)
    else:
        s = max(8, size // rep); a = load(os.path.join(PACKS, 'tex', f'{name}_1K-JPG_Color.jpg'), s)[..., :3]
        g = np.tile(a.mean(-1), (rep, rep)); g = np.pad(g, ((0, size - g.shape[0]), (0, size - g.shape[1])), 'wrap')
    g = g / max(g.mean(), 1e-3)
    return np.clip(1 + (g - 1) * k, .25, 2)


def noise(size, cells, seed=0, octaves=4):
    rng = np.random.default_rng(seed); out = np.zeros((size, size), np.float32)
    for o in range(octaves):
        n = min(cells * 2 ** o, size); r = rng.random((n, n, 1)).astype(np.float32); r = np.pad(r, ((0, 1), (0, 1), (0, 0)), 'wrap')
        out += resize(r, size)[..., 0] / 2 ** o
    return out / out.mean()


def scales(size, rep):
    n = rep * 8; y, x = np.mgrid[0:size, 0:size] * n / size
    best = np.zeros((size, size))
    for dy in (0, 1, 2):
        row = np.floor(y) - dy + 1; cx = np.floor(x - (row % 2) * .5) + .5 + (row % 2) * .5
        d = np.hypot(x - cx, (y - row) * .8); k = d < .72
        best = np.where(k & (best == 0), 1.15 - d * .8, best)
    return np.where(best == 0, .5, best) * noise(size, 6, 3) ** .4


PROC = dict(escamas=scales, carne=lambda s, r: noise(s, 5 * r, 2, 5) ** 1.3, nada=lambda s, r: np.ones((s, s)),
            pelo=lambda s, r: resize(np.random.default_rng(4).random((max(8, s // 14), s, 1)).astype(np.float32), s)[..., 0] * .8 + noise(s, 8, 5) * .6)


def pixels(l, size, box):
    if l.get('img'):
        a = load(l['img'], size, box).copy()
        if 'png' not in l['img'].lower() or not l.get('alfa'): a[..., 3] = 1
    else:
        a = np.ones((size, size, 4), np.float32); a[..., :3] = l['color']
        if l.get('fim'):  # degradê vertical (v = 0 embaixo)
            t = np.linspace(0, 1, size)[:, None, None]; a[..., :3] = np.array(l['fim']) * (1 - t) + np.array(l['color']) * t
        if l.get('pinta'): a[..., :3] = l['pinta'](a[..., :3].copy())
        a[..., :3] *= detail(l.get('det', 'nada'), size, l.get('rep', 3), l.get('k', 1))[..., None]
    if l.get('img'):
        c = a[..., :3]
        if l.get('gray'): c = c * (1 - l['gray']) + (c @ np.array([.3, .59, .11], np.float32))[..., None] * l['gray']
        if l.get('contraste'): m = c[a[..., 3] > .5].mean(0) if (a[..., 3] > .5).any() else .5; c = m + (c - m) * l['contraste']
        c = c * l.get('gain', 1) * np.array(l.get('color', (1, 1, 1)), np.float32) + l.get('lift', 0)
        if l.get('suja'): c = c * (1 - l['suja'] * np.clip(noise(size, 7, 9)[..., None] - .85, 0, 1) * 2)
        if l.get('sangue'):
            m = np.clip((noise(size, 9, 21)[..., None] - 1.12) * 6, 0, 1) * l['sangue']; c = c * (1 - m) + np.array([.32, .03, .03]) * m
        a[..., :3] = c
    # Clareia e dessatura um pouco: a luz da vista 3D escurece e satura.
    c = .02 + .98 * np.clip(a[..., :3], 0, 1) ** .84; m = (c @ np.array([.3, .59, .11], np.float32))[..., None]; a[..., :3] = m + (c - m) * .90
    return np.clip(a, 0, 1)


def pack(sizes, side):
    """Encaixa quadrados de lado potência de 2; devolve as posições, ou None se não couber."""
    free = [(0, 0, side)]; pos = [None] * len(sizes)
    for i in sorted(range(len(sizes)), key=lambda i: -sizes[i]):
        free.sort(key=lambda f: f[2]); f = next((f for f in free if f[2] >= sizes[i]), None)
        if not f: return None
        free.remove(f); x, y, s = f
        while s > sizes[i]:
            s //= 2; free += [(x + s, y, s), (x, y + s, s), (x + s, y + s, s)]
        pos[i] = (x, y)
    return pos


def thin(p, tris):
    """Simplifica uma peça, poupando rosto e mãos."""
    if len(p.t) <= tris: return p
    me = bpy.data.meshes.new('p'); me.from_pydata(p.v.tolist(), [], p.t.tolist())
    if len(me.polygons) != len(p.t): raise ValueError(p.name)
    me.uv_layers.new(name='u').data.foreach_set('uv', p.uv.ravel()); me.polygons.foreach_set('material_index', p.m)
    for _ in p.looks: me.materials.append(None)
    o = bpy.data.objects.new('p', me); bpy.context.scene.collection.objects.link(o)
    d = o.modifiers.new('d', 'DECIMATE'); d.ratio = tris / len(p.t)
    if p.detail is not None:
        g = o.vertex_groups.new(name='g')
        for i, w in enumerate(p.detail): g.add([i], 1 - .6 * float(w), 'REPLACE')
        d.vertex_group = 'g'; d.vertex_group_factor = 1
    ev = o.evaluated_get(bpy.context.evaluated_depsgraph_get()).to_mesh(); ev.calc_loop_triangles(); n = len(ev.loop_triangles)
    v = np.empty(len(ev.vertices) * 3); ev.vertices.foreach_get('co', v); t = np.empty(n * 3, np.int64); ev.loop_triangles.foreach_get('vertices', t)
    l = np.empty(n * 3, np.int64); ev.loop_triangles.foreach_get('loops', l); uv = np.empty(len(ev.loops) * 2); ev.uv_layers.active.data.foreach_get('uv', uv)
    m = np.empty(n, np.int64); ev.loop_triangles.foreach_get('material_index', m)
    q = Part(v.reshape(-1, 3), t.reshape(-1, 3), uv.reshape(-1, 2)[l].reshape(-1, 3, 2), p.looks, None, p.ang, p.keep, p.name); q.m = m
    if p.cor is not None:
        k = KDTree(len(p.v)); [k.insert(x, i) for i, x in enumerate(p.v.tolist())]; k.balance(); q.cor = p.cor[[k.find(x)[1] for x in q.v.tolist()]]
    bpy.data.objects.remove(o); bpy.data.meshes.remove(me)
    return q


def split_normals(p):
    """Normais por canto, com quina viva acima de `ang` graus."""
    if p.nor is not None: return p.nor[p.t].reshape(-1, 3)
    f = np.cross(p.v[p.t[:, 1]] - p.v[p.t[:, 0]], p.v[p.t[:, 2]] - p.v[p.t[:, 0]]); area = np.linalg.norm(f, axis=1, keepdims=True); u = f / np.maximum(area, 1e-14)
    # Vértices no mesmo ponto contam como um só (costuras).
    _, same = np.unique(np.round(p.v, 5), axis=0, return_inverse=True); same = same.ravel()
    key = same[p.t].ravel(); order = np.argsort(key, kind='stable'); starts = np.searchsorted(key[order], np.arange(key.max() + 2))
    out = np.zeros((len(key), 3)); cos = math.cos(math.radians(p.ang))
    for a, b in zip(starts[:-1], starts[1:]):
        c = order[a:b]; F = c // 3; k = (u[F] @ u[F].T) >= cos
        out[c] = k.astype(float) @ f[F]
    n = np.linalg.norm(out, axis=1, keepdims=True)
    return np.where(n > 1e-14, out / np.maximum(n, 1e-14), np.repeat(u, 3, 0))


def shade(co, tri, height, rays=40):
    """Sombra de contato (oclusão), por vértice: dá leitura de miniatura pintada."""
    uniq, inv = np.unique(np.round(co, 4), axis=0, return_inverse=True); inv = inv.ravel()
    T = inv.reshape(-1, 3); T = T[(T[:, 0] != T[:, 1]) & (T[:, 1] != T[:, 2]) & (T[:, 0] != T[:, 2])]
    n = normals(uniq, T); g = height * 2
    lo = uniq[:, 2].min() - .002
    tree = BVHTree.FromPolygons(uniq.tolist() + [(-g, -g, lo), (g, -g, lo), (g, g, lo), (-g, g, lo)], T.tolist() + [[len(uniq), len(uniq) + 1, len(uniq) + 2], [len(uniq), len(uniq) + 2, len(uniq) + 3]])
    i = np.arange(rays) + .5; phi = i * 2.399963; r = np.sqrt(i / rays); D = np.stack([r * np.cos(phi), r * np.sin(phi), np.sqrt(1 - i / rays)], 1)
    ao = np.zeros(len(uniq)); far = height * .22
    for k in range(len(uniq)):
        nn = n[k]; a = np.cross(nn, (1, 0, 0) if abs(nn[0]) < .8 else (0, 1, 0)); a /= np.linalg.norm(a) + 1e-9; b = np.cross(nn, a)
        o = Vector(uniq[k] + nn * height * .003); s = 0
        for d in D @ np.stack([a, b, nn]):
            h = tree.ray_cast(o, Vector(d), far)
            s += 1 if h[0] is None else min(1, h[3] / far) ** .7
        ao[k] = s / rays
    top = np.clip(n[:, 2], -1, 1) * .08
    return np.clip(.46 + .60 * ao + top, .3, 1.05)[inv]


def grava(parts, key, out, altura=None, comprimento=None, largura=None, gira=0, tris=7000, flutua=0, opaco=1, brilho=None, esbelto=1, centro='pes'):
    """altura/comprimento/largura: tamanho final em células (1 = lado da célula)."""
    parts = [p for p in parts if len(p.t)]
    total = sum(len(p.t) * p.keep for p in parts)
    if total > tris:
        # Peças pequenas ficam inteiras; as grandes dividem o resto.
        inteira = lambda p: len(p.t) < 260 or p.nor is not None; small = sum(len(p.t) for p in parts if inteira(p)); big = [p for p in parts if not inteira(p)]
        k = (tris - small) / sum(len(p.t) * p.keep for p in big)
        parts = [p if inteira(p) else thin(p, max(160, int(len(p.t) * p.keep * k))) for p in parts]
    looks, boxes, sizes, use = [], [], [], []
    for p in parts:
        ids = []
        for i, l in enumerate(p.looks):
            t = p.m == i
            if not t.any(): ids.append(-1); continue
            u = p.uv[t]
            if l.get('img'):
                u = u - np.floor(u.mean(1, keepdims=True)); lo, hi = np.clip(u.min((0, 1)), 0, 1), np.clip(u.max((0, 1)), 0, 1); box = (*lo, *np.maximum(hi, lo + .01))
            else: box = (0, 0, 1, 1)
            looks.append(l); boxes.append(box); ids.append(len(looks) - 1)
            flat = not l.get('img') and l.get('det', 'nada') == 'nada' and not l.get('fim') and not l.get('pinta')
            sizes.append(l.get('px', 256 if l.get('img') or l.get('pinta') else 32 if flat else 128))
        use.append(ids)
    side = 1024
    while (pos := pack(sizes, side)) is None: sizes[int(np.argmax(sizes))] //= 2
    if pack(sizes, 512): side, pos = 512, pack(sizes, 512)
    print(f'  textura {side}: ' + ' '.join(map(str, sorted(sizes, reverse=True))))
    atlas = np.zeros((side, side, 4), np.float32); atlas[..., 3] = 1
    for l, b, s, (x, y) in zip(looks, boxes, sizes, pos): atlas[y:y + s, x:x + s] = np.pad(pixels(l, s - 2 * MARGEM, b), ((MARGEM, MARGEM), (MARGEM, MARGEM), (0, 0)), 'edge')
    co, nor, uvs, tin = [], [], [], []
    for p, ids in zip(parts, use):
        co.append(p.v[p.t].reshape(-1, 3)); nor.append(split_normals(p)); u = p.uv.copy()
        for i, k in enumerate(ids):
            t = p.m == i
            if k < 0: continue
            w = u[t]
            if looks[k].get('img'): w = w - np.floor(w.mean(1, keepdims=True))
            x0, y0, x1, y1 = boxes[k]; w = (np.clip(w, 0, 1) - [x0, y0]) / [x1 - x0, y1 - y0]
            u[t] = (np.clip(w, 0, 1) * (sizes[k] - 2 * MARGEM) + MARGEM + pos[k]) / side
        uvs.append(u.reshape(-1, 2)); tin.append(np.ones((len(p.t) * 3, 3)) if p.cor is None else np.clip(p.cor[p.t].reshape(-1, 3) / CINZA[0], 0, 1) ** 2.2)
    co, nor, uv = np.concatenate(co), np.concatenate(nor), np.concatenate(uvs)
    c, s = math.cos(math.radians(gira)), math.sin(math.radians(gira)); R = np.array([[c, -s, 0], [s, c, 0], [0, 0, 1]])
    S = np.array([esbelto, esbelto, 1]); co, nor = co @ R.T * S, nor @ R.T / S; nor /= np.maximum(np.linalg.norm(nor, axis=1, keepdims=True), 1e-9)
    lo, hi = co.min(0), co.max(0)
    k = altura / (hi[2] - lo[2]) if altura else comprimento / (hi[1] - lo[1]) if comprimento else largura / (hi[0] - lo[0])
    feet = co[co[:, 2] < lo[2] + (hi[2] - lo[2]) * .1] if centro == 'pes' else co
    m = (feet.min(0) + feet.max(0)) / 2; co = (co - np.array([m[0], m[1], lo[2]])) * k
    col = shade(co, None, co[:, 2].max())
    co[:, 2] += flutua
    bpy.ops.wm.read_factory_settings(use_empty=True)
    im = bpy.data.images.new('atlas', side, side, alpha=opaco < 1 or bool((atlas[..., 3] < .9).any())); im.pixels.foreach_set(atlas.ravel()); im.update(); im.file_format = 'PNG'; im.pack()
    me = bpy.data.meshes.new(key); n = len(co)
    me.vertices.add(n); me.vertices.foreach_set('co', co.ravel()); me.loops.add(n); me.loops.foreach_set('vertex_index', np.arange(n))
    me.polygons.add(n // 3); me.polygons.foreach_set('loop_start', np.arange(0, n, 3)); me.uv_layers.new(name='UVMap').data.foreach_set('uv', uv.ravel())
    ca = me.color_attributes.new('Col', 'FLOAT_COLOR', 'CORNER'); ca.data.foreach_set('color', np.column_stack([col[:, None] * np.concatenate(tin), np.ones(n)]).ravel().astype(np.float32))
    me.update(); me.color_attributes.active_color = me.color_attributes['Col']; me.normals_split_custom_set(nor.tolist())
    mat = bpy.data.materials.new('mini'); mat.use_nodes = True; mat.use_backface_culling = False
    N, L = mat.node_tree.nodes, mat.node_tree.links; b = next(x for x in N if x.type == 'BSDF_PRINCIPLED'); b.inputs['Roughness'].default_value = .72
    t = N.new('ShaderNodeTexImage'); t.image = im
    vc = N.new('ShaderNodeVertexColor'); vc.layer_name = 'Col'; mx = N.new('ShaderNodeMix'); mx.data_type = 'RGBA'; mx.blend_type = 'MULTIPLY'; mx.inputs[0].default_value = 1
    L.new(t.outputs['Color'], mx.inputs[6]); L.new(vc.outputs['Color'], mx.inputs[7]); L.new(mx.outputs[2], b.inputs['Base Color'])
    if brilho is not None:  # olhos, chamas, magia: brilham no escuro
        em = N.new('ShaderNodeTexImage'); g = np.zeros_like(atlas); g[..., 3] = 1
        for l, s, (x, y) in zip(looks, sizes, pos):
            if l.get('luz'): g[y:y + s, x:x + s, :3] = atlas[y:y + s, x:x + s, :3]
        e = bpy.data.images.new('luz', side // 4, side // 4); e.pixels.foreach_set(resize(g, side // 4).ravel()); e.update(); e.file_format = 'PNG'; e.pack()
        em.image = e; L.new(em.outputs['Color'], b.inputs['Emission Color']); b.inputs['Emission Strength'].default_value = brilho
    if opaco < 1: b.inputs['Alpha'].default_value = opaco; mat.surface_render_method = 'BLENDED'
    elif (atlas[..., 3] < .9).any():
        r = N.new('ShaderNodeMath'); r.operation = 'ROUND'; L.new(t.outputs['Alpha'], r.inputs[0]); L.new(r.outputs[0], b.inputs['Alpha'])
    me.materials.append(mat); o = bpy.data.objects.new(key, me); bpy.context.scene.collection.objects.link(o); o.select_set(True)
    os.makedirs(out, exist_ok=True); f = os.path.join(out, key + '.glb')
    bpy.ops.export_scene.gltf(filepath=f, use_selection=True, export_animations=False, export_yup=True, export_vertex_color='ACTIVE')
    print(f'OK {key}: {n // 3} triângulos, caixa {np.round(co.max(0) - co.min(0), 2)}')
