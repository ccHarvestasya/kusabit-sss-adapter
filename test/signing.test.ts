import assert from 'node:assert/strict';
import { afterEach, describe, test } from 'node:test';
import { CatapultError } from '@kusabist/catapult-client';
import { Verifier } from 'symbol-sdk/symbol';
import { PublicKey, Signature, utils } from 'symbol-sdk';
import { detectWallets, WalletAdapterError } from '../src/index.ts';
import type { WalletAdapter, WalletAdapterErrorCode } from '../src/index.ts';
import {
  TESTNET, clearPage, createAccount, createAggregate, createKusabit, createSignedDataPayload, createSss, createTransfer,
  isValidSignature, kusabitError, parse, setPage, signData, signPayload,
} from './helpers.ts';

const account = createAccount('11');
const other = createAccount('22');
const transfer = createTransfer(account, 'hello');
const nonce = 'abcdefghijklmnopqrst-_';

const failsWith = (code: WalletAdapterErrorCode, cause?: unknown) => (error: unknown) => {
  assert.ok(error instanceof WalletAdapterError);
  assert.equal(error.code, code);
  if (cause !== undefined) {
    // Kusabit Wallet の元のエラーは、公式クライアントの CatapultError の cause に入る。
    assert.equal(error.cause instanceof CatapultError ? error.cause.cause : error.cause, cause);
  }
  return true;
};

async function openKusabit() {
  const wallet = createKusabit(account);
  clearPage();
  setPage({ catapult: wallet.api });
  const [adapter] = await detectWallets();
  return { wallet, adapter: adapter as WalletAdapter, returns: (value: unknown) => { wallet.sign = async () => value; } };
}

async function openSss() {
  const wallet = createSss(account);
  clearPage();
  setPage({ installedSSS: true, SSS: wallet.api });
  const [adapter] = await detectWallets();
  return { wallet, adapter: adapter as WalletAdapter, returns: (value: unknown) => { wallet.sign = async () => ({ payload: value }); } };
}

const wallets = { 'Kusabit Wallet': openKusabit, SSS: openSss };

afterEach(clearPage);

test('両ウォレットで同じ形の署名結果を返す', async () => {
  for (const payload of [transfer, createAggregate(account, 'hello')]) {
    const results = [];
    for (const open of Object.values(wallets)) results.push(await (await open()).adapter.signTransaction(payload));
    assert.deepEqual(results[0], results[1]);
    assert.deepEqual(Object.keys(results[0]!).sort(), ['payload', 'signerPublicKey']);
    assert.equal(results[0]!.signerPublicKey, account.info.publicKey);
    assert.ok(isValidSignature(results[0]!.payload));
  }
});

