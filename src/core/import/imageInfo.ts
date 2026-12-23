export interface ImageInfo {
  mime: 'image/png' | 'image/webp' | 'image/jpeg';
  width: number;
  height: number;
}

/**
 * Tipo e tamanho de uma imagem só pelo cabeçalho, sem abrir a imagem: dá para
 * recusar uma gigante antes de ela ocupar a memória. Null se não for PNG, WebP nem JPEG.
 */
export function readImageInfo(b: Uint8Array): ImageInfo | null {
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength);
  try {
    const found = png(v) ?? webp(v) ?? jpeg(v);
    return found && found.width > 0 && found.height > 0 ? found : null;
  } catch {
    return null; // cabeçalho cortado
  }
}

function png(v: DataView): ImageInfo | null {
  if (v.getUint32(0) !== 0x89504e47 || v.getUint32(4) !== 0x0d0a1a0a) return null;
  return { mime: 'image/png', width: v.getUint32(16), height: v.getUint32(20) };
}

function webp(v: DataView): ImageInfo | null {
  if (v.getUint32(0) !== 0x52494646 || v.getUint32(8) !== 0x57454250) return null;
  const size = (width: number, height: number): ImageInfo => ({ mime: 'image/webp', width, height });
  switch (v.getUint32(12)) {
    case 0x56503820: // "VP8 "
      return size(v.getUint16(26, true) & 0x3fff, v.getUint16(28, true) & 0x3fff);
    case 0x5650384c: { // "VP8L"
      const n = v.getUint32(21, true);
      return size((n & 0x3fff) + 1, ((n >>> 14) & 0x3fff) + 1);
    }
    case 0x56503858: // "VP8X"
      return size((v.getUint32(24, true) & 0xffffff) + 1, (v.getUint16(27, true) | (v.getUint8(29) << 16)) + 1);
    default:
      return null;
  }
}

function jpeg(v: DataView): ImageInfo | null {
  if (v.getUint16(0) !== 0xffd8) return null;
  for (let i = 2; ;) {
    if (v.getUint8(i) !== 0xff) return null;
    const marker = v.getUint8(i + 1);
    if (marker === 0xff) { i++; continue; }
    // SOF0 a SOF15, menos DHT (c4), JPG (c8) e DAC (cc).
    if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) {
      return { mime: 'image/jpeg', width: v.getUint16(i + 7), height: v.getUint16(i + 5) };
    }
    const len = v.getUint16(i + 2);
    if (len < 2) return null;
    i += 2 + len;
  }
}
