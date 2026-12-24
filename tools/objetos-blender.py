"""Objetos feitos pelo projeto (cama, estante, balcão, lareira, poço, barraca): modelo 3D e desenho visto de cima.

    pip install bpy pillow --extra-index-url https://download.blender.org/pypi/
    python tools/objetos-blender.py /tmp/objetos            (todos)
    python tools/objetos-blender.py /tmp/objetos cama poco  (só alguns)

Para cada objeto saem `<objeto>.glb` (bruto, para `OBJETOS=/tmp/objetos node tools/modelos-3d.mjs cama ...`
reduzir e gravar em assets/modelos) e o desenho 2D em assets/objetos/realista. `cama-casal` é um modelo pronto do Poly Haven;
os demais são montados aqui, com texturas CC0 do Poly Haven.

Medidas em células do mapa. O norte do desenho (+Y no Blender) é onde fica a parede.
"""
import bpy, json, math, os, random, sys, urllib.request
import numpy as np
from mathutils import Matrix, Vector
from PIL import Image, ImageEnhance

OUT = os.path.abspath(sys.argv[1])
ONLY = sys.argv[2:]
SPRITES = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'assets', 'objetos', 'realista')
CACHE = os.path.join(OUT, 'baixados')
os.makedirs(CACHE, exist_ok=True)


def fetch(url, name):
    path = os.path.join(CACHE, name)
    if not os.path.exists(path):
        os.makedirs(os.path.dirname(path), exist_ok=True)
        req = urllib.request.Request(url, headers={'User-Agent': 'map-asset-builder'})
        with urllib.request.urlopen(req) as r, open(path, 'wb') as f:
            f.write(r.read())
    return path


def files(asset):
    with open(fetch(f'https://api.polyhaven.com/files/{asset}', f'{asset}.json')) as f:
        return json.load(f)


# ---- materiais

def material(name, texture=None, tint=(1, 1, 1), rough=.8, emit=0):
    """Textura do Poly Haven multiplicada por uma cor (ou só a cor)."""
    if name in bpy.data.materials:
        return bpy.data.materials[name]
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    n, l = m.node_tree.nodes, m.node_tree.links
    b = n['Principled BSDF']
    b.inputs['Roughness'].default_value = rough
    b.inputs['Base Color'].default_value = (*tint, 1)
    if emit:
        b.inputs['Emission Color'].default_value = (*tint, 1)
        b.inputs['Emission Strength'].default_value = emit
    if texture:
        f = files(texture)
        color = f.get('Diffuse') or f.get('diffuse') or f.get('col_01')
        path = fetch(color['1k']['jpg']['url'], f'{texture}.jpg')
        # A cor entra na própria imagem: o glTF fica simples e igual ao desenho 2D.
        painted = os.path.join(CACHE, f'{name}.png')
        a = np.asarray(Image.open(path).convert('RGB').resize((512, 512))).astype(np.float32)
        Image.fromarray(np.clip(a * np.array(tint), 0, 255).astype(np.uint8)).save(painted)
        t = n.new('ShaderNodeTexImage')
        t.image = bpy.data.images.load(painted)
        l.new(t.outputs['Color'], b.inputs['Base Color'])
        nor = n.new('ShaderNodeTexImage')
        nor.image = bpy.data.images.load(fetch(f['nor_gl']['1k']['jpg']['url'], f'{texture}_nor.jpg'))
        nor.image.colorspace_settings.name = 'Non-Color'
        nm = n.new('ShaderNodeNormalMap')
        l.new(nor.outputs['Color'], nm.inputs['Color'])
        l.new(nm.outputs['Normal'], b.inputs['Normal'])
    return m


def madeira(): return material('madeira', 'brown_planks_09', (.56, .46, .36))
def escura(): return material('madeira-escura', 'dark_wood', (.95, .72, .56))
def pedra(): return material('pedra', 'rock_wall_08', (1.0, .97, .92), .95)
def pano(name, tint): return material(name, 'rough_linen', tint, .95)


