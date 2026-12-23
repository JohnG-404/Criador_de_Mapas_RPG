# Monta as miniaturas 3D (ver tools/miniaturas-3d.mjs). Roda dentro do Blender:
#   blender -b --factory-startup -P miniaturas-3d.py -- <pasta dos pacotes> <saída> [chaves...]
#
# Cada miniatura é uma receita: o pacote de origem, as peças, a pose (um quadro
# de uma animação do próprio pacote) e as armas. O resultado é uma malha só,
# parada, com uma textura só (atlas), pés em y = 0 e virada para +z.
import bpy, sys, os, math
import numpy as np
from mathutils import Matrix, Vector

SRC, OUT, *ONLY = sys.argv[sys.argv.index('--') + 1:]
CELL = 512  # lado de cada textura dentro do atlas


def img_path(d, name):
    return os.path.join(SRC, d, name)


class Mini:
    """Junta malhas já posadas: (malha em coordenadas do mundo, [aparência por material])."""

    def __init__(self):
        self.parts = []
        self.looks = []

    def look(self, spec):
        for i, s in enumerate(self.looks):
            if s == spec:
                return i
        self.looks.append(spec)
        return len(self.looks) - 1

    def add(self, obj, looks, matrix=None):
        """looks: lista por índice de material (ou uma só). Cada uma: dict(img=, tint=, color=, gray=)."""
        dg = bpy.context.evaluated_depsgraph_get()
        ev = obj.evaluated_get(dg)
        me = bpy.data.meshes.new_from_object(ev, preserve_all_data_layers=True, depsgraph=dg)
        me.transform(matrix or ev.matrix_world)
        if (matrix or ev.matrix_world).determinant() < 0:
            me.flip_normals()
        if isinstance(looks, dict):
            looks = [looks]
        ids = [self.look(l) for l in looks]
        me.calc_loop_triangles()
        uvl = me.uv_layers.active
        n = len(me.loop_triangles)
        loops = np.empty(n * 3, np.int64); me.loop_triangles.foreach_get('loops', loops)
        verts = np.empty(n * 3, np.int64); me.loop_triangles.foreach_get('vertices', verts)
        mats = np.empty(n, np.int64); me.loop_triangles.foreach_get('material_index', mats)
        co = np.empty(len(me.vertices) * 3); me.vertices.foreach_get('co', co); co = co.reshape(-1, 3)[verts]
        nor = np.empty(n * 9, np.float32); me.loop_triangles.foreach_get('split_normals', nor); nor = nor.reshape(-1, 3)
        uv = np.zeros((n * 3, 2))
        if uvl:
            a = np.empty(len(me.loops) * 2); uvl.data.foreach_get('uv', a); uv = a.reshape(-1, 2)[loops]
        for i, l in enumerate(looks):
            if l.get('ramp'):
                k = np.repeat(mats, 3) == i if len(looks) > 1 else np.ones(n * 3, bool)
                uv[k] = np.stack([np.full(k.sum(), .5), np.clip(nor[k, 2] * .45 + .5, .01, .99)], 1)
        keep = np.array([ids[min(m, len(ids) - 1)] for m in mats])
        self.parts.append((co, nor, uv, keep))
        return self

    def pixels(self, spec):
        """Textura de uma aparência, CELL x CELL x 4 (sRGB)."""
        if spec.get('img'):
            im = bpy.data.images.load(spec['img']) if os.sep in spec['img'] else bpy.data.images[spec['img']].copy()
            im.scale(CELL, CELL)
            a = np.empty(CELL * CELL * 4, np.float32); im.pixels.foreach_get(a)
            a = a.reshape(CELL, CELL, 4).copy()
            bpy.data.images.remove(im)
        else:
            a = np.ones((CELL, CELL, 4), np.float32)
            if spec.get('ramp'):
                # Cor lisa com degradê: v = 0 embaixo (barriga), v = 1 em cima.
                t = np.linspace(0, 1, CELL, dtype=np.float32)[:, None, None]
                lo, hi = (np.array(c, np.float32) for c in spec['ramp'])
                a[..., :3] = lo * (1 - t) + hi * t
        if spec.get('gray'):
            g = a[..., :3] @ np.array([.3, .59, .11], np.float32)
            k = spec['gray']
            a[..., :3] = a[..., :3] * (1 - k) + g[..., None] * k
        if spec.get('cloth'):
            # Só a roupa: a pele (tons quentes) fica como está.
            hi, lo = a[..., :3].max(-1), a[..., :3].min(-1)
            warm = (a[..., 0] - a[..., 2]) / np.maximum(hi, 1e-3)
            k = np.clip((.22 - warm) / .1, 0, 1)[..., None]
            g = a[..., :3].mean(-1, keepdims=True) * np.array(spec['cloth'], np.float32) + spec.get('cloth_lift', 0)
            a[..., :3] = a[..., :3] * (1 - k) + g * k
        if spec.get('gain') or spec.get('lift'):
            a[..., :3] = a[..., :3] * spec.get('gain', 1) + spec.get('lift', 0)
        a[..., :3] *= np.array(spec.get('color', (1, 1, 1)), np.float32)
        a = np.clip(a, 0, 1)
        a[..., 3] = 1
        return a

    def export(self, key, height=None, length=None, turn=0.0, stretch=(1, 1, 1), hover=0.0, width=None, opacity=1.0):
        co = np.concatenate([p[0] for p in self.parts]); nor = np.concatenate([p[1] for p in self.parts])
        uv = np.concatenate([p[2] for p in self.parts]); mid = np.repeat(np.concatenate([p[3] for p in self.parts]), 3)
        R = np.array((Matrix.Rotation(math.radians(turn), 3, 'Z')))
        co = co @ R.T * np.array(stretch); nor = nor @ R.T / np.array(stretch)
        nor /= np.maximum(np.linalg.norm(nor, axis=1, keepdims=True), 1e-9)
        lo, hi = co.min(0), co.max(0)
        k = height / (hi[2] - lo[2]) if height else length / (hi[1] - lo[1]) if length else width / (hi[0] - lo[0])
        # Centro: os pés (o que toca o chão), para armas compridas não deslocarem o corpo.
        feet = co[co[:, 2] < lo[2] + (hi[2] - lo[2]) * 0.12]
        c = (feet.min(0) + feet.max(0)) / 2 if height else (lo + hi) / 2
        co = (co - np.array([c[0], c[1], lo[2]])) * k + np.array([0, 0, hover])
        # Atlas
        n = max(1, math.ceil(math.sqrt(len(self.looks))))
        rows = math.ceil(len(self.looks) / n)
        atlas = np.zeros((rows * CELL, n * CELL, 4), np.float32); atlas[..., 3] = 1
        for i, spec in enumerate(self.looks):
            r, q = divmod(i, n)
            atlas[r * CELL:(r + 1) * CELL, q * CELL:(q + 1) * CELL] = self.pixels(spec)
        # A UV de cada triângulo volta para 0..1 (algumas texturas se repetem).
        tri = uv.reshape(-1, 3, 2); base = np.floor(tri.mean(1, keepdims=True)); tri = np.clip(tri - base, 0.004, 0.996)
        uv = tri.reshape(-1, 2)
        uv = np.stack([(mid % n + uv[:, 0]) / n, (mid // n + uv[:, 1]) / rows], 1)
        for o in list(bpy.data.objects): bpy.data.objects.remove(o)
        im = bpy.data.images.new('atlas', n * CELL, rows * CELL, alpha=False)
        im.pixels.foreach_set(atlas.ravel()); im.update()
        im.file_format = 'PNG'; im.pack()
        me = bpy.data.meshes.new(key)
        me.vertices.add(len(co)); me.vertices.foreach_set('co', co.ravel())
        me.loops.add(len(co)); me.loops.foreach_set('vertex_index', np.arange(len(co)))
        me.polygons.add(len(co) // 3); me.polygons.foreach_set('loop_start', np.arange(0, len(co), 3))
        me.uv_layers.new(name='UVMap').data.foreach_set('uv', uv.ravel())
        me.update(); me.validate()
        me.normals_split_custom_set([tuple(v) for v in nor])
        mat = bpy.data.materials.new('mini'); mat.use_nodes = True
        bsdf = mat.node_tree.nodes['Principled BSDF']; bsdf.inputs['Roughness'].default_value = 0.75
        t = mat.node_tree.nodes.new('ShaderNodeTexImage'); t.image = im
        mat.node_tree.links.new(t.outputs['Color'], bsdf.inputs['Base Color'])
        if opacity < 1:
            bsdf.inputs['Alpha'].default_value = opacity; mat.blend_method = 'BLEND'
        me.materials.append(mat)
        ob = bpy.data.objects.new(key, me); bpy.context.scene.collection.objects.link(ob)
        bpy.ops.object.select_all(action='DESELECT'); ob.select_set(True)
        os.makedirs(OUT, exist_ok=True)
        bpy.ops.export_scene.gltf(filepath=os.path.join(OUT, key + '.glb'), use_selection=True, export_animations=False,
                                  export_materials='EXPORT', export_yup=True)
        print(f'OK {key}: {len(co) // 3} triângulos, {len(self.looks)} texturas, caixa {np.round(co.max(0) - co.min(0), 2)}')


def open_blend(rel):
    bpy.ops.wm.open_mainfile(filepath=os.path.join(SRC, rel), use_scripts=False)


def show_all():
    for o in bpy.data.objects:
        o.hide_set(False); o.hide_viewport = o.hide_render = False
    for lc in bpy.context.view_layer.layer_collection.children:
        lc.exclude = False; lc.hide_viewport = False; lc.collection.hide_viewport = False


def pose(arm, action, frame):
    arm.data.pose_position = 'POSE'
    arm.animation_data_create()
    for t in arm.animation_data.nla_tracks: t.mute = True
    arm.animation_data.action = bpy.data.actions[action]
    bpy.context.scene.frame_set(frame)
    bpy.context.view_layer.update()


# ------------------------------------------------------------ System G6

G6 = 'modular-rpg-characters/x/modular_rpg_characters/modular_rpg_characters/'
WEAPONS = 'medieval-weapon-pack/x/medieval_weapon_pack/'

def g6_tex(name):
    base = name.replace('_default', '_1')
    for n in (base, base.replace('_male_', '_female_'), base.replace('_female_', '_male_')):
        p = img_path(G6 + 'textures', f'tex_{n}.png')
        if os.path.exists(p): return p
    raise FileNotFoundError(name)


def g6(parts, action, frame=1, weapons=(), sex='male', scale_bones=None):
    """Personagem modular: parts = {peça: ajustes de cor}; weapons = [(arma, 'R' ou 'L', ajustes)]."""
    open_blend(G6 + f'human_{sex}.blend')
    show_all()
    with bpy.data.libraries.load(os.path.join(SRC, WEAPONS + 'medieval_weapon_pack.blend')) as (a, b):
        # Sem repetir: pedir a mesma arma duas vezes derruba o Blender.
        b.objects = list(dict.fromkeys(w[0] for w in weapons))
    found = {o.name: o for o in b.objects}
    arm = bpy.data.objects[f'human_{sex}']
    guns = []
    for (name, side, *look), o in ((w, found[w[0]]) for w in weapons):
        o = o.copy() if o.users_collection else o
        bpy.context.scene.collection.objects.link(o)
        opt = dict(look[0]) if look else {}
        o.parent = arm; o.parent_type = 'BONE'; o.parent_bone = f'wep_pos_{side}'
        o.matrix_parent_inverse = Matrix()
        o.matrix_basis = Matrix.Translation(opt.pop('at', (0, 0, 0))) @ Matrix.Rotation(math.pi, 4, 'Z') @ opt.pop('spin', Matrix())
        guns.append((o, dict(img=img_path(WEAPONS + 'textures', f'tex_{name}.png'), **opt)))
    objs = []
    for name, opt in parts.items():
        o = bpy.data.objects[f'human_{sex}_{name}']
        if not o.find_armature():
            mod = o.modifiers.new('Armature', 'ARMATURE'); mod.object = arm
        objs.append((o, dict(img=g6_tex(o.name), **opt)))
    pose(arm, f'human_{sex}_{action}', frame)
    for b, s in (scale_bones or {}).items():
        arm.pose.bones[b].scale = s
    bpy.context.view_layer.update()
    m = Mini()
    for o, look in objs + guns: m.add(o, look)
    return m


def outfit(kind, face='head_default', hair=None, hat=None, **looks):
    """Roupa completa do pacote: heavy, medium, light, light_2..4. looks: ajustes por peça (all = todas)."""
    a, b, g, h = {
        'heavy': ('heavy_armor', 'heavy_boots', 'heavy_gloves', 'heavy_helmet'),
        'medium': ('medium_armor', 'medium_boots', 'medium_gloves', 'medium_helmet'),
        'light': ('light_armor', 'light_boots', 'light_gloves', 'light_helmet'),
        'light_2': ('light_armor_2', 'light_boots_2', 'light_gloves_3', None),
        'light_3': ('light_armor_3', 'light_boots_2', 'light_gloves_3', None),
        'light_4': ('light_armor_4', 'light_boots_2', 'light_gloves_3', None),
    }[kind]
    al = looks.get('all', {})
    out = {a: looks.get('armor', al), b: looks.get('boots', al), g: looks.get('gloves', al), face: looks.get('head', {})}
    if hat: out[hat] = looks.get('helmet', al)
    if hair: out[hair] = looks.get('hair_look', {})
    elif h and not hat: out[h] = looks.get('helmet', al)
    return out


def mat_look(mat, **opt):
    """Aparência tirada do próprio material: textura de cor ou cor lisa."""
    b = next((n for n in mat.node_tree.nodes if n.type == 'BSDF_PRINCIPLED'), None) if mat and mat.use_nodes else None
    if b is None: return dict(color=tuple(mat.diffuse_color)[:3] if mat else (.6, .6, .6), **opt)
    link = b.inputs['Base Color'].links
    if link and link[0].from_node.type == 'TEX_IMAGE' and link[0].from_node.image:
        return dict(img=link[0].from_node.image.name, **opt)
    srgb = lambda c: c * 12.92 if c <= .0031308 else 1.055 * c ** (1 / 2.4) - .055
    return dict(color=tuple(srgb(c) for c in b.inputs['Base Color'].default_value[:3]), **opt)


def load(rel):
    """Abre um pacote (.blend, .fbx ou .glb) e devolve a armadura dele (ou None)."""
    f = os.path.join(SRC, rel)
    if f.endswith('.blend'):
        open_blend(rel); show_all()
    else:
        bpy.ops.wm.read_factory_settings(use_empty=True)
        (bpy.ops.import_scene.fbx if f.lower().endswith('.fbx') else bpy.ops.import_scene.gltf)(filepath=f)
    return next((o for o in bpy.data.objects if o.type == 'ARMATURE'), None)


def turn(arm, bone, axis, deg):
    """Gira um osso em torno da própria base, num eixo do mundo."""
    pb = arm.pose.bones[bone]
    W = arm.matrix_world
    M = W @ pb.matrix
    h = M.to_translation()
    R = Matrix.Translation(h) @ Matrix.Rotation(math.radians(deg), 4, axis) @ Matrix.Translation(-h)
    pb.matrix = W.inverted() @ R @ M
    bpy.context.view_layer.update()


def bone_at(arm, bone, tail=False):
    pb = arm.pose.bones[bone]
    return arm.matrix_world @ (pb.tail if tail else pb.head)


def thin(o, tris):
    """Limita os triângulos de uma malha."""
    n = sum(len(p.vertices) - 2 for p in o.data.polygons)
    if n > tris:
        d = o.modifiers.new('Reduz', 'DECIMATE'); d.ratio = tris / n


def hold(m, weapon, at, spin, size=1, **look):
    """Põe uma arma na cena: at = onde fica a mão; spin = graus em x, y, z (a lâmina aponta para +y)."""
    with bpy.data.libraries.load(os.path.join(SRC, WEAPONS + 'medieval_weapon_pack.blend')) as (a, b):
        b.objects = [weapon]
    o = b.objects[0]; bpy.context.scene.collection.objects.link(o)
    M = Matrix.Translation(at)
    for ax, d in zip('XYZ', spin): M = M @ Matrix.Rotation(math.radians(d), 4, ax)
    m.add(o, dict(img=img_path(WEAPONS + 'textures', f'tex_{weapon}.png'), **look), M @ Matrix.Scale(size, 4))


def solid(m, make, at, color, spin=(0, 0, 0), scale=(1, 1, 1), smooth=True, **kw):
    """Peça simples (chapéu, pistola, alaúde): make = operador de primitiva do Blender."""
    make(**kw); o = bpy.context.object
    if smooth: bpy.ops.object.shade_smooth_by_angle(angle=math.radians(40))
    M = Matrix.Translation(at)
    for ax, d in zip('XYZ', spin): M = M @ Matrix.Rotation(math.radians(d), 4, ax)
    m.add(o, dict(color=color), M @ Matrix.Diagonal((*scale, 1)))
    bpy.data.objects.remove(o)


R = {}
def recipe(key):
    def deco(f): R[key] = f; return f
    return deco


# ------------------------------------------------------------ D&D: personagens

@recipe('guerreiro')
def _():
    g6(outfit('heavy'), 'idle_combat_main_hand_melee', 1, [('one_handed_sword_1', 'R'), ('shield_1', 'L', dict(color=(.55, .7, 1.25)))]).export('guerreiro', height=.98)

@recipe('patrulheiro')
def _():
    g6(outfit('medium', all=dict(gain=1.35)), 'idle_combat_two_handed_bow', 1, [('bow_1', 'L')]).export('patrulheiro', height=.97)

@recipe('mago')
def _():
    g6(outfit('light', 'head_6', all=dict(color=(.75, 1.15, 2.6), lift=.03, gain=1)), 'idle_combat_main_hand_wand', 1, [('staff_1', 'R', dict(spin=Matrix.Rotation(math.radians(70), 4, 'Z')))]).export('mago', height=1.08)

@recipe('ladino')
def _():
    g6(outfit('medium', all=dict(gray=.7, color=(1.0, .86, .78))), 'idle_combat_dual_wield_melee', 1, [('dagger_1', 'R'), ('dagger_1', 'L')]).export('ladino', height=.95)

@recipe('clerigo')
def _():
    g6(outfit('heavy', hair='hair_1', all=dict(gain=1.2, color=(1.12, 1.04, .82))), 'idle_combat_main_hand_melee', 1,
       [('one_handed_mace_1', 'R'), ('shield_1', 'L', dict(gain=1.3, color=(1.2, 1, .6)))], sex='female').export('clerigo', height=.95)

@recipe('barbaro')
def _():
    g6(outfit('light_2', 'head_3', 'hair_2', armor=dict(gain=.9, color=(1.1, .9, .75))), 'idle_combat_two_handed_melee', 1,
       [('two_handed_axe_1', 'R')]).export('barbaro', height=1.04, stretch=(1.18, 1.15, 1))

@recipe('bardo')
def _():
    al = dict(color=(1.5, .6, .75))
    m = g6(outfit('light_2', 'head_2', hat='light_helmet', armor=al, boots=al, helmet=dict(gray=1, lift=.05, color=(3.2, .8, 1.1))), 'channel_two_handed_crossbow', 1)
    lute(m, (-.12, -.62, 2.35))
    m.export('bardo', height=.97)

def lute(m, at):
    """Alaúde: bojo, braço e boca, atravessado na frente do corpo."""
    tilt = (0, -62, 0)
    M = Matrix.Translation(at) @ Matrix.Rotation(math.radians(tilt[1]), 4, 'Y')
    p = lambda *v: M @ Vector(v)
    sphere, tube = bpy.ops.mesh.primitive_uv_sphere_add, bpy.ops.mesh.primitive_cylinder_add
    solid(m, sphere, p(0, 0, 0), (.72, .45, .2), tilt, (.36, .16, .46), segments=20, ring_count=12, radius=1)
    solid(m, tube, p(0, -.15, .12), (.15, .09, .05), (tilt[0], tilt[1], 0), (1, .1, 1), vertices=16, radius=.1, depth=.1)
    solid(m, tube, p(0, -.02, .85), (.35, .2, .1), tilt, (.055, .04, .5), vertices=10, radius=1, depth=2)
    solid(m, tube, p(0, .06, 1.42), (.3, .17, .08), (0, tilt[1], 0), (.09, .1, .12), vertices=8, radius=1, depth=2)

@recipe('anao-guerreiro')
def _():
    g6(outfit('heavy', 'head_4', 'hair_3', head=dict(color=(1.15, .85, .7)), hair_look=dict(color=(2, .9, .35)), armor=dict(color=(1, .88, .7))),
       'idle_combat_two_handed_melee', 1, [('two_handed_mace_1', 'R')]).export('anao-guerreiro', height=.76, stretch=(1.4, 1.35, 1))


# ------------------------------------------------------------ D&D: criaturas

def goblin(key, height, look, weapon=None, action='Idle', frame=0, eyes=(1, .8, .1), stretch=(1, 1, 1)):
    arm = load('goblin-1/goblin-FINAL.blend')
    pose(arm, action, frame)
    m = Mini()
    skin = dict(img='gobli-tex', **look)
    for n in ('Body', 'Belt', 'Cloth', 'Tooth'): m.add(bpy.data.objects[n], skin)
    m.add(bpy.data.objects['Ear'], dict(color=(.8, .65, .2)))
    m.add(bpy.data.objects['Eyes'], dict(color=eyes))
    m.export(key, height=height, stretch=stretch)

@recipe('goblin')
def _(): goblin('goblin', .72, dict(gain=1.3, color=(.72, .85, .42)))

@recipe('kobold')
def _(): goblin('kobold', .62, dict(gain=1.1, color=(1.0, .72, .45)), action='Walk', frame=10, eyes=(.9, .3, .05))

@recipe('esqueleto')
def _():
    arm = load('skeleton-with-rig/fgc_skeleton.blend')
    m = Mini()
    for o in bpy.data.objects:
        if not o.name.startswith('BONES_'): continue
        thin(o, {'BONES_SPINE': 900, 'BONES_HEAD': 1100}.get(o.name, 750))
        m.add(o, dict(color=(.86, .8, .64)))
    at = bone_at(arm, 'HAND.R', True)
    hold(m, 'one_handed_sword_1', at, (20, 0, 0), 9, gain=.7, color=(1, .8, .65))
    m.export('esqueleto', height=.97)

@recipe('zumbi')
def _():
    load('mobile-ready-zombie/x/Zombie.blend')
    zombie_arms(bpy.data.objects['Zombie'])
    m = Mini(); m.add(bpy.data.objects['Zombie'], dict(img=img_path('mobile-ready-zombie/x', 'Zombie.png'), gain=1.25, color=(.95, 1.05, .8)))
    m.export('zumbi', height=.95)

def zombie_arms(o):
    """O zumbi vem de braços abertos e sem ossos: gira os braços para a frente."""
    me = o.data; M = o.matrix_world; inv = M.inverted()
    pts = [M @ v.co for v in me.vertices]
    top = max(p.z for p in pts); wide = max(p.x for p in pts)
    sx = wide * .24; sz = top * .82
    for v, p in zip(me.vertices, pts):
        side = 1 if p.x > 0 else -1
        d = abs(p.x) - sx
        if (p.z < top * .6 and abs(p.x) < wide * .5) or d < -.02 * top: continue
        w = min(1, max(0, (d + .02 * top) / (.09 * top)))
        q = Vector((abs(p.x) - sx, p.y, p.z - sz))
        q = Matrix.Rotation(math.radians(-68 * w), 3, 'Z') @ q
        q = Matrix.Rotation(math.radians((-12 if side > 0 else 6) * w), 3, 'X') @ q
        v.co = inv @ Vector(((q.x + sx) * side, q.y, q.z + sz))
    me.update()

@recipe('orc')
def _():
    skin = dict(gray=.5, color=(.62, .95, .45))
    g6(outfit('light_2', 'head_5', 'hair_2', armor=dict(gray=.3, color=(.8, .68, .55)), gloves=skin, head=skin, hair_look=dict(gain=.5)),
       'idle_combat_two_handed_melee', 1, [('two_handed_axe_1', 'R')]).export('orc', height=1.06, stretch=(1.32, 1.25, 1))

@recipe('lobo')
def _(): wolf('lobo', .95, dict(gray=1, gain=.5, lift=.24, color=(1, .97, .92)))

def wolf(key, length, look, **k):
    load('3d-wolf/x/dog2.blend')
    o = bpy.data.objects['dog2']; thin(o, 3500)
    m = Mini(); m.add(o, dict(img=img_path('3d-wolf/x', 'dog2Color.png'), **look)); m.export(key, length=length, **k)

@recipe('cultista-medieval')
def _():
    g6(outfit('medium', all=dict(gray=.85, color=(2.1, .42, .36))), 'idle_combat_main_hand_melee', 1, [('dagger_1', 'R')]).export('cultista-medieval', height=.95)

@recipe('aranha-gigante')
def _():
    arm = load('spider-2/spider_1.blend'); pose(arm, 'IDLE', 0)
    m = Mini(); m.add(bpy.data.objects['Spider'], dict(img=img_path('spider-2', 'spider_7.png'), gray=.6, gain=1.5)); m.export('aranha-gigante', width=.98)

@recipe('ogro')
def _():
    arm = load('fatty/x/fatty.blend')
    arm.animation_data_clear()
    for o in bpy.data.objects:
        for md in list(o.modifiers):
            if md.type == 'SUBSURF': o.modifiers.remove(md)
    # Este olha para +y: o lado R fica em +x.
    for side, k in (('L', -1), ('R', 1)): turn(arm, 'hand upper.' + side, 'Y', 52 * k)
    turn(arm, 'hand lower.R', 'X', 50)
    m = Mini(); tex = dict(img=img_path('fatty/x', 'fat_diffuse.png'), color=(.95, .85, .7)); m.add(bpy.data.objects['fat man'], [tex, dict(color=(.35, .28, .2))])
    g = bone_at(arm, 'palm.R', True)
    solid(m, bpy.ops.mesh.primitive_cone_add, g + Vector((.02, .5, .75)), (.38, .25, .14), (-35, 0, 0), (1, 1, 1), vertices=10, radius1=.09, radius2=.24, depth=2)
    solid(m, bpy.ops.mesh.primitive_cone_add, (0, .1, 1.72), (.3, .2, .12), (0, 0, 0), (1.12, .95, 1), vertices=18, radius1=1.02, radius2=.95, depth=.75)
    m.export('ogro', height=.92, turn=180)

@recipe('dragao-jovem')
def _():
    load('dragon/dragon.blend')
    o = bpy.data.objects['Dragon']; o.modifiers.clear(); thin(o, 7000)
    m = Mini(); m.add(o, dict(ramp=((.75, .5, .3), (.5, .07, .05)))); m.export('dragao-jovem', length=1)


# ------------------------------------------------------------ Horror: investigadores

def steve(key, action, frame, tint, shirt, pants, **k):
    arm = load('npc-male-steve/x/steve_npc1.blend'); pose(arm, action, frame)
    m = Mini()
    T = {'black fancy shoes': 'shoes!.png', 'ear': 'headHDmale512.jpg', 'ear.001': 'headHDmale512.jpg', 'headHDmale': 'headHDmale512.jpg',
         'eye.0': 'myeye.jpg', 'eye.1': 'myeye.jpg', 'manpants': 'manjeans.jpg', 'shirt': 'shirt.jpg', 'super arms 2': 'arms2.png'}
    for n, t in T.items():
        m.add(bpy.data.objects[n], dict(img=img_path('npc-male-steve/x', t), **(shirt if n == 'shirt' else pants if n == 'manpants' else tint)))
    m.export(key, **k)

@recipe('investigador')
def _(): steve('investigador', 'storediol', 0, {}, dict(color=(1.25, 1, .7)), dict(gray=.6, gain=.7), height=.97)

GUY = 'character-guy-rigged/x/EmoPreben Man Model 1.fbx', 'character-guy-rigged/x/ManTextured_diffuse.png'
BALD = 'bald-man-rigged/x/BaldMan_Painted_Rigged.fbx', 'bald-man-rigged/x/BaldMan_Default_AlbedoTransparency.png'
GIRL = 'basic-female-0/x/Female_Basic_Painted_Rigged.fbx', 'basic-female-0/x/Female_basic_Default_AlbedoTransparency.png'

def modern(who, moves, **look):
    arm = load(who[0]); arm.animation_data_clear()
    o = next(o for o in bpy.data.objects if o.type == 'MESH'); thin(o, 4500)
    for b, ax, d in moves: turn(arm, 'mixamorig:' + b, ax, d)
    m = Mini(); m.add(o, dict(img=os.path.join(SRC, who[1]), **look))
    return m, arm

def arms(d): return [('LeftArm', 'Y', d), ('RightArm', 'Y', -d)]

def box(m, at, color, size, spin=(0, 0, 0)):
    solid(m, bpy.ops.mesh.primitive_cube_add, at, color, spin, size, size=1)

def disc(m, at, color, size, spin=(0, 0, 0), n=24):
    solid(m, bpy.ops.mesh.primitive_cylinder_add, at, color, spin, size, vertices=n, radius=1, depth=2)

GUN = (.11, .11, .12)

@recipe('estudante')
def _():
    m, arm = modern(GUY, arms(40))
    c = bone_at(arm, 'mixamorig:Spine2')
    # Mochila
    box(m, c + Vector((0, .2, -.1)), (.45, .13, .13), (.34, .17, .46))
    box(m, c + Vector((0, .3, -.2)), (.36, .1, .1), (.26, .06, .2))
    for x in (-.13, .13): box(m, c + Vector((x, -.115, -.02)), (.3, .09, .09), (.045, .03, .36), (8, 0, 0))
    m.export('estudante', height=.95)

@recipe('policial')
def _():
    m, arm = modern(BALD, arms(52) + [('RightForeArm', 'X', -62), ('RightForeArm', 'Z', -12)], cloth=(.34, .42, .72))
    h = bone_at(arm, 'mixamorig:HeadTop_End') + Vector((0, 0, .045)); navy = (.09, .12, .24)
    disc(m, h + Vector((0, 0, -.10)), navy, (.125, .15, .05), (6, 0, 0))
    disc(m, h + Vector((0, -.01, -.03)), navy, (.165, .19, .025), (10, 0, 0))
    disc(m, h + Vector((0, -.13, -.135)), (.03, .03, .04), (.11, .12, .008), (14, 0, 0))
    disc(m, h + Vector((0, -.155, -.085)), (.85, .7, .25), (.022, .028, .01), (90, 0, 0), 8)
    g = bone_at(arm, 'mixamorig:RightHand', True)
    box(m, g + Vector((0, -.1, .05)), GUN, (.04, .24, .055)); box(m, g + Vector((0, 0, .0)), GUN, (.035, .06, .13))
    box(m, bone_at(arm, 'mixamorig:Spine2') + Vector((.09, -.2, .02)), (.85, .7, .25), (.045, .02, .055))
    m.export('policial', height=.99)

@recipe('atirador')
def _():
    m, arm = modern(BALD, arms(50) + [('RightForeArm', 'X', -70), ('RightForeArm', 'Z', 25), ('LeftForeArm', 'X', -85), ('LeftForeArm', 'Z', -38)], cloth=(.24, .28, .38))
    h = bone_at(arm, 'mixamorig:HeadTop_End'); dark = (.1, .12, .16)
    solid(m, bpy.ops.mesh.primitive_uv_sphere_add, h + Vector((0, .02, -.13)), dark, (0, 0, 0), (.15, .175, .16), segments=20, ring_count=12, radius=1)
    disc(m, h + Vector((0, -.12, -.16)), (.03, .03, .04), (.1, .06, .025), (0, 0, 0), 16)
    c = bone_at(arm, 'mixamorig:Spine2')
    box(m, c + Vector((0, .02, -.1)), dark, (.38, .36, .42))
    for x in (-.11, 0, .11): box(m, c + Vector((x, -.18, -.2)), (.14, .16, .2), (.085, .06, .13))
    a, b = bone_at(arm, 'mixamorig:RightHand', True), bone_at(arm, 'mixamorig:LeftHand', True)
    d = (b - a).normalized()
    def part(t, color, size, down=0):
        make = bpy.ops.mesh.primitive_cube_add; make(size=1); o = bpy.context.object
        M = Matrix.Translation(a + d * t) @ d.to_track_quat('Y', 'Z').to_matrix().to_4x4() @ Matrix.Translation((0, 0, down)) @ Matrix.Diagonal((*size, 1))
        m.add(o, dict(color=color), M); bpy.data.objects.remove(o)
    part(.12, GUN, (.05, .42, .085), .04); part(.5, GUN, (.022, .42, .022), .05); part(-.2, GUN, (.045, .26, .1), .02)
    part(.2, GUN, (.04, .07, .17), -.07); part(.1, GUN, (.03, .16, .035), .11)
    m.export('atirador', height=.98)

@recipe('jornalista')
def _():
    m, arm = modern(GIRL, arms(52) + [('RightForeArm', 'X', -95), ('RightForeArm', 'Z', 30), ('LeftForeArm', 'X', -95), ('LeftForeArm', 'Z', -30)], cloth=(.6, .72, 1.05))
    c = (bone_at(arm, 'mixamorig:RightHand', True) + bone_at(arm, 'mixamorig:LeftHand', True)) / 2
    box(m, c, GUN, (.17, .08, .11)); disc(m, c + Vector((0, -.08, 0)), (.2, .2, .22), (.04, .04, .05), (90, 0, 0), 16)
    box(m, c + Vector((0, 0, .065)), GUN, (.06, .06, .04))
    m.export('jornalista', height=.93)

@recipe('medico')
def _():
    m, arm = modern(GIRL, arms(52), cloth=(.5, .78, .66), cloth_lift=.12)
    g = bone_at(arm, 'mixamorig:RightHand', True) + Vector((0, 0, -.2))
    box(m, g, (.8, .8, .78), (.12, .36, .24)); box(m, g + Vector((0, 0, .15)), (.25, .25, .25), (.03, .14, .05))
    for side in (-1, 1):
        box(m, g + Vector((.061 * side, 0, 0)), (.75, .08, .08), (.004, .13, .042)); box(m, g + Vector((.061 * side, 0, 0)), (.75, .08, .08), (.004, .042, .13))
    m.export('medico', height=.93)

@recipe('ocultista')
def _():
    g6(outfit('light_3', 'head_2', 'hair_4', armor=dict(gray=.8, color=(.55, .45, .62)), boots=dict(gain=.6), gloves={}), 'idle_combat_main_hand_wand', 1,
       [('grimoire_1', 'L')]).export('ocultista', height=.96)


# ------------------------------------------------------------ Horror: ameaças

@recipe('cultista')
def _():
    g6(outfit('medium', all=dict(gray=1, gain=.55), head=dict(gray=1, gain=1.5)), 'idle_combat_main_hand_melee', 1, [('dagger_1', 'R')]).export('cultista', height=.97)

@recipe('possuido')
def _():
    pale = dict(gray=.6, gain=1.15, color=(.95, 1, 1.1))
    g6({'light_armor_2': dict(gray=1, gain=2.1, color=(.85, .95, 1.15)), 'feet_default': pale, 'hands_default': pale, 'head_default': pale, 'hair_2': dict(gray=1, gain=.4)},
       'idle_combat_unarmed', 1, sex='female').export('possuido', height=.93)

@recipe('morto-vivo')
def _():
    dead = dict(gray=.6, color=(.8, .95, .75))
    steve('morto-vivo', 'walk', 10, dead, dict(gray=.6, gain=.7), dict(gray=.8, gain=.6), height=.97)

@recipe('espectro')
def _():
    pale = dict(gray=1, gain=1.4, lift=.1, color=(.6, .88, 1.1))
    g6({'light_armor': pale, 'hands_default': pale, 'head_default': pale, 'hair_2': pale}, 'channel_unarmed_magic', 8, sex='female').export('espectro', height=.95, hover=.12, opacity=.6)

@recipe('cao-sombrio')
def _(): wolf('cao-sombrio', .95, dict(gray=1, gain=.28))

@recipe('sombra')
def _():
    d = dict(gray=1, gain=.12)
    g6({'body_default': d, 'feet_default': d, 'hands_default': d, 'head_default': dict(gray=1, gain=.9)}, 'idle_combat_unarmed', 1).export('sombra', height=1.15, stretch=(.85, .85, 1), opacity=.8)

@recipe('aberracao')
def _():
    arm = load('darsh-undead-creature/x/Darsh.glb'); pose(arm, 'Idle_Armature', 1)
    o = bpy.data.objects['Undead']; thin(o, 5000)
    m = Mini(); m.add(o, mat_look(o.data.materials[0])); m.export('aberracao', height=.95, turn=180)


if __name__ == '__main__':
    for k in ONLY or list(R):
        R[k]()
