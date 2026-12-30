/** Enquadramento do retrato no passo "Imagem" do assistente de token. */
export const MAX_ZOOM = 5;
const OUT = 256;

export interface Framing {
  /** 1 = o maior quadrado que cabe na imagem. */
  zoom: number;
  /** Centro do recorte, em fração da largura e da altura (0 a 1). */
  cx: number;
  cy: number;
}

export const CENTERED: Framing = { zoom: 1, cx: 0.5, cy: 0.5 };

/** Mantém o zoom no limite e o recorte dentro da imagem. */
export function clampFraming(f: Framing, w: number, h: number): Framing {
  const zoom = Math.min(MAX_ZOOM, Math.max(1, f.zoom));
  const side = Math.min(w, h) / zoom;
  const clamp = (v: number, total: number) => Math.min(1 - side / 2 / total, Math.max(side / 2 / total, v));
  return { zoom, cx: clamp(f.cx, w), cy: clamp(f.cy, h) };
}

/** Quadrado da imagem original que vai para o token, em pixels. */
export function cropRect(f: Framing, w: number, h: number) {
  const c = clampFraming(f, w, h);
  const side = Math.min(w, h) / c.zoom;
  return { x: c.cx * w - side / 2, y: c.cy * h - side / 2, side };
}

export function drawCrop(canvas: HTMLCanvasElement, image: ImageBitmap, f: Framing) {
  const { x, y, side } = cropRect(f, image.width, image.height);
  const ctx = canvas.getContext('2d')!;
  ctx.imageSmoothingQuality = 'high';
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(image, x, y, side, side, 0, 0, canvas.width, canvas.height);
}

/** Recorte final como data URL WebP, de no máximo 256 px. */
export function cropImage(image: ImageBitmap, f: Framing): string {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = Math.max(1, Math.min(OUT, Math.round(cropRect(f, image.width, image.height).side)));
  drawCrop(canvas, image, f);
  const data = canvas.toDataURL('image/webp', 0.9);
  return data.startsWith('data:image/webp') ? data : canvas.toDataURL('image/png');
}