# ---- peças

RND = random.Random(1)


def add(mesh, mat, loc=(0, 0, 0), rot=(0, 0, 0), smooth=False):
    o = bpy.data.objects.new(mesh.name, mesh)
    bpy.context.collection.objects.link(o)
    o.location, o.rotation_euler = loc, rot
    if mat:
        mesh.materials.append(mat)
    for p in mesh.polygons:
        p.use_smooth = smooth
    return o


def project(o, scale=1.0, turn=False):
    """UV por projeção na direção de cada face, com um deslocamento sorteado por peça."""
    me = o.data
    uv = (me.uv_layers.active or me.uv_layers.new()).data
    du, dv = RND.random(), RND.random()
    for p in me.polygons:
        n = p.normal
        k = max(range(3), key=lambda i: abs(n[i]))
        for li in p.loop_indices:
            c = me.vertices[me.loops[li].vertex_index].co
            u, v = [(c.y, c.z), (c.x, c.z), (c.x, c.y)][k]
            if turn:
                u, v = v, u
            uv[li].uv = (u * scale + du, v * scale + dv)
    return o


def bevel(o, width, segments=2):
    m = o.modifiers.new('b', 'BEVEL')
    m.width, m.segments = width, segments
    m.limit_method = 'NONE'
    bpy.context.view_layer.objects.active = o
    bpy.ops.object.modifier_apply(modifier='b')
    return o


def box(size, loc, mat, rot=(0, 0, 0), round=.015, segments=2, scale=1.0, turn=False, smooth=False):
    x, y, z = (s / 2 for s in size)
    v = [(a, b, c) for a in (-x, x) for b in (-y, y) for c in (-z, z)]
    f = [(0, 1, 3, 2), (4, 6, 7, 5), (0, 4, 5, 1), (2, 3, 7, 6), (0, 2, 6, 4), (1, 5, 7, 3)]
    me = bpy.data.meshes.new('caixa')
    me.from_pydata(v, [], f)
    o = add(me, mat, loc, rot)
    if round:
        bevel(o, min(round, *(s * .45 for s in size)), segments)
    project(o, scale, turn)
    for p in o.data.polygons:
        p.use_smooth = smooth
    return o


def lathe(profile, loc, mat, n=20, scale=1.0, rot=(0, 0, 0)):
    """Gira um perfil [(raio, altura), ...] em volta do eixo z."""
    v, f = [], []
    for r, z in profile:
        v += [(r * math.cos(2 * math.pi * i / n), r * math.sin(2 * math.pi * i / n), z) for i in range(n)]
    for j in range(len(profile) - 1):
        f += [(j * n + i, j * n + (i + 1) % n, (j + 1) * n + (i + 1) % n, (j + 1) * n + i) for i in range(n)]
    f.append(tuple(range(n))[::-1])
    f.append(tuple((len(profile) - 1) * n + i for i in range(n)))
    me = bpy.data.meshes.new('torno')
    me.from_pydata(v, [], f)
    return project(add(me, mat, loc, rot, smooth=True), scale)


def rod(a, b, r, mat, n=12, scale=1.0):
    a, b = Vector(a), Vector(b)
    d = b - a
    o = lathe([(r, 0), (r, d.length)], a, mat, n, scale)
    o.rotation_mode = 'QUATERNION'
    o.rotation_quaternion = Vector((0, 0, 1)).rotation_difference(d)
    return o


def ball(loc, r, mat, squash=1.0):
    bpy.ops.mesh.primitive_uv_sphere_add(segments=12, ring_count=8, radius=r, location=loc)
    o = bpy.context.object
    o.scale.z = squash
    o.data.materials.append(mat)
    for p in o.data.polygons:
        p.use_smooth = True
    return project(o)


