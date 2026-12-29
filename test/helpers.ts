import { PrivateKey, utils } from 'symbol-sdk';
import { KeyPair, SymbolFacade } from 'symbol-sdk/symbol';

export const TESTNET = 152;

const facade = new SymbolFacade('testnet');

export interface TestAccount {
  keyPair: KeyPair;
  info: { name: string; address: string; publicKey: string; networkType: number };
}

// テスト専用の鍵。実在のアカウントには使わない。
export function createAccount(seed: string): TestAccount {
  const keyPair = new KeyPair(new PrivateKey(seed.repeat(32)));
  return {
    keyPair,
    info: {
      name: 'test',
      address: facade.network.publicKeyToAddress(keyPair.publicKey).toString(),
      publicKey: keyPair.publicKey.toString(),
      networkType: TESTNET,
    },
  };
}

const embedded = (account: TestAccount, message: string) => ({
  type: 'transfer_transaction_v1',
  signerPublicKey: account.info.publicKey,
  recipientAddress: account.info.address,
  message: `\0${message}`,
});

const serialize = (transaction: { serialize(): Uint8Array }) => utils.uint8ToHex(transaction.serialize());

export const createTransfer = (account: TestAccount, message: string, network = 'testnet'): string =>
  serialize(new SymbolFacade(network).transactionFactory.create({ ...embedded(account, message), fee: 1000n, deadline: 7200000n }));

export function createAggregate(account: TestAccount, message: string): string {
  const transactions = [facade.transactionFactory.createEmbedded(embedded(account, message))];
  return serialize(facade.transactionFactory.create({
    type: 'aggregate_complete_transaction_v3',
    signerPublicKey: account.info.publicKey,
    fee: 1000n,
    deadline: 7200000n,
    transactionsHash: SymbolFacade.hashEmbeddedTransactions(transactions),
    transactions,
  }));
}

export const parse = (payload: string) => {
  // 種別ごとの項目を確認するため、テストでは型を限定しない。
  return facade.transactionFactory.static.deserialize(utils.hexToUint8(payload)) as any;
};

/** ウォレットの代わりに署名する。実際のウォレットと同じく、署名者の公開鍵は自分のものにする。 */
export function signPayload(account: TestAccount, payload: string): string {
  const transaction = parse(payload);
  transaction.signerPublicKey.bytes = account.keyPair.publicKey.bytes;
  facade.transactionFactory.static.attachSignature(transaction, facade.signTransaction(account.keyPair, transaction));
  return serialize(transaction);
}

export function isValidSignature(payload: string): boolean {
  const transaction = parse(payload);
  return facade.verifyTransaction(transaction, transaction.signature);
}

export const GENERATION_HASH = '49D6E1CE276A85B70EAFE52349AACCA389302E7A9754BCF1221E79494FC665A4';
export const ORIGIN = 'https://app.example';

/** 公式の仕様（バージョン1）に従い、データ署名の対象を組み立てる。 */
export function createSignedDataPayload(account: TestAccount, data: string, nonce: string): string {
  const text = Buffer.from(data);
  const origin = Buffer.from(ORIGIN);
  const u16 = (value: number) => Buffer.from([value & 0xff, value >> 8]);
  return Buffer.concat([
    Buffer.from('SymbolSignedData'), Buffer.from([1]), Buffer.alloc(19), Buffer.from(GENERATION_HASH, 'hex'),
    account.keyPair.publicKey.bytes, u16(origin.length), origin, Buffer.from([nonce.length]), Buffer.from(nonce),
    Buffer.from([0]), u16(text.length), text,
  ]).toString('hex').toUpperCase();
}

export function signData(account: TestAccount, data: string, nonce: string) {
  const payload = createSignedDataPayload(account, data, nonce);
  return {
    version: 1,
    payload,
    signature: account.keyPair.sign(utils.hexToUint8(payload)).toString(),
    signerPublicKey: account.info.publicKey,
  };
}

export function kusabitError(code: string, reason?: string): Error {
  return Object.assign(new Error(reason ? `${code}: ${reason}` : code), { code, reason });
}

/** 実機で確認した Kusabit Wallet の挙動を模す。 */
export function createKusabit(account: TestAccount, { connected = true } = {}) {
  const wallet = {
    connected,
    requests: [] as string[],
    permissionCalls: [] as unknown[][],
    permit: async (): Promise<void> => { wallet.connected = true; },
    sign: async (payload: string): Promise<unknown> => signPayload(account, payload),
    dataRequests: [] as unknown[][],
    signData: async (data: string, nonce: string): Promise<unknown> => signData(account, data, nonce),
    api: {
      isKusabistWallet: true as unknown,
      getActiveAccount: (): unknown => {
        if (!wallet.connected) throw kusabitError('Unauthorized', 'Call requestPermissions first');
        return { ...account.info };
      },
      getCurrentNetwork: (): unknown => ({
        name: 'testnet',
        type: TESTNET,
        nodeUrl: 'https://node.example:3001',
        generationHash: GENERATION_HASH,
        epochAdjustment: 1667250467,
      }),
      requestPermissions: (...args: unknown[]) => {
        wallet.permissionCalls.push(args);
        return wallet.permit();
      },
      requestSignTransaction: (payload: string): unknown => {
        wallet.requests.push(payload);
        return wallet.sign(payload);
      },
      requestSignData: (data: string, options: { nonce: string }): unknown => {
        wallet.dataRequests.push([data, options]);
        return wallet.signData(data, options.nonce);
      },
    },
  };
  return wallet;
}

/** 公開ソースと実機で確認した SSS の挙動を模す。 */
export function createSss(account: TestAccount) {
  let pending = '';
  const wallet = {
    requests: [] as string[],
    sign: (payload: string): unknown => Promise.resolve({ payload: signPayload(account, payload), hash: '' }),
    api: {
      activeName: account.info.name,
      activeAddress: account.info.address,
      activePublicKey: account.info.publicKey,
      activeNetworkType: account.info.networkType as unknown,
      setTransactionByPayload: (payload: string) => {
        wallet.requests.push(payload);
        pending = payload;
      },
      requestSign: () => wallet.sign(pending),
    },
  };
  return wallet;
}

const page = globalThis as Record<string, unknown>;
page.window = globalThis; // 公式クライアントは window から catapult を読む

export function setPage(values: Record<string, unknown>): void {
  Object.assign(page, values);
}

export function clearPage(): void {
  for (const key of ['catapult', 'installedSSS', 'SSS', 'requestSSS']) delete page[key];
}
