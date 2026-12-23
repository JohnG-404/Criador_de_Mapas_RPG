"""Reduz as capturas de tools/capturas.mjs e junta os quadros do GIF em docs/imagens."""
import sys
from pathlib import Path

from PIL import Image

origem = Path(sys.argv[1])
destino = Path(__file__).resolve().parent.parent / "docs" / "imagens"
destino.mkdir(parents=True, exist_ok=True)

for nome in ("editor-2d", "vista-3d", "nevoa", "jogadores"):
    img = Image.open(origem / f"{nome}.png").convert("RGB")
    largura = 1600
    img = img.resize((largura, round(img.height * largura / img.width)), Image.LANCZOS)
    img.save(destino / f"{nome}.webp", quality=82, method=6)

quadros = []
for arq in sorted(origem.glob("quadro-*.png")):
    img = Image.open(arq).convert("RGB")
    quadros.append(img.resize((760, round(img.height * 760 / img.width)), Image.LANCZOS))

# Uma paleta só para todos os quadros: evita cintilar e deixa o arquivo menor.
amostra = Image.new("RGB", (quadros[0].width, quadros[0].height * 4))
for i in range(4):
    amostra.paste(quadros[i * (len(quadros) - 1) // 3], (0, i * quadros[0].height))
paleta = amostra.quantize(colors=255, method=Image.Quantize.MEDIANCUT)
quadros = [q.quantize(palette=paleta, dither=Image.Dither.NONE) for q in quadros]
quadros[0].save(destino / "demo.gif", save_all=True, append_images=quadros[1:], duration=180, loop=0, optimize=True)

for arq in sorted(destino.iterdir()):
    print(f"{arq.name}: {arq.stat().st_size / 1024:.0f} KB")