def cloth(w, d, loc, mat, height, nx=24, ny=24, scale=1.2, under=0.0):
    """Pano com volume: `height(x, y)` com x e y de -1 a 1. As bordas descem até `under`."""
    v, f = [], []
    for j in range(ny + 1):
        for i in range(nx + 1):
            x, y = 2 * i / nx - 1, 2 * j / ny - 1
            v.append((x * w / 2, y * d / 2, height(x, y)))
    for j in range(ny):
        for i in range(nx):
            a = j * (nx + 1) + i
            f.append((a, a + 1, a + nx + 2, a + nx + 1))
    rim = [i for i in range(nx + 1)] + [j * (nx + 1) + nx for j in range(1, ny + 1)] \
        + [ny * (nx + 1) + i for i in range(nx - 1, -1, -1)] + [j * (nx + 1) for j in range(ny - 1, 0, -1)]
    base = len(v)
    v += [(v[i][0], v[i][1], under) for i in rim]
    n = len(rim)
    f += [(rim[(k + 1) % n], rim[k], base + k, base + (k + 1) % n) for k in range(n)]
    me = bpy.data.meshes.new('pano')
    me.from_pydata(v, [], f)
    return project(add(me, mat, loc, smooth=True), scale)


def pillow(x, y, z, w=.72, d=.4):
    puff = lambda a, b: .012 + .11 * ((1 - a ** 4) * (1 - b ** 4)) ** .5
    return cloth(w, d, (x, y, z), pano('fronha', (1.15, .95, .7)), puff, 14, 10)


# ---- objetos

def cama():
    m = madeira()
    for x in (-.5, .5):
        for y, h in ((1.0, .78), (-1.0, .5)):
            box((.1, .1, h), (x, y, h / 2), m, scale=2)
            ball((x, y, h + .02), .06, m)
        box((.07, 2.0, .16), (x, 0, .24), m, scale=1.2, turn=True)
    box((.96, .06, .5), (0, 1.0, .46), m, scale=1.2)
    box((.96, .06, .24), (0, -1.0, .34), m, scale=1.2)
    box((.94, 1.92, .2), (0, 0, .33), pano('lencol', (1.05, .87, .63)), round=.06, segments=3, smooth=True)
    pillow(0, .72, .42)
    wrinkle = lambda x, y: .125 - .07 * abs(x) ** 9 - .03 * max(0, -y) ** 9 + .022 * math.sin(6 * x + 4 * y + math.sin(5 * y)) * math.sin(7 * y - 3 * x) + .012 * math.sin(13 * y + 5 * x)
    cloth(1.02, 1.36, (0, -.27, .37), pano('cobertor', (.5, .14, .1)), wrinkle, 40, 48, under=-.12)
    cloth(1.03, .2, (0, .4, .385), pano('dobra', (1.1, .91, .66)), lambda x, y: .1 - .07 * abs(x) ** 7 - .03 * abs(y) ** 3, ny=6, under=-.12)


def cama_casal():
    g = files('GothicBed_01')['gltf']['1k']['gltf']
    path = fetch(g['url'], 'GothicBed_01/cama.gltf')
    for name, f in g['include'].items():
        fetch(f['url'], f'GothicBed_01/{name}')
    bpy.ops.import_scene.gltf(filepath=path)
    # Colcha que assenta sobre o lençol, para a cama não ficar toda branca no mapa.
    bpy.context.view_layer.update()
    deps = bpy.context.evaluated_depsgraph_get()

    def top(a, b):
        hit, at, *_ = bpy.context.scene.ray_cast(deps, (a * .71, -.3 + b * .56, 3), (0, 0, -1))
        return (at.z if hit else .5) + .018

    cloth(1.42, 1.12, (0, -.3, 0), pano('colcha', (.13, .24, .3)), top, 48, 40, under=.3)


