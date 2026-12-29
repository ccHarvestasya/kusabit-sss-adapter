import { CatapultError, getWallet } from '@kusabist/catapult-client';
import type { Wallet } from '@kusabist/catapult-client';
import { WalletAdapterError } from './errors.ts';
import { MAX_KUSABIT_DATA_SIZE, checkData, checkSignedData, checkSignedPayload, checkUnsignedPayload, createDataPayload } from './payload.ts';
import { readAccount, readNetwork } from './response.ts';
import type {
  SignDataOptions, SignedDataResult, SignedTransactionResult, WalletAccount, WalletAdapter, WalletNetwork, WalletType,
} from './types.ts';

interface SssApi {
  readonly activeName: unknown;
  readonly activeAddress: unknown;
  readonly activePublicKey: unknown;
  readonly activeNetworkType: unknown;
  setTransactionByPayload(payload: string): void;
  requestSign(): unknown;
}

interface WalletWindow {
  readonly catapult?: { readonly isKusabistWallet?: unknown }; // ウォレット側の綴りのまま
  readonly installedSSS?: unknown;
  readonly SSS?: SssApi;
  requestSSS?(): unknown;
}

const POLL_INTERVAL_MS = 50;
const SSS_CONNECT_TIMEOUT_MS = 3000;

const walletWindow = (): WalletWindow => globalThis as WalletWindow;

const notConnected = (cause?: unknown) =>
  new WalletAdapterError('NOT_CONNECTED', 'ウォレットに接続していません', { cause });

/** 条件を満たすか時間切れになるまで待ち、最後の判定を返す。 */
export async function waitUntil(condition: () => boolean, timeoutMs: number): Promise<boolean> {
  const deadline = Date.now() + timeoutMs;
  while (!condition()) {
    const remaining = deadline - Date.now();
    if (remaining <= 0) return false;
    await new Promise(resolve => setTimeout(resolve, Math.min(POLL_INTERVAL_MS, remaining)));
  }
  return true;
}

// ウォレットはどの要求への応答かを示さないため、署名要求はページ全体で1件に限る。
let signing = false;

abstract class BaseAdapter implements WalletAdapter {
  abstract readonly type: WalletType;
  abstract connect(): Promise<WalletAccount>;
  abstract getAccount(): Promise<WalletAccount>;
  abstract getNetwork(): Promise<WalletNetwork>;
  abstract signData(data: string, options: SignDataOptions): Promise<SignedDataResult>;
  /** ウォレットに署名を要求し、署名済みペイロードとして返された値をそのまま返す。 */
  protected abstract requestSignature(payload: string): Promise<unknown>;

  signTransaction(payload: string): Promise<SignedTransactionResult> {
    return this.exclusive(account => this.signPayload(checkUnsignedPayload(payload, account), account));
  }

  /** 署名要求を1件に限り、要求時のアカウントを渡して実行する。 */
  protected async exclusive<T>(sign: (account: WalletAccount) => Promise<T>): Promise<T> {
    if (signing) throw new WalletAdapterError('BUSY', '別の署名要求を処理しています');
    signing = true;
    try {
      return await sign(await this.getAccount());
    } finally {
      signing = false;
    }
  }

  protected async signPayload(payload: string, account: WalletAccount): Promise<SignedTransactionResult> {
    return checkSignedPayload(await this.request(() => this.requestSignature(payload)), payload, account);
  }

  /** ウォレットの失敗と、値が返らない場合を WalletAdapterError にそろえる。 */
  protected async request(send: () => Promise<unknown>): Promise<unknown> {
    let result: unknown;
    try {
      result = await send();
    } catch (error) {
      throw this.toSignError(error);
    }
    if (result === undefined || result === null) throw this.toSignError(undefined);
    return result;
  }

  protected toSignError(cause: unknown): WalletAdapterError {
    return new WalletAdapterError('SIGN_FAILED', '署名を得られませんでした', { cause });
  }
}

export class KusabitAdapter extends BaseAdapter {
  readonly type = 'kusabit';
  readonly #wallet: Wallet;

