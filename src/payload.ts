import { WalletAdapterError } from './errors.ts';
import type { SignDataOptions, SignedDataResult, SignedTransactionResult, WalletAccount } from './types.ts';

const SIGNATURE_OFFSET = 8;
const SIGNER_OFFSET = 72;
/** ここから後ろは、署名しても変わらない。 */
const BODY_OFFSET = 104;
const VERSION_OFFSET = 108;
const NETWORK_OFFSET = 109;
const TYPE_OFFSET = 110;
const DEADLINE_OFFSET = 120;
const HEADER_SIZE = 128;

const ADDRESS_SIZE = 24;
const TRANSFER_TYPE = 0x4154;
const TRANSFER_BODY_SIZE = 32;
/** SSS で使う転送のメッセージの上限から、先頭の 0x00 を除いた長さ。 */
const MAX_MESSAGE_SIZE = 1023;
export const MAX_KUSABIT_DATA_SIZE = 2048;
/** Kusabit Wallet の署名対象のうち、署名者の公開鍵の位置。 */
const DATA_SIGNER_OFFSET = 68;
const BASE32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

const toHex = (bytes: Uint8Array): string =>
  Array.from(bytes, byte => byte.toString(16).padStart(2, '0')).join('').toUpperCase();

const fromHex = (hex: string): Uint8Array =>
  Uint8Array.from({ length: hex.length / 2 }, (_, index) => parseInt(hex.slice(index * 2, index * 2 + 2), 16));

/** Hex がトランザクション1件分として読めれば、バイト列を返す。 */
function parseTransaction(payload: unknown): Uint8Array | undefined {
  if (typeof payload !== 'string' || payload.length % 2 !== 0 || !/^[0-9A-Fa-f]+$/.test(payload)) return undefined;
  const bytes = fromHex(payload);
  if (bytes.length < HEADER_SIZE) return undefined;
  return new DataView(bytes.buffer).getUint32(0, true) === bytes.length ? bytes : undefined;
}

/** 未署名ペイロードを検査し、ウォレットへ渡す形（大文字の Hex）で返す。 */
export function checkUnsignedPayload(payload: string, account: WalletAccount): string {
  const bytes = parseTransaction(payload);
  if (!bytes) throw new WalletAdapterError('INVALID_PAYLOAD', 'ペイロードがトランザクションの Hex ではありません');
  if (bytes[NETWORK_OFFSET] !== account.networkType) {
    throw new WalletAdapterError('INVALID_PAYLOAD', 'ペイロードのネットワークがアカウントと異なります');
  }
  return payload.toUpperCase();
}

/** 署名結果が、要求したトランザクションとアカウントのものであることを確かめる。 */
export function checkSignedPayload(signed: unknown, unsigned: string, account: WalletAccount): SignedTransactionResult {
  const bytes = parseTransaction(signed);
  if (!bytes) throw new WalletAdapterError('INVALID_RESPONSE', 'ウォレットが署名済みトランザクションを返しませんでした');
  const payload = toHex(bytes);
  const signerPublicKey = toHex(bytes.subarray(SIGNER_OFFSET, BODY_OFFSET));
  const isSigned = bytes.subarray(SIGNATURE_OFFSET, SIGNER_OFFSET).some(byte => byte !== 0);
  if (payload.slice(BODY_OFFSET * 2) !== unsigned.slice(BODY_OFFSET * 2) || signerPublicKey !== account.publicKey || !isSigned) {
    throw new WalletAdapterError('RESULT_MISMATCH', '署名結果が、要求した内容またはアカウントと一致しません');
  }
  return { payload, signerPublicKey };
}

function decodeAddress(address: string): Uint8Array {
  const bytes = new Uint8Array(ADDRESS_SIZE);
  let buffer = 0;
  let bits = 0;
  let index = 0;
  for (const char of address) {
    buffer = ((buffer << 5) | BASE32.indexOf(char)) & 0xfff;
    bits += 5;
    if (bits >= 8) {
      bits -= 8;
      bytes[index++] = buffer >> bits;
    }
  }
  return bytes;
}