for (const [name, open] of Object.entries(wallets)) {
  describe(`${name} の署名`, () => {
    test('別のトランザクションの署名は RESULT_MISMATCH', async () => {
      const { adapter, returns } = await open();
      returns(signPayload(account, createTransfer(account, 'previous')));
      await assert.rejects(adapter.signTransaction(transfer), failsWith('RESULT_MISMATCH'));
    });

    test('別のアカウントの署名は RESULT_MISMATCH', async () => {
      const { adapter, returns } = await open();
      returns(signPayload(other, transfer));
      await assert.rejects(adapter.signTransaction(transfer), failsWith('RESULT_MISMATCH'));
    });

    test('署名されていない結果は RESULT_MISMATCH', async () => {
      const { adapter, returns } = await open();
      returns(transfer);
      await assert.rejects(adapter.signTransaction(transfer), failsWith('RESULT_MISMATCH'));
    });

    test('読めない結果は INVALID_RESPONSE', async () => {
      const { adapter, returns } = await open();
      for (const value of ['', 'ZZ', transfer.slice(2), 1, {}]) {
        returns(value);
        await assert.rejects(adapter.signTransaction(transfer), failsWith('INVALID_RESPONSE'));
      }
    });

    test('不正なペイロードではウォレットを呼ばない', async () => {
      const { wallet, adapter } = await open();
      const invalid = ['', 'ZZ', `0x${transfer}`, transfer.slice(0, -2), `${transfer}00`, transfer.slice(0, 100),
        createTransfer(account, 'hello', 'mainnet'), undefined as unknown as string];
      for (const payload of invalid) {
        await assert.rejects(adapter.signTransaction(payload), failsWith('INVALID_PAYLOAD'));
      }
      assert.equal(wallet.requests.length, 0);
    });

    test('文字列の reject、同期例外、undefined は SIGN_FAILED', async () => {
      const { wallet, adapter } = await open();
      const message = 'ERROR: The transaction was not signed.';
      wallet.sign = () => Promise.reject(message);
      await assert.rejects(adapter.signTransaction(transfer), failsWith('SIGN_FAILED', message));
      const thrown = new Error('thrown');
      wallet.sign = () => { throw thrown; };
      await assert.rejects(adapter.signTransaction(transfer), failsWith('SIGN_FAILED', thrown));
      wallet.sign = (() => undefined) as unknown as typeof wallet.sign;
      await assert.rejects(adapter.signTransaction(transfer), failsWith('SIGN_FAILED'));
    });

    test('署名中の要求は別のインスタンスでも BUSY になり、先の要求に影響しない', async () => {
      const { wallet, adapter } = await open();
      const original = wallet.sign;
      let approve = () => {};
      const approved = new Promise<void>(resolve => { approve = resolve; });
      wallet.sign = async payload => { await approved; return original(payload); };
      const first = adapter.signTransaction(transfer);
      const [another] = await detectWallets();
      await assert.rejects(another!.signTransaction(transfer), failsWith('BUSY'));
      await assert.rejects(another!.signData('data', { nonce }), failsWith('BUSY'));
      approve();
      assert.equal((await first).payload, signPayload(account, transfer));
      assert.equal(wallet.requests.length, 1);
      await adapter.signTransaction(transfer);
    });
  });
}

test('Kusabit Wallet での拒否は USER_REJECTED になり、続けて署名できる', async () => {
  const { wallet, adapter } = await openKusabit();
  const { sign } = wallet;
  const rejection = kusabitError('UserRejected');
  wallet.sign = () => Promise.reject(rejection);
  await assert.rejects(adapter.signTransaction(transfer), failsWith('USER_REJECTED', rejection));
  assert.equal(wallet.requests.length, 1);
  wallet.sign = sign;
  await adapter.signTransaction(transfer);
});

test('未接続のまま署名すると NOT_CONNECTED', async () => {
  const { wallet, adapter } = await openKusabit();
  wallet.connected = false;
  await assert.rejects(adapter.signTransaction(transfer), failsWith('NOT_CONNECTED'));
  assert.equal(wallet.permissionCalls.length + wallet.requests.length, 0);
});

test('ウォレットが対象を拒否した理由を区別する', async () => {
  const { wallet, adapter } = await openKusabit();
  const cases: [Error, WalletAdapterErrorCode][] = [
    [kusabitError('InvalidRequest', 'Malformed'), 'INVALID_PAYLOAD'],
    [kusabitError('InvalidRequest', 'WrongNetwork'), 'INVALID_PAYLOAD'],
    [kusabitError('InvalidRequest', 'UnsupportedType'), 'SIGN_FAILED'], // 0.0.2 より前の signData
    [kusabitError('Unauthorized'), 'NOT_CONNECTED'],
    [kusabitError('Busy'), 'BUSY'],
    [kusabitError('InternalError'), 'SIGN_FAILED'],
  ];
  for (const [error, code] of cases) {
    wallet.signData = () => Promise.reject(error);
    await assert.rejects(adapter.signData('data', { nonce }), failsWith(code, error));
  }
});

