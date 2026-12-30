import { IMAGE_MAX_CHARS } from '../online/cards';

const MAX_SIDE = 512;
const MAX_BYTES = 15 * 1024 * 1024;
/** Tamanho, em células, do lado maior de uma imagem recém-importada. */
const DEFAULT_CELLS = 2;

export interface ImportedImage {
  name: string;
  data: string;
  w: number;
  h: number;
}

/**
 * Lê uma imagem do usuário, reduz para no máximo 512 px no lado maior e
 * devolve como data URL WebP (mantém a transparência e ocupa pouco no arquivo).
 */
export async function readImageAsset(file: File): Promise<ImportedImage> {
  if (!/^image\/(png|webp|jpeg)$/.test(file.type)) throw new Error('Use uma imagem PNG, WebP ou JPEG.');
  if (file.size > MAX_BYTES) throw new Error('A imagem é grande demais (máximo de 15 MB).');
  const bitmap = await createImageBitmap(file);
  const k = Math.min(1, MAX_SIDE / Math.max(bitmap.width, bitmap.height));
  const w = Math.max(1, Math.round(bitmap.width * k));
  const h = Math.max(1, Math.round(bitmap.height * k));
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(bitmap, 0, 0, w, h);
  bitmap.close();
  let data = canvas.toDataURL('image/webp', 0.9);
  if (!data.startsWith('data:image/webp')) data = canvas.toDataURL('image/png');
  const longest = Math.max(w, h);
  const name = file.name.replace(/\.[^.]+$/, '').slice(0, 40) || 'Imagem';
  return {
    name,
    data,
    w: Math.round((DEFAULT_CELLS * w) / longest * 100) / 100,
    h: Math.round((DEFAULT_CELLS * h) / longest * 100) / 100,
  };
}

const TOKEN_SIDE = 256;

/** Abre a imagem escolhida para o assistente de token enquadrar (mesmas regras de tipo e tamanho). */
export async function openImage(file: File): Promise<ImageBitmap> {
  if (!/^image\/(png|webp|jpeg)$/.test(file.type)) throw new Error('Use uma imagem PNG, WebP ou JPEG.');
  if (file.size > MAX_BYTES) throw new Error('A imagem é grande demais (máximo de 15 MB).');
  return createImageBitmap(file).catch(() => { throw new Error('Não foi possível ler a imagem.'); });
}

/**
 * Retrato de token: recorta o centro da imagem num quadrado de 256 px
 * (o token mostra um círculo dentro dele) e devolve como data URL WebP.
 */
export async function readTokenImage(file: File): Promise<{ name: string; data: string }> {
  if (!/^image\/(png|webp|jpeg)$/.test(file.type)) throw new Error('Use uma imagem PNG, WebP ou JPEG.');
  if (file.size > MAX_BYTES) throw new Error('A imagem é grande demais (máximo de 15 MB).');
  const bitmap = await createImageBitmap(file);
  const side = Math.min(bitmap.width, bitmap.height);
  const out = Math.min(TOKEN_SIDE, side);
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = out;
  const ctx = canvas.getContext('2d')!;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(bitmap, (bitmap.width - side) / 2, (bitmap.height - side) / 2, side, side, 0, 0, out, out);
  bitmap.close();
  let data = canvas.toDataURL('image/webp', 0.9);
  if (!data.startsWith('data:image/webp')) data = canvas.toDataURL('image/png');
  return { name: file.name.replace(/\.[^.]+$/, '').slice(0, 40) || 'Retrato', data };
}

const CARD_SIDES = [1600, 1200, 900, 640];

/**
 * Imagem de um cartão de revelação: grande o bastante para uma TV, mas leve para ir
 * pela sala online. Diminui até caber.
 */
export async function readCardImage(file: File): Promise<string> {
  if (!/^image\/(png|webp|jpeg)$/.test(file.type)) throw new Error('Use uma imagem PNG, WebP ou JPEG.');
  if (file.size > MAX_BYTES) throw new Error('A imagem é grande demais (máximo de 15 MB).');
  const bitmap = await createImageBitmap(file);
  try {
    for (const side of CARD_SIDES) {
      const k = Math.min(1, side / Math.max(bitmap.width, bitmap.height));
      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.round(bitmap.width * k));
      canvas.height = Math.max(1, Math.round(bitmap.height * k));
      const ctx = canvas.getContext('2d')!;
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
      let data = canvas.toDataURL('image/webp', 0.82);
      if (!data.startsWith('data:image/webp')) {
        // Sem WebP no navegador: JPEG, com o fundo escuro do cartão no lugar da transparência.
        ctx.globalCompositeOperation = 'destination-over';
        ctx.fillStyle = '#14110d';
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        data = canvas.toDataURL('image/jpeg', 0.85);
      }
      if (data.length <= IMAGE_MAX_CHARS) return data;
    }
    throw new Error('Não consegui reduzir esta imagem. Tente outra.');
  } finally {
    bitmap.close();
  }
}
