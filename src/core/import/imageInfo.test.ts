import { describe, expect, it } from 'vitest';
import { readImageInfo } from './imageInfo';

const bytes = (...parts: (string | number[])[]) => Uint8Array.from(parts.flatMap((p) => (typeof p === 'string' ? [...p].map((c) => c.charCodeAt(0)) : p)));

describe('tamanho da imagem pelo cabeçalho', () => {
  it('WebP com perda, sem perda e estendido', () => {
    expect(readImageInfo(bytes('RIFF', [0, 0, 0, 0], 'WEBPVP8 ', [0, 0, 0, 0, 0, 0, 0, 0x9d, 0x01, 0x2a, 0x80, 0x02, 0xe0, 0x01]))).toEqual({ mime: 'image/webp', width: 640, height: 480 });
    // 14 bits de largura-1 e 14 de altura-1.
    const v = (640 - 1) | ((480 - 1) << 14);
    expect(readImageInfo(bytes('RIFF', [0, 0, 0, 0], 'WEBPVP8L', [0, 0, 0, 0, 0x2f, v & 255, (v >> 8) & 255, (v >> 16) & 255, (v >> 24) & 255, 0, 0, 0]))).toEqual({ mime: 'image/webp', width: 640, height: 480 });
    expect(readImageInfo(bytes('RIFF', [0, 0, 0, 0], 'WEBPVP8X', [10, 0, 0, 0, 0, 0, 0, 0, 0x7f, 0x02, 0, 0xdf, 0x01, 0]))).toEqual({ mime: 'image/webp', width: 640, height: 480 });
  });

  it('JPEG, pulando os blocos antes do tamanho', () => {
    expect(readImageInfo(bytes([0xff, 0xd8, 0xff, 0xe0, 0, 4, 1, 2, 0xff, 0xc2, 0, 11, 8, 0x01, 0xe0, 0x02, 0x80, 3]))).toEqual({ mime: 'image/jpeg', width: 640, height: 480 });
  });

  it('recusa outros formatos e arquivos cortados', () => {
    expect(readImageInfo(bytes('GIF89a', new Array(40).fill(0)))).toBeNull();
    expect(readImageInfo(bytes('RIFF', [0, 0, 0, 0], 'WEBPVP8 '))).toBeNull();
    expect(readImageInfo(bytes([0xff, 0xd8, 0xff, 0xe0, 0, 0]))).toBeNull();
    expect(readImageInfo(new Uint8Array())).toBeNull();
  });
});
