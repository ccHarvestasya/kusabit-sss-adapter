import assert from 'node:assert/strict';
import { afterEach, describe, test } from 'node:test';
import { detectWallets, WalletAdapterError } from '../src/index.ts';
import type { WalletAdapter, WalletAdapterErrorCode } from '../src/index.ts';
import {
  TESTNET, clearPage, createAccount, createAggregate, createKusabit, createSss, createTransfer,
  isValidSignature, kusabitError, parse, setPage, signPayload,
} from './helpers.ts';

const account = createAccount('11');
const other = createAccount('22');
const transfer = createTransfer(account, 'hello');

const failsWith = (code: WalletAdapterErrorCode, cause?: unknown) => (error: unknown) => {
  assert.ok(error instanceof WalletAdapterError);
  assert.equal(error.code, code);
  if (cause !== undefined) assert.equal(error.cause, cause);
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
      await assert.rejects(another!.signData('data'), failsWith('BUSY'));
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

describe('signData', () => {
  test('両ウォレットで同じ期限切れの転送になり、symbol-sdk v3 で検証できる', async () => {
    const data = 'example.com:ログイン🔑';
    const requests = [];
    for (const open of Object.values(wallets)) {
      const { wallet, adapter } = await open();
      const { payload, signerPublicKey } = await adapter.signData(data);
      requests.push(wallet.requests[0]);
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
      assert.equal(new TextDecoder().decode(transaction.message.slice(1)), data);
    }
    assert.equal(requests[0], requests[1]);
  });

  test('1〜1023バイトを受け付ける', async () => {
    const { adapter } = await openKusabit();
    for (const data of ['a', 'a'.repeat(1023), 'あ'.repeat(341), '\uFEFFBOM']) {
      const { payload } = await adapter.signData(data);
      assert.equal(new TextDecoder('utf-8', { ignoreBOM: true }).decode(parse(payload).message.slice(1)), data);
    }
  });

  test('範囲外や UTF-8 で表せないデータではウォレットを呼ばない', async () => {
    const { wallet, adapter } = await openKusabit();
    for (const data of ['', 'a'.repeat(1024), 'あ'.repeat(342), '\uD800']) {
      await assert.rejects(adapter.signData(data), failsWith('INVALID_PAYLOAD'));
    }
    assert.equal(wallet.requests.length, 0);
  });

  test('文字列以外は、文字列に変換できない値でも INVALID_PAYLOAD になり、ウォレットを呼ばない', async () => {
    const values: unknown[] = [undefined, null, 1, ['a'], new String('a'), Symbol('a'), Object.create(null),
      { toString() { throw new Error('変換してはならない'); } }];
    for (const open of Object.values(wallets)) {
      const { wallet, adapter } = await open();
      for (const data of values) {
        await assert.rejects(adapter.signData(data as string), failsWith('INVALID_PAYLOAD'));
      }
      assert.equal(wallet.requests.length, 0);
      await adapter.signData('a');
    }
  });
});
