// 흐름 체험 페이지용: jaricall.mjs가 쓰는 Node 기능(node:fs · node:crypto · Buffer · process)을 브라우저에서 같은 모양으로 흉내 낸다.
// 실서버와 다른 점: 비밀번호 해시(scrypt)는 SHA-256 반복으로 대신한다. 시연 데이터는 이 탭 메모리에만 있고 밖으로 나가지 않는다.
import SEEDS from './seeds.js';

export const process = { env: {} };

const enc = new TextEncoder(), dec = new TextDecoder();
const toHex = u8 => Array.from(u8, b => b.toString(16).padStart(2, '0')).join('');
const fromHex = h => new Uint8Array((h.match(/../g) || []).map(x => parseInt(x, 16)));

class Buf {
  constructor(u8) { this.u8 = u8; this.length = u8.length; }
  toString(e) { return e === 'hex' ? toHex(this.u8) : e === 'base64' ? btoa(String.fromCharCode(...this.u8)) : dec.decode(this.u8); }
}
export const Buffer = {
  from(v, e) {
    if (e === 'hex') return new Buf(fromHex(v));
    if (e === 'base64') return new Buf(Uint8Array.from(atob(v), c => c.charCodeAt(0)));
    return new Buf(enc.encode(String(v)));
  },
};

export function readFileSync(url) {
  if (String(url).endsWith('/seeds.json')) return JSON.stringify(SEEDS);
  throw new Error('시연 페이지에서 읽을 수 없는 파일: ' + url);
}

export function randomBytes(n) { return new Buf(crypto.getRandomValues(new Uint8Array(n))); }
export function randomInt(lo, hi) { const r = crypto.getRandomValues(new Uint32Array(1))[0]; return lo + (r % (hi - lo)); }
export function timingSafeEqual(a, b) {
  if (a.length !== b.length) throw new RangeError('Input buffers must have the same byte length');
  let d = 0; for (let i = 0; i < a.length; i++) d |= a.u8[i] ^ b.u8[i]; return d === 0;
}

/* ---------- SHA-256 (동기) ---------- */
const K = new Uint32Array([
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5, 0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3,
  0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174, 0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
  0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967, 0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13,
  0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85, 0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3, 0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208,
  0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2]);
function sha256(bytes) {
  const l = bytes.length, n = ((l + 9 + 63) >> 6) << 6, m = new Uint8Array(n);
  m.set(bytes); m[l] = 0x80;
  const dv = new DataView(m.buffer); dv.setUint32(n - 4, l * 8); dv.setUint32(n - 8, Math.floor(l / 0x20000000));
  const H = new Uint32Array([0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19]), W = new Uint32Array(64);
  const rot = (x, r) => (x >>> r) | (x << (32 - r));
  for (let o = 0; o < n; o += 64) {
    for (let i = 0; i < 16; i++) W[i] = dv.getUint32(o + i * 4);
    for (let i = 16; i < 64; i++) {
      const s0 = rot(W[i - 15], 7) ^ rot(W[i - 15], 18) ^ (W[i - 15] >>> 3), s1 = rot(W[i - 2], 17) ^ rot(W[i - 2], 19) ^ (W[i - 2] >>> 10);
      W[i] = (W[i - 16] + s0 + W[i - 7] + s1) | 0;
    }
    let [a, b, c, d, e, f, g, h] = H;
    for (let i = 0; i < 64; i++) {
      const t1 = (h + (rot(e, 6) ^ rot(e, 11) ^ rot(e, 25)) + ((e & f) ^ (~e & g)) + K[i] + W[i]) | 0;
      const t2 = ((rot(a, 2) ^ rot(a, 13) ^ rot(a, 22)) + ((a & b) ^ (a & c) ^ (b & c))) | 0;
      h = g; g = f; f = e; e = (d + t1) | 0; d = c; c = b; b = a; a = (t1 + t2) | 0;
    }
    H[0] += a; H[1] += b; H[2] += c; H[3] += d; H[4] += e; H[5] += f; H[6] += g; H[7] += h;
  }
  const out = new Uint8Array(32), ov = new DataView(out.buffer);
  H.forEach((v, i) => ov.setUint32(i * 4, v)); return out;
}
const bytesOf = v => v instanceof Buf ? v.u8 : v instanceof Uint8Array ? v : enc.encode(String(v));
export function createHash(alg) {
  if (alg !== 'sha256') throw new Error('sha256만 지원해요');
  const parts = [];
  return {
    update(v) { parts.push(bytesOf(v)); return this; },
    digest(e) {
      const all = new Uint8Array(parts.reduce((s, p) => s + p.length, 0)); let o = 0;
      for (const p of parts) { all.set(p, o); o += p.length; }
      const h = new Buf(sha256(all)); return e ? h.toString(e) : h;
    },
  };
}
// scrypt 대신: 같은 입력이면 같은 값이 나오는 SHA-256 반복 (시연용, 보안 목적 아님)
export function scryptSync(pw, salt, len) {
  let h = sha256(enc.encode(salt + ':' + pw));
  for (let i = 0; i < 64; i++) h = sha256(h);
  return new Buf(h.slice(0, len));
}
