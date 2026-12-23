import type { MapDocument } from '../core/doc/MapDocument';
import { attachBackground, parseUvtt, type UvttImport } from '../core/import/uvtt';

const MAX_BYTES = 150 * 1024 * 1024;
/** Maior lado da imagem guardada: texturas maiores falham em celulares. */
const MAX_SIDE = 4096;
/**
 * Tamanho da imagem dentro do mapa (em base64, um terço a mais). Cabe no limite
 * por imagem do arquivo e deixa espaço para dois mapas destes na nuvem (8 MB).
 */
const MAX_IMAGE_BYTES = 2_200_000;
const QUALITIES = [0.88, 0.7];

/** Lê um mapa pronto (.dd2vtt, .uvtt ou .df2vtt) e devolve o mapa com a imagem de fundo. */
export async function readUvttFile(file: File): Promise<{ doc: MapDocument; counts: UvttImport['counts'] }> {
  if (file.size > MAX_BYTES) throw new Error('O arquivo é grande demais (máximo de 150 MB).');
  const { doc, image, size, counts } = parseUvtt(await file.text(), file.name);
  attachBackground(doc, await shrink(new Blob([image.bytes as BlobPart], { type: image.mime })), size.w, size.h);
  return { doc, counts };
}

/** Regrava a imagem com no máximo 4096 px de lado e ~2 MB. */
async function shrink(blob: Blob): Promise<string> {
  const bitmap = await createImageBitmap(blob).catch(() => { throw new Error('Não foi possível ler a imagem do mapa.'); });
  try {
    const canvas = document.createElement('canvas');
    for (let k = Math.min(1, MAX_SIDE / Math.max(bitmap.width, bitmap.height)); ;) {
      canvas.width = Math.max(1, Math.round(bitmap.width * k));
      canvas.height = Math.max(1, Math.round(bitmap.height * k));
      const ctx = canvas.getContext('2d')!;
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
      let size = 0;
      for (const q of QUALITIES) {
        let out = await encode(canvas, 'image/webp', q);
        // O Safari não grava WebP.
        if (out.type !== 'image/webp') out = await encode(canvas, 'image/jpeg', q);
        if (out.size <= MAX_IMAGE_BYTES) return dataUrl(out);
        size = out.size;
      }
      // Ainda grande: reduz na proporção do que sobrou (o tamanho acompanha a área).
      k *= Math.min(0.9, Math.sqrt(MAX_IMAGE_BYTES / size) * 0.95);
    }
  } finally {
    bitmap.close();
  }
}

/** Sem travar a tela: o navegador grava a imagem em segundo plano. */
function encode(canvas: HTMLCanvasElement, type: string, quality: number): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('Não foi possível preparar a imagem do mapa.'))), type, quality);
  });
}

function dataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(r.result as string);
    r.onerror = () => reject(new Error('Não foi possível preparar a imagem do mapa.'));
    r.readAsDataURL(blob);
  });
}
