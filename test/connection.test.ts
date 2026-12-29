import assert from 'node:assert/strict';
import { afterEach, describe, test } from 'node:test';
import { detectWallets, WalletAdapterError } from '../src/index.ts';
import type { WalletAdapter, WalletAdapterErrorCode } from '../src/index.ts';
import { TESTNET, clearPage, createAccount, createKusabit, createSss, kusabitError, setPage } from './helpers.ts';

const account = createAccount('11');

const failsWith = (code: WalletAdapterErrorCode, cause?: unknown) => (error: unknown) => {
  assert.ok(error instanceof WalletAdapterError);
  assert.equal(error.code, code);
  // Kusabit Wallet の元のエラーは、公式クライアントの CatapultError の cause に入る。
  if (cause !== undefined) assert.equal((error.cause as Error).cause, cause);
  return true;
};

async function detectOne(): Promise<WalletAdapter> {
  const [wallet] = await detectWallets();
  assert.ok(wallet);
  return wallet;
}

afterEach(clearPage);

describe('detectWallets', () => {
  test('見つからなければ timeoutMs まで待って空の配列を返す', async () => {
    const start = Date.now();
    assert.deepEqual(await detectWallets({ timeoutMs: 120 }), []);
    assert.ok(Date.now() - start >= 115);
  });

  test('両方あれば Kusabit Wallet、SSS の順に返し、画面を開かない', async () => {
    const kusabit = createKusabit(account, { connected: false });
    const sss = createSss(account);
    let requested = 0;
    setPage({ catapult: kusabit.api, installedSSS: true, SSS: sss.api, requestSSS: () => { requested++; } });
    assert.deepEqual((await detectWallets()).map(wallet => wallet.type), ['kusabit', 'sss']);
    assert.equal(kusabit.permissionCalls.length + kusabit.requests.length + sss.requests.length + requested, 0);
  });

  test('遅れて現れたウォレットを検出する', async () => {
    setTimeout(() => setPage({ installedSSS: true }), 100);
    assert.equal((await detectOne()).type, 'sss');
  });

  test('isKusabistWallet がない catapult は検出しない', async () => {
    setPage({ catapult: { ...createKusabit(account).api, isKusabistWallet: undefined } });
    assert.deepEqual(await detectWallets({ timeoutMs: 0 }), []);
  });
});

describe('Kusabit Wallet への接続', () => {
  test('ページを開いた直後でアカウントが届いていなくても、接続できる', async () => {
    const kusabit = createKusabit(account, { connected: false });
    setPage({ catapult: kusabit.api });
    const wallet = await detectOne();
    await assert.rejects(wallet.getAccount(), failsWith('NOT_CONNECTED'));
    assert.deepEqual(await wallet.connect(), account.info);
    assert.deepEqual(await wallet.getAccount(), account.info);
  });

  test('アカウントの閲覧だけを1回要求する', async () => {
    const kusabit = createKusabit(account, { connected: false });
    setPage({ catapult: kusabit.api });
    assert.deepEqual(await (await detectOne()).connect(), account.info);
    assert.deepEqual(kusabit.permissionCalls, [[['account']]]);
  });

  test('拒否は USER_REJECTED になり、もう一度接続できる', async () => {
    const kusabit = createKusabit(account, { connected: false });
    setPage({ catapult: kusabit.api });
    const wallet = await detectOne();
    const { permit } = kusabit;
    const rejection = kusabitError('UserRejected');
    kusabit.permit = () => Promise.reject(rejection);
    await assert.rejects(wallet.connect(), failsWith('USER_REJECTED', rejection));
    kusabit.permit = permit;
    assert.deepEqual(await wallet.connect(), account.info);
  });

  test('許可されてもアカウントを取得できなければ NOT_CONNECTED', async () => {
    const kusabit = createKusabit(account, { connected: false });
    kusabit.permit = async () => {};
    setPage({ catapult: kusabit.api });
    await assert.rejects((await detectOne()).connect(), failsWith('NOT_CONNECTED'));
    assert.equal(kusabit.permissionCalls.length, 1);
  });

  test('getAccount は接続を要求しない', async () => {
    const kusabit = createKusabit(account, { connected: false });
    setPage({ catapult: kusabit.api });
    await assert.rejects((await detectOne()).getAccount(), failsWith('NOT_CONNECTED'));
    assert.equal(kusabit.permissionCalls.length, 0);
  });
});

describe('SSS への接続', () => {
  test('SSS が遅れて現れてもアカウントを返す', async () => {
    let requested = 0;
    setPage({ installedSSS: true, requestSSS: () => { requested++; return false; } });
    const wallet = await detectOne();
    setTimeout(() => setPage({ SSS: createSss(account).api }), 150);
    assert.deepEqual(await wallet.connect(), account.info);
    assert.equal(requested, 1);
  });

  test('未連携のままなら NOT_CONNECTED', async () => {
    setPage({ installedSSS: true, requestSSS: () => false });
    const wallet = await detectOne();
    await assert.rejects(wallet.getAccount(), failsWith('NOT_CONNECTED'));
    await assert.rejects(wallet.connect(), failsWith('NOT_CONNECTED'));
  });
});

describe('アカウントとネットワークの取得', () => {
  test('呼び出すたびに取得し、形式をそろえる', async () => {
    const kusabit = createKusabit(account);
    setPage({ catapult: kusabit.api });
    const wallet = await detectOne();
    const { address, publicKey } = account.info;
    kusabit.api.getActiveAccount = () =>
      ({ ...account.info, address: address.match(/.{1,6}/g)!.join('-'), publicKey: publicKey.toLowerCase() });
    assert.deepEqual(await wallet.getAccount(), account.info);
    const other = createAccount('22');
    kusabit.api.getActiveAccount = () => other.info;
    assert.deepEqual(await wallet.getAccount(), other.info);
  });

  for (const [name, value] of Object.entries({
    '応答なし': undefined,
    '項目の欠け': { ...account.info, name: undefined },
    'アドレスの形式': { ...account.info, address: 'T123' },
    '公開鍵の形式': { ...account.info, publicKey: 'ZZ' },
    '未知のネットワーク': { ...account.info, networkType: 0 },
  })) {
    test(`不正なアカウントは INVALID_RESPONSE（${name}）`, async () => {
      const kusabit = createKusabit(account);
      kusabit.api.getActiveAccount = () => value;
      setPage({ catapult: kusabit.api });
      await assert.rejects((await detectOne()).getAccount(), failsWith('INVALID_RESPONSE'));
    });
  }

  test('Kusabit Wallet のネットワークを返す', async () => {
    const kusabit = createKusabit(account);
    setPage({ catapult: kusabit.api });
    const wallet = await detectOne();
    assert.deepEqual(await wallet.getNetwork(), {
      networkType: TESTNET,
      name: 'testnet',
      nodeUrl: 'https://node.example:3001',
      generationHash: '49D6E1CE276A85B70EAFE52349AACCA389302E7A9754BCF1221E79494FC665A4',
      epochAdjustment: 1667250467,
    });
    kusabit.api.getCurrentNetwork = () => ({ type: TESTNET });
    await assert.rejects(wallet.getNetwork(), failsWith('INVALID_RESPONSE'));
  });

  test('SSS は種別以外を null にする', async () => {
    setPage({ SSS: createSss(account).api });
    assert.deepEqual(await (await detectOne()).getNetwork(),
      { networkType: TESTNET, name: null, nodeUrl: null, generationHash: null, epochAdjustment: null });
  });
});
