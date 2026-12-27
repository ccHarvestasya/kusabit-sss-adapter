// 動作調査用の未署名トランザクションの生成と、署名結果の検査。
// 送金を伴わないよう、自分宛て・モザイクなしの転送だけを作る。

export const TESTNET = 152;
const TESTNET_EPOCH_SECONDS = 1667250467;
export const TESTNET_GENERATION_HASH = "49D6E1CE276A85B70EAFE52349AACCA389302E7A9754BCF1221E79494FC665A4";

const HEADER_SIZE = 128; // トランザクション共通ヘッダー
const BODY_OFFSET = 104; // 署名と署名者公開鍵より後ろ。署名しても変わらない範囲
const EMBEDDED_HEADER_SIZE = 48;
const TRANSFER = 0x4154;
const AGGREGATE_COMPLETE = 0x4141;

export const toHex = bytes => Array.from(bytes, b => b.toString(16).padStart(2, "0")).join("").toUpperCase();

export function fromHex(hex) {
  if (typeof hex !== "string" || hex.length % 2 || !/^[0-9a-f]*$/i.test(hex)) throw new Error("Hex 文字列ではありません");
  return Uint8Array.from(hex.match(/../g) || [], pair => parseInt(pair, 16));
}

export function decodeAddress(address) {
  const text = address.replace(/-/g, "").toUpperCase();
  if (!/^[A-Z2-7]{39}$/.test(text)) throw new Error("アドレスの形式が不正です");
  const out = new Uint8Array(24);
  let buffer = 0, bits = 0, index = 0;
  for (const char of text) {
    buffer = (buffer << 5 | "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567".indexOf(char)) & 0xfff;
    bits += 5;
    if (bits >= 8) {
      bits -= 8;
      out[index++] = buffer >> bits & 0xff;
    }
  }
  return out;
}

export function sha3_256(input) {
  const MASK = (1n << 64n) - 1n;
  const rotate = (value, n) => n ? (value << n | value >> 64n - n) & MASK : value;
  const rate = 136;
  const padded = new Uint8Array((Math.floor(input.length / rate) + 1) * rate);
  padded.set(input);
  padded[input.length] ^= 0x06;
  padded[padded.length - 1] ^= 0x80;
  const view = new DataView(padded.buffer);
  const s = new Array(25).fill(0n);
  for (let offset = 0; offset < padded.length; offset += rate) {
    for (let i = 0; i < rate / 8; i++) s[i] ^= view.getBigUint64(offset + i * 8, true);
    let lfsr = 1;
    for (let round = 0; round < 24; round++) {
      const c = [0, 1, 2, 3, 4].map(x => s[x] ^ s[x + 5] ^ s[x + 10] ^ s[x + 15] ^ s[x + 20]);
      for (let i = 0; i < 25; i++) s[i] ^= c[(i + 4) % 5] ^ rotate(c[(i + 1) % 5], 1n);
      let x = 1, y = 0, current = s[1];
      for (let t = 0; t < 24; t++) {
        [x, y] = [y, (2 * x + 3 * y) % 5];
        const next = s[x + 5 * y];
        s[x + 5 * y] = rotate(current, BigInt((t + 1) * (t + 2) / 2 % 64));
        current = next;
      }
      for (let row = 0; row < 25; row += 5) {
        const r = s.slice(row, row + 5);
        for (let i = 0; i < 5; i++) s[row + i] = r[i] ^ (~r[(i + 1) % 5] & MASK & r[(i + 2) % 5]);
      }
      for (let j = 0; j < 7; j++) {
        if (lfsr & 1) s[0] ^= 1n << BigInt((1 << j) - 1);
        lfsr = lfsr << 1 ^ (lfsr & 0x80 ? 0x171 : 0);
      }
    }
  }
  const out = new DataView(new ArrayBuffer(32));
  for (let i = 0; i < 4; i++) out.setBigUint64(i * 8, s[i], true);
  return new Uint8Array(out.buffer);
}