def estante():
    m = madeira()
    w, d, h = 1.6, .5, 1.0
    for x in (-w / 2 + .03, w / 2 - .03):
        box((.06, d, h), (x, 0, h / 2), m, scale=1.2, turn=True)
    box((w, .04, h + .08), (0, d / 2 - .02, h / 2 + .04), m, scale=1.2)
    for z in (.05, .38, .7):
        box((w - .1, d - .04, .04), (0, 0, z), m, scale=1.2)
    colors = [(.45, .09, .07), (.1, .2, .34), (.12, .28, .13), (.4, .25, .08), (.25, .1, .26), (.32, .3, .26)]
    for z, top in ((.07, .28), (.4, .27), (.72, .3)):
        x = -w / 2 + .08
        while x < w / 2 - .14:
            t = RND.uniform(.05, .1)
            if RND.random() < .1:
                x += RND.uniform(.05, .12)
                continue
            bh, bd = top * RND.uniform(.75, 1), d * RND.uniform(.6, .78)
            y = d / 2 - .05 - bd / 2
            box((t, bd, bh), (x + t / 2, y, z + bh / 2), material(f'livro{colors.index(c := RND.choice(colors))}', None, c, .7), round=.006, segments=1)
            box((t * .7, bd * .92, bh), (x + t / 2, y + .015, z + bh / 2 + .004), material('paginas', None, (.36, .29, .17), .95), round=0)
            x += t + .008


def balcao():
    m, e = madeira(), escura()
    box((1.94, .56, .62), (0, .02, .31), e, scale=.8)
    for i in range(3):
        box((2.0, .262, .07), (0, -.265 + i * .265, .665), m, scale=1.1, round=.012)
    tin, ale = material('estanho', None, (.42, .4, .37), .35), material('cerveja', None, (.85, .68, .36), .5)
    for x, y in ((-.62, -.1), (-.38, .12), (.5, -.16)):
        lathe([(.07, 0), (.075, .15), (.06, .15), (.06, .11)], (x, y, .7), tin, 16)
        lathe([(.058, 0), (.058, .02)], (x, y, .81), ale, 16)
        rod((x + .07, y, .74), (x + .12, y, .8), .014, tin, 8)
        rod((x + .12, y, .8), (x + .07, y, .83), .014, tin, 8)
    glass = material('vidro', None, (.05, .16, .07), .15)
    lathe([(.055, 0), (.058, .16), (.022, .23), (.022, .3)], (.74, .1, .7), glass, 14)
    lathe([(.02, 0), (.13, .025), (.15, .045), (.12, .03)], (.1, .08, .7), material('barro', None, (.42, .2, .1), .7), 20)
    ball((.08, .09, .76), .07, material('pao', None, (.55, .3, .1), .9), .6)


def fire(x, y, z, s=1.0):
    e = material('lenha', 'bark_brown_02', (.8, .7, .6), .95)
    for k in range(4):
        a = k * .8 + .2
        dx, dy = math.cos(a) * .24 * s, math.sin(a) * .13 * s
        rod((x - dx, y - dy, z + .04), (x + dx, y + dy, z + .1), .04 * s, e, 10, 2)
    outer, mid, core = material('fogo', None, (1, .23, .02), 1, 1.6), material('fogo-meio', None, (1, .5, .06), 1, 1.6), material('fogo-claro', None, (1, .85, .35), 1, 1.5)
    for k in range(9):
        a, r = k * 2.4, .05 * math.sqrt(k) * s
        h = (.34 - .022 * k) * s
        px, py = x + math.cos(a) * r * 1.5, y + math.sin(a) * r * .8
        for mat, q in ((outer, 1), (mid, .72), (core, .42)):
            lathe([(.02 * s, 0), (.075 * s * q, h * .22), (.05 * s * q, h * .55), (.004, h * (1.06 - q * .06))], (px + (1 - q) * .02, py - (1 - q) * .03, z + .05 + (1 - q) * .1), mat, 8).name = 'chama'


