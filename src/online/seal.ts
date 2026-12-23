import { x25519 } from '@noble/curves/ed25519.js';
import { xchacha20poly1305 } from '@noble/ciphers/chacha.js';
import { hkdf } from '@noble/hashes/hkdf.js';
import { sha256 } from '@noble/hashes/sha2.js';

/**
 * Criptografia da sala online. O canal do Realtime é público: qualquer um com o link
 * consegue escutar, então tudo que passa por ele vai fechado e a chave só vai para
 * quem o mestre aceita. Usa @noble (e não crypto.subtle) porque é síncrono e não
 * depende de a página estar em HTTPS, o que varia no app de desktop.
 */
export interface Keys { secret: Uint8Array; pub: Uint8Array }

const ABC = 'abcdefghijkmnpqrstuvwxyz23456789';
/** Chave pública de 32 bytes em base 32. */
export const KEY_CHARS = 52;

export function toBase32(bytes: Uint8Array): string {
  let out = '', acc = 0, bits = 0;
  for (const b of bytes) {
    acc = (acc << 8) | b;
    bits += 8;
    while (bits >= 5) { bits -= 5; out += ABC[(acc >> bits) & 31]; }
    acc &= (1 << bits) - 1;
  }
  return bits ? out + ABC[(acc << (5 - bits)) & 31] : out;
}

/** Lê uma chave de 32 bytes; null se o texto não for exatamente uma. */
export function keyFromBase32(text: unknown): Uint8Array | null {
  if (typeof text !== 'string' || text.length !== KEY_CHARS) return null;
  const out = new Uint8Array(32);
  let acc = 0, bits = 0, n = 0;
  for (const ch of text) {
    const v = ABC.indexOf(ch);
    if (v < 0) return null;
    acc = (acc << 5) | v;
    bits += 5;
    if (bits >= 8) { bits -= 8; out[n++] = acc >> bits; acc &= (1 << bits) - 1; }
  }
  return toBase32(out) === text ? out : null;
}

const utf8 = new TextEncoder();
const text = new TextDecoder();

function toBase64(bytes: Uint8Array): string {
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}

const random = (n: number) => crypto.getRandomValues(new Uint8Array(n));

export function newKeys(secret: Uint8Array = random(32)): Keys {
  return { secret, pub: x25519.getPublicKey(secret) };
}

export const newRoomKey = () => random(32);

/** Id público de um jogador: sai da chave dele, então ninguém consegue usar o id de outro. */
export const idOf = (pub: Uint8Array) => toBase32(sha256(pub)).slice(0, 26);
/** Nome do canal: não revela o convite. */
export const topicOf = (roomPub: Uint8Array) => toBase32(sha256(new Uint8Array([...utf8.encode('atlas-sala:'), ...roomPub]))).slice(0, 26);

/** Chaves entre o mestre e um jogador, uma para cada sentido. Falha se a chave do outro for inválida. */
export function pairKeys(mySecret: Uint8Array, theirPub: Uint8Array, roomPub: Uint8Array, playerPub: Uint8Array) {
  const shared = x25519.getSharedSecret(mySecret, theirPub);
  const salt = new Uint8Array([...roomPub, ...playerPub]);
  const derive = (way: string) => hkdf(sha256, shared, salt, utf8.encode(`atlas-sala v1 ${way}`), 32);
  return { up: derive('up'), down: derive('down') };
}

export function seal(key: Uint8Array, value: unknown): string {
  const nonce = random(24);
  const box = xchacha20poly1305(key, nonce).encrypt(utf8.encode(JSON.stringify(value)));
  const out = new Uint8Array(nonce.length + box.length);
  out.set(nonce);
  out.set(box, nonce.length);
  return toBase64(out);
}

/** Abre uma mensagem; null se foi feita com outra chave ou alterada. */
export function open(key: Uint8Array, box: unknown): unknown {
  if (typeof box !== 'string') return null;
  try {
    const raw = Uint8Array.from(atob(box), (c) => c.charCodeAt(0));
    return JSON.parse(text.decode(xchacha20poly1305(key, raw.subarray(0, 24)).decrypt(raw.subarray(24))));
  } catch {
    return null;
  }
}

const REPLAY_WINDOW = 2000;

/** Recusa mensagens repetidas por alguém que gravou o canal. Tolera entrega fora de ordem. */
export class ReplayGuard {
  private seen = new Set<number>();
  private max: number;
  constructor(private floor = 0) { this.max = floor; }

  accept(n: unknown): boolean {
    if (typeof n !== 'number' || !Number.isSafeInteger(n) || n <= this.floor || this.seen.has(n)) return false;
    this.seen.add(n);
    if (n > this.max) {
      this.max = n;
      this.floor = Math.max(this.floor, n - REPLAY_WINDOW);
      if (this.seen.size > REPLAY_WINDOW * 2) for (const k of this.seen) if (k <= this.floor) this.seen.delete(k);
    }
    return true;
  }
}

/** Contador crescente, que continua crescendo depois de recarregar a página. */
export function counter() {
  let n = Date.now();
  return { next: () => ++n, get last() { return n; } };
}