function transferBody(address, message) {
  const text = new TextEncoder().encode("\0" + message);
  const body = new Uint8Array(32 + text.length);
  body.set(decodeAddress(address));
  new DataView(body.buffer).setUint16(24, text.length, true);
  body.set(text, 32);
  return body;
}

function transaction(type, version, publicKey, body, now) {
  const bytes = new Uint8Array(HEADER_SIZE + body.length);
  const view = new DataView(bytes.buffer);
  view.setUint32(0, bytes.length, true);
  bytes.set(fromHex(publicKey), 72);
  bytes[108] = version;
  bytes[109] = TESTNET;
  view.setUint16(110, type, true);
  view.setBigUint64(112, BigInt(bytes.length * 100), true);
  view.setBigUint64(120, BigInt(now - TESTNET_EPOCH_SECONDS * 1000 + 2 * 60 * 60 * 1000), true);
  bytes.set(body, HEADER_SIZE);
  return toHex(bytes);
}

export const createTransfer = ({ address, publicKey }, message, now = Date.now()) =>
  transaction(TRANSFER, 1, publicKey, transferBody(address, message), now);

// データ署名の代用。アナウンスされても受理されないよう、手数料を0、有効期限を過去にする。
export function createDataTransfer(account, data) {
  const bytes = fromHex(createTransfer(account, data));
  bytes.fill(0, 112, HEADER_SIZE);
  bytes[120] = 1;
  return toHex(bytes);
}

export function createAggregate({ address, publicKey }, message, now = Date.now()) {
  const body = transferBody(address, message);
  const size = EMBEDDED_HEADER_SIZE + body.length;
  const inner = new Uint8Array(size);
  const view = new DataView(inner.buffer);
  view.setUint32(0, size, true);
  inner.set(fromHex(publicKey), 8);
  inner[44] = 1;
  inner[45] = TESTNET;
  view.setUint16(46, TRANSFER, true);
  inner.set(body, EMBEDDED_HEADER_SIZE);

  const paddedSize = Math.ceil(size / 8) * 8;
  const aggregate = new Uint8Array(40 + paddedSize);
  aggregate.set(sha3_256(inner)); // 内部トランザクションが1件なので、そのハッシュがマークルルートになる
  new DataView(aggregate.buffer).setUint32(32, paddedSize, true);
  aggregate.set(inner, 40);
  return transaction(AGGREGATE_COMPLETE, 3, publicKey, aggregate, now);
}

// 検証できない環境では null を返す。
export async function verifySignature(publicKey, signature, data) {
  try {
    const key = await crypto.subtle.importKey("raw", fromHex(publicKey), "Ed25519", false, ["verify"]);
    return await crypto.subtle.verify("Ed25519", key, fromHex(signature), data);
  } catch {
    return null;
  }
}

export async function inspectSigned(request, response, publicKey) {
  if (typeof response !== "string") return { hex: false };
  let signed;
  try { signed = fromHex(response); } catch { return { hex: false }; }
  const original = fromHex(request);
  if (signed.length < HEADER_SIZE) return { hex: true, length: signed.length, expectedLength: original.length };
  const type = signed[110] | signed[111] << 8;
  // アグリゲートの署名対象は内部トランザクションのハッシュまで。v3 以降はその次のサイズ欄も含む。
  const end = type === AGGREGATE_COMPLETE ? HEADER_SIZE + (signed[108] >= 3 ? 36 : 32) : signed.length;
  const signer = toHex(signed.slice(72, 104));
  const signature = toHex(signed.slice(8, 72));
  const target = new Uint8Array([...fromHex(TESTNET_GENERATION_HASH), ...signed.slice(108, end)]);
  return {
    hex: true,
    upperCase: response === response.toUpperCase(),
    length: signed.length,
    expectedLength: original.length,
    version: signed[108],
    expectedVersion: original[108],
    bodyMatches: toHex(signed.slice(BODY_OFFSET)) === toHex(original.slice(BODY_OFFSET)),
    signerMatches: signer === publicKey.toUpperCase(),
    signaturePresent: /[^0]/.test(signature),
    signatureValid: await verifySignature(signer, signature, target)
  };
}