def stones(points, size, z, mat, h):
    for (x, y, a) in points:
        w, d = size
        box((w * RND.uniform(.9, 1), d * RND.uniform(.92, 1.04), h * RND.uniform(.94, 1.04)), (x, y, z + h / 2), mat, (0, 0, a + RND.uniform(-.04, .04)), .03, 2, .8)


def lareira():
    s = pedra()
    box((1.9, .8, .06), (0, 0, .03), s, scale=.7, round=.02)
    for layer in range(4):
        z, h = .06 + layer * .22, .215
        shift = .12 * (layer % 2)
        stones([(-.8 + i * .32 + shift - .06, .3, 0) for i in range(6 - layer % 2)], (.31, .22), z, s, h)
        for x in (-.82, .82):
            stones([(x, .06 + .02 * (layer % 2), math.pi / 2), (x, -.2, math.pi / 2)], (.25, .25), z, s, h)
    soot = material('fuligem', None, (.018, .015, .013), 1)
    box((1.36, .5, .02), (0, -.06, .07), soot, round=0)
    box((1.36, .02, .7), (0, .185, .42), soot, round=0)
    for i in range(6):
        stones([(-.75 + i * .3, -.37, 0)], (.29, .13), .05, s, .09)
    fire(0, -.05, .08, 1.35)


def poco():
    s, m = pedra(), madeira()
    n = 13
    for layer in range(3):
        a0 = layer * math.pi / n
        stones([(math.cos(a) * .64, math.sin(a) * .64, a + math.pi / 2) for a in (a0 + 2 * math.pi * i / n for i in range(n))], (.31, .24), layer * .17, s, .165)
    lathe([(.62, 0), (.62, .12)], (0, 0, 0), material('agua', None, (.02, .075, .085), .08), 28)
    for x in (-.72, .72):
        box((.12, .12, 1.15), (x, 0, .575), m, scale=2)
    rod((-.84, 0, 1.08), (.84, 0, 1.08), .055, m, 14, 2)
    rope = material('corda', None, (.42, .31, .17), 1)
    for i in range(5):
        lathe([(.075, 0), (.075, .035)], (-.09 + i * .042, 0, 1.08), rope, 14, rot=(0, math.pi / 2, 0))
    rod((0, -.05, .62), (0, -.05, 1.06), .014, rope, 8)
    lathe([(.1, 0), (.13, .2), (.11, .2), (.09, .06)], (0, -.05, .42), m, 16, 2)
    rod((-.12, -.05, .61), (.12, -.05, .61), .012, material('ferro', None, (.12, .12, .12), .4), 8)
    rod((.84, 0, 1.08), (.84, -.2, 1.0), .025, material('ferro'), 8)


def barraca():
    m = madeira()
    for x in (-1.2, 1.2):
        for y in (-.28, .88):
            box((.08, .08, 1.12), (x, y, .56), m, scale=2)
    box((2.5, .62, .06), (0, -.62, .62), m, scale=1.0)
    for x in (-1.15, 1.15):
        box((.07, .5, .6), (x, -.62, .3), m, scale=2)
    # Toldo listrado de duas águas; a frente desce mais.
    stripes = 9
    w = 2.6 / stripes
    for i in range(stripes):
        mat = pano('toldo-claro', (1.12, .87, .55)) if i % 2 else pano('toldo', (.5, .1, .075))
        x = -1.3 + (i + .5) * w
        sag = lambda a, b, i=i: 1.62 - .42 * abs(b) ** 1.15 - .025 * math.sin(math.pi * (a + 1) / 2)
        cloth(w, 1.36, (x, .3, 0), mat, sag, 6, 20, under=1.14)
    crate = escura()
    goods = [((.62, .08, .05), .062), ((.75, .42, .07), .062), ((.16, .33, .06), .085), ((.42, .2, .07), .07)]
    for k, (c, r) in enumerate(goods):
        cx = -.9 + k * .6
        for dx in (-.25, .25):
            box((.03, .4, .13), (cx + dx, -.68, .715), crate, round=.004, segments=1)
        for dy in (-.2, .2):
            box((.53, .03, .13), (cx, -.68 + dy, .715), crate, round=.004, segments=1)
        fruit = material(f'fruta{k}', None, c, .45)
        nx, ny = int(.46 / (2 * r)), int(.36 / (2 * r))
        for i in range(nx):
            for j in range(ny):
                ball((cx + (i - (nx - 1) / 2) * 2 * r + RND.uniform(-.008, .008), -.68 + (j - (ny - 1) / 2) * 2 * r, .72 + RND.uniform(0, .03)), r * RND.uniform(.9, 1.05), fruit)


