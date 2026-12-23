"""Baixa o que as receitas usam (tudo CC0, ver assets/miniaturas/CREDITOS.md) e instala o add-on MPFB no Blender.

    python3 tools/miniaturas/pacotes.py <pasta>
"""
import io, os, subprocess, sys, tempfile, urllib.request, zipfile

MH = 'https://files.makehumancommunity.org/asset_packs/{0}/{0}_cc0.zip'
PACOTES = ['makehuman_system_assets', 'skins02', 'skins03', 'suits01', 'suits02', 'shoes01']
TEXTURAS = ['Bark012', 'Chainmail004', 'Fabric030', 'Fabric061', 'Fabric066', 'Leather026', 'Leather033A', 'Leather037', 'Metal038', 'Metal046B', 'Rust004', 'Wood026', 'Wood049', 'Wood066']
OGA = 'https://opengameart.org/sites/default/files/'
MPFB = 'https://extensions.blender.org/download/sha256:c075b3e9b94b8e5556a5f03f4653602d02ea306de08126e8f55ed6dee28a2dad/add-on-mpfb-v2.0.18.zip'


def baixa(url):
    print(url)
    with urllib.request.urlopen(urllib.request.Request(url, headers={'User-Agent': 'miniaturas'})) as r: return r.read()


def extrai(dados, pasta, so=lambda n: True):
    with zipfile.ZipFile(io.BytesIO(dados)) as z:
        for n in z.namelist():
            if so(n): z.extract(n, pasta)   # extract já descarta caminhos absolutos e ..


if __name__ == '__main__':
    raiz = sys.argv[1]; d = lambda *p: (os.makedirs(os.path.join(raiz, *p), exist_ok=True), os.path.join(raiz, *p))[1]
    for p in PACOTES: extrai(baixa(MH.format(p)), d('data'))
    for t in TEXTURAS: extrai(baixa(f'https://ambientcg.com/get?file={t}_1K-JPG.zip'), d('tex'), lambda n: n.endswith('_Color.jpg'))
    for f in ('fgc_skeleton.blend', 'dragon.blend'):
        with open(os.path.join(d('oga'), f), 'wb') as o: o.write(baixa(OGA + f))
    extrai(baixa(OGA + '3dwolf_blend.zip'), d('oga', 'wolf'))
    with tempfile.TemporaryDirectory() as tmp:
        z = os.path.join(tmp, 'mpfb.zip'); open(z, 'wb').write(baixa(MPFB))
        subprocess.run([sys.executable, '-c', 'import bpy, sys; bpy.ops.extensions.package_install_files(filepath=sys.argv[-1], repo="user_default", enable_on_install=True); bpy.ops.wm.save_userpref()', z], check=True)