  constructor(wallet: Wallet) {
    super();
    this.#wallet = wallet;
  }

  static isAvailable(): boolean {
    return walletWindow().catapult?.isKusabistWallet === true;
  }

  static async open(): Promise<KusabitAdapter | null> {
    const wallet = KusabitAdapter.isAvailable() ? await getWallet({ timeoutMs: 0 }) : null;
    return wallet && new KusabitAdapter(wallet);
  }

  async connect(): Promise<WalletAccount> {
    let account: unknown;
    try {
      account = await this.#wallet.connect();
    } catch (error) {
      throw error instanceof CatapultError && error.code === 'UserRejected' ? this.#rejected(error) : notConnected(error);
    }
    return readAccount(account);
  }

  async getAccount(): Promise<WalletAccount> {
    const account = await this.#read(() => this.#wallet.getAccount());
    if (account === null) throw notConnected();
    return readAccount(account);
  }

  async getNetwork(): Promise<WalletNetwork> {
    return readNetwork(await this.#read(() => this.#wallet.getNetwork()));
  }

  signData(data: string, options: SignDataOptions): Promise<SignedDataResult> {
    return this.exclusive(async account => {
      const nonce = checkData(data, options, MAX_KUSABIT_DATA_SIZE);
      const signed = await this.request(() => this.#wallet.signData(data, { nonce }));
      return checkSignedData(signed, data, nonce, account);
    });
  }

  protected requestSignature(payload: string): Promise<unknown> {
    return this.#wallet.signTransaction(payload);
  }

  protected override toSignError(cause: unknown): WalletAdapterError {
    if (cause instanceof CatapultError) {
      if (cause.code === 'UserRejected') return this.#rejected(cause);
      if (cause.code === 'Unauthorized') return notConnected(cause);
      if (cause.code === 'Busy') return new WalletAdapterError('BUSY', 'ウォレットが別の要求を処理しています', { cause });
      if (cause.reason === 'Malformed' || cause.reason === 'WrongNetwork') {
        return new WalletAdapterError('INVALID_PAYLOAD', 'ウォレットが署名の対象を受け付けませんでした', { cause });
      }
    }
    return super.toSignError(cause);
  }

  async #read(read: () => unknown): Promise<unknown> {
    try {
      return await read();
    } catch (error) {
      throw notConnected(error);
    }
  }

  #rejected(cause: unknown): WalletAdapterError {
    return new WalletAdapterError('USER_REJECTED', 'ユーザーが拒否しました', { cause });
  }
}

export class SssAdapter extends BaseAdapter {
  readonly type = 'sss';

  static isAvailable(): boolean {
    return walletWindow().installedSSS === true || !!walletWindow().SSS;
  }

  async connect(): Promise<WalletAccount> {
    if (!walletWindow().SSS) {
      try {
        walletWindow().requestSSS?.();
      } catch (error) {
        throw notConnected(error);
      }
      await waitUntil(() => !!walletWindow().SSS, SSS_CONNECT_TIMEOUT_MS);
    }
    return this.getAccount();
  }

  async getAccount(): Promise<WalletAccount> {
    const { activeName, activeAddress, activePublicKey, activeNetworkType } = this.#api();
    return readAccount({ name: activeName, address: activeAddress, publicKey: activePublicKey, networkType: activeNetworkType });
  }

  async getNetwork(): Promise<WalletNetwork> {
    const { networkType } = await this.getAccount();
    return { networkType, name: null, nodeUrl: null, generationHash: null, epochAdjustment: null };
  }

  signData(data: string, options: SignDataOptions): Promise<SignedDataResult> {
    return this.exclusive(async account =>
      ({ type: 'sss', ...await this.signPayload(createDataPayload(data, options, account), account) }));
  }

  protected async requestSignature(payload: string): Promise<unknown> {
    const api = this.#api();
    api.setTransactionByPayload(payload);
    const signed = await api.requestSign();
    return typeof signed === 'object' && signed !== null && 'payload' in signed ? signed.payload : signed;
  }

  #api(): SssApi {
    const api = walletWindow().SSS;
    if (!api) throw notConnected();
    return api;
  }
}