# ---- saída

def reset():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    RND.seed(1)


def bounds():
    bpy.context.view_layer.update()
    pts = [o.matrix_world @ v.co for o in bpy.context.scene.objects if o.type == 'MESH' for v in o.data.vertices]
    return [min(p[i] for p in pts) for i in range(3)], [max(p[i] for p in pts) for i in range(3)]


def render(name):
    """Câmera ortográfica de cima, luz de cima e da esquerda, como os objetos que já existem."""
    lo, hi = bounds()
    w, d = hi[0] - lo[0], hi[1] - lo[1]
    sc = bpy.context.scene
    cam = bpy.data.objects.new('cam', bpy.data.cameras.new('cam'))
    sc.collection.objects.link(cam)
    cam.data.type, cam.data.ortho_scale = 'ORTHO', max(w, d)
    cam.location = ((lo[0] + hi[0]) / 2, (lo[1] + hi[1]) / 2, hi[2] + 5)
    sc.camera = cam
    sun = bpy.data.objects.new('sol', bpy.data.lights.new('sol', 'SUN'))
    sun.data.energy, sun.data.angle = 3.0, .12
    sun.rotation_euler = Vector((.5, -.6, -1.25)).to_track_quat('-Z', 'Y').to_euler()
    sc.collection.objects.link(sun)
    world = bpy.data.worlds.new('ceu')
    world.use_nodes = True
    world.node_tree.nodes['Background'].inputs[0].default_value = (.95, .97, 1, 1)
    world.node_tree.nodes['Background'].inputs[1].default_value = .75
    sc.world = world
    sc.render.engine = 'CYCLES'
    sc.cycles.samples = 96
    sc.cycles.use_denoising = False
    sc.render.film_transparent = True
    sc.view_settings.view_transform = 'Standard'
    k = 512 / max(w, d)
    sc.render.resolution_x, sc.render.resolution_y = round(w * k), round(d * k)
    raw = os.path.join(OUT, f'{name}.png')
    sc.render.filepath = raw
    bpy.ops.render.render(write_still=True)
    im = Image.open(raw).convert('RGBA')
    im = im.resize((im.width // 2, im.height // 2), Image.LANCZOS)
    a = im.getchannel('A')
    im = ImageEnhance.Contrast(ImageEnhance.Color(im.convert('RGB')).enhance(1.12)).enhance(1.08)
    im.putalpha(a)
    im.save(os.path.join(SPRITES, f'{name}.webp'), quality=90, method=6)
    print(f'{name}: {w:.2f} x {d:.2f} x {hi[2] - lo[2]:.2f}, desenho {im.size}')


for name, make in {'cama': cama, 'cama-casal': cama_casal, 'estante': estante, 'balcao': balcao, 'lareira': lareira, 'poco': poco, 'barraca': barraca}.items():
    if ONLY and name not in ONLY:
        continue
    reset()
    make()
    bpy.ops.export_scene.gltf(filepath=os.path.join(OUT, f'{name}.glb'), export_format='GLB', export_apply=True, export_yup=True)
    # De cima uma chama é só uma bolinha: no desenho 2D ela deita para trás, como a da tocha.
    for o in bpy.context.scene.objects:
        if o.name.startswith('chama'):
            o.rotation_euler.x = -1.0
    render(name)