describe('signData', () => {
  const data = 'example.com:ログイン🔑';

  test('Kusabit Wallet は公式のデータ署名を返す', async () => {
    const { wallet, adapter } = await openKusabit();
    const signed = await adapter.signData(data, { nonce });
    assert.deepEqual(wallet.dataRequests, [[data, { nonce }]]);
    assert.equal(wallet.requests.length, 0);
    assert.ok(signed.type === 'kusabit');
    assert.deepEqual(signed, { type: 'kusabit', ...signData(account, data, nonce) });
    assert.ok(new Verifier(new PublicKey(signed.signerPublicKey))
      .verify(utils.hexToUint8(createSignedDataPayload(account, data, nonce)), new Signature(signed.signature)));
  });

  test('Kusabit Wallet の結果が要求と異なれば RESULT_MISMATCH', async () => {
    const { wallet, adapter } = await openKusabit();
    const signed = signData(account, data, nonce);
    for (const value of [
      signData(other, data, nonce),
      signData(account, 'previous', nonce),
      signData(account, data, nonce.toUpperCase()),
      { ...signed, payload: createSignedDataPayload(other, data, nonce) },
      { ...signed, signature: '0'.repeat(128) },
    ]) {
      wallet.signData = async () => value;
      await assert.rejects(adapter.signData(data, { nonce }), failsWith('RESULT_MISMATCH'));
    }
  });

  test('Kusabit Wallet の結果の形式が不正なら INVALID_RESPONSE', async () => {
    const { wallet, adapter } = await openKusabit();
    const signed = signData(account, data, nonce);
    for (const value of ['', {}, { ...signed, version: 2 }, { ...signed, payload: 'ZZ' }, { ...signed, signature: '00' }]) {
      wallet.signData = async () => value;
      await assert.rejects(adapter.signData(data, { nonce }), failsWith('INVALID_RESPONSE'));
    }
  });

  test('SSS は nonce を含む期限切れの転送になり、symbol-sdk v3 で検証できる', async () => {
    const { adapter } = await openSss();
    const { type, payload, signerPublicKey } = await adapter.signData(data, { nonce });
    assert.equal(type, 'sss');
    assert.equal(signerPublicKey, account.info.publicKey);
    assert.ok(isValidSignature(payload));
    const transaction = parse(payload);
    assert.equal(transaction.constructor.name, 'TransferTransactionV1');
    assert.equal(transaction.network.value, TESTNET);
    assert.equal(transaction.fee.value, 0n);
    assert.equal(transaction.deadline.value, 1n);
    assert.equal(transaction.mosaics.length, 0);
    assert.equal(transaction.recipientAddress.toString(), parse(transfer).recipientAddress.toString());
    assert.equal(transaction.message[0], 0);
    assert.equal(new TextDecoder().decode(transaction.message.slice(1)), `${nonce}\n${data}`);
  });

  for (const [name, open, max] of [['Kusabit Wallet', openKusabit, 2048], ['SSS', openSss, 1000]] as const) {
    test(`${name} は上限の${max}バイトまで受け付け、不正な値ではウォレットを呼ばない`, async () => {
      const { wallet, adapter } = await open();
      const calls = () => wallet.requests.length + ('dataRequests' in wallet ? wallet.dataRequests.length : 0);
      for (const valid of ['a', 'a'.repeat(max), '\uFEFFBOM']) await adapter.signData(valid, { nonce });
      assert.equal(calls(), 3);
      const values: unknown[] = ['', 'a'.repeat(max + 1), '\uD800', undefined, null, 1, ['a'], new String('a'), Symbol('a'),
        Object.create(null), { toString() { throw new Error('変換してはならない'); } }];
      for (const value of values) {
        await assert.rejects(adapter.signData(value as string, { nonce }), failsWith('INVALID_PAYLOAD'));
      }
      const options: unknown[] = [undefined, null, {}, { nonce: 1 }, { nonce: 'a'.repeat(21) }, { nonce: 'a'.repeat(65) },
        { nonce: `${nonce}\n` }, { nonce: `${nonce}=` }];
      for (const value of options) {
        await assert.rejects(adapter.signData('a', value as { nonce: string }), failsWith('INVALID_PAYLOAD'));
      }
      assert.equal(calls(), 3);
      await adapter.signData('a', { nonce: 'a'.repeat(64) });
    });
  }
});