/** データと nonce を検査し、nonce を返す。 */
export function checkData(data: unknown, options: unknown, maxSize: number): string {
  const nonce = typeof options === 'object' && options !== null && 'nonce' in options ? options.nonce : undefined;
  if (typeof nonce !== 'string' || !/^[A-Za-z0-9_-]{22,64}$/.test(nonce)) {
    throw new WalletAdapterError('INVALID_PAYLOAD', 'nonce は A-Z a-z 0-9 - _ の22〜64文字にしてください');
  }
  const encoded = new TextEncoder().encode(typeof data === 'string' ? data : '');
  if (encoded.length < 1 || encoded.length > maxSize) {
    throw new WalletAdapterError('INVALID_PAYLOAD', `データは UTF-8 で1〜${maxSize}バイトの文字列にしてください`);
  }
  // 不正なサロゲートは別の文字に置き換わり、渡されたデータと異なるものに署名してしまう。
  if (new TextDecoder('utf-8', { ignoreBOM: true }).decode(encoded) !== data) {
    throw new WalletAdapterError('INVALID_PAYLOAD', 'データを UTF-8 で表せません');
  }
  return nonce;
}

/** Kusabit Wallet のデータ署名が、要求したデータ、nonce、アカウントのものであることを確かめる。 */
export function checkSignedData(signed: unknown, data: string, nonce: string, account: WalletAccount): SignedDataResult {
  const { version, payload, signature, signerPublicKey } = signed as Record<string, unknown>;
  const isHex = (value: unknown, pattern: RegExp): value is string => typeof value === 'string' && pattern.test(value);
  if (
    version !== 1 ||
    !isHex(payload, /^(?:[0-9A-Fa-f]{2})+$/) ||
    !isHex(signature, /^[0-9A-Fa-f]{128}$/) ||
    !isHex(signerPublicKey, /^[0-9A-Fa-f]{64}$/)
  ) {
    throw new WalletAdapterError('INVALID_RESPONSE', 'ウォレットが返したデータ署名の形式が不正です');
  }
  const result = {
    type: 'kusabit' as const,
    version: 1 as const,
    payload: payload.toUpperCase(),
    signature: signature.toUpperCase(),
    signerPublicKey: signerPublicKey.toUpperCase(),
  };
  // 署名対象の末尾は、nonce の長さと値、種類 0x00、データの長さと値の順に並ぶ。
  const encoder = new TextEncoder();
  const encoded = encoder.encode(data);
  const tail = toHex(Uint8Array.from([
    nonce.length, ...encoder.encode(nonce), 0, encoded.length & 0xff, encoded.length >> 8, ...encoded,
  ]));
  if (
    result.signerPublicKey !== account.publicKey ||
    result.payload.slice(DATA_SIGNER_OFFSET * 2, DATA_SIGNER_OFFSET * 2 + 64) !== account.publicKey ||
    !result.payload.endsWith(tail) ||
    /^0+$/.test(result.signature)
  ) {
    throw new WalletAdapterError('RESULT_MISMATCH', '署名結果が、要求した内容またはアカウントと一致しません');
  }
  return result;
}

/**
 * nonce、改行、データを入れた自分宛ての転送を作る。
 * 第三者がアナウンスしても受理されないよう、手数料は0、有効期限は常に過去とする。
 */
export function createDataPayload(data: string, options: SignDataOptions, account: WalletAccount): string {
  const nonceSize = typeof options?.nonce === 'string' ? options.nonce.length : 0;
  const nonce = checkData(data, options, MAX_MESSAGE_SIZE - nonceSize - 1);
  const encoded = new TextEncoder().encode(`${nonce}\n${data}`);

  const messageSize = 1 + encoded.length; // 先頭の 0x00 は平文メッセージを表す
  const bytes = new Uint8Array(HEADER_SIZE + TRANSFER_BODY_SIZE + messageSize);
  const view = new DataView(bytes.buffer);
  view.setUint32(0, bytes.length, true);
  bytes.set(fromHex(account.publicKey), SIGNER_OFFSET);
  bytes[VERSION_OFFSET] = 1;
  bytes[NETWORK_OFFSET] = account.networkType;
  view.setUint16(TYPE_OFFSET, TRANSFER_TYPE, true);
  bytes[DEADLINE_OFFSET] = 1;
  bytes.set(decodeAddress(account.address), HEADER_SIZE);
  view.setUint16(HEADER_SIZE + ADDRESS_SIZE, messageSize, true);
  bytes.set(encoded, HEADER_SIZE + TRANSFER_BODY_SIZE + 1);
  return toHex(bytes);
}
