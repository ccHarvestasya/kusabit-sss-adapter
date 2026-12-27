import { WalletAdapterError } from './errors.ts';
import { checkSignedPayload, checkUnsignedPayload, createDataPayload } from './payload.ts';
import { readAccount, readNetwork } from './response.ts';
import type { SignedDataResult, SignedTransactionResult, WalletAccount, WalletAdapter, WalletNetwork, WalletType } from './types.ts';

interface KusabitApi {
  readonly isKusabistWallet?: unknown; // ウォレット側の綴りのまま
  refreshActiveAccount(): unknown;
  refreshNetwork(): unknown;
  requestPermissions(): unknown;
  requestSignTransaction(payload: string): unknown;
}

interface SssApi {
  readonly activeName: unknown;
  readonly activeAddress: unknown;
  readonly activePublicKey: unknown;
  readonly activeNetworkType: unknown;
  setTransactionByPayload(payload: string): void;
  requestSign(): unknown;
}

interface WalletWindow {
  readonly catapult?: KusabitApi;
  readonly installedSSS?: unknown;
  readonly SSS?: SssApi;
  requestSSS?(): unknown;
}

const POLL_INTERVAL_MS = 50;
const SSS_CONNECT_TIMEOUT_MS = 3000;

const walletWindow = (): WalletWindow => globalThis as WalletWindow;

const errorCode = (error: unknown): unknown =>
  typeof error === 'object' && error !== null && 'code' in error ? error.code : undefined;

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
  /** ウォレットに署名を要求し、署名済みペイロードとして返された値をそのまま返す。 */
  protected abstract requestSignature(payload: string): Promise<unknown>;

  signTransaction(payload: string): Promise<SignedTransactionResult> {
    return this.#sign(account => checkUnsignedPayload(payload, account));
  }

  signData(data: string): Promise<SignedDataResult> {
    return this.#sign(account => createDataPayload(data, account));
  }

  async #sign(preparePayload: (account: WalletAccount) => string): Promise<SignedTransactionResult> {
    if (signing) throw new WalletAdapterError('BUSY', '別の署名要求を処理しています');
    signing = true;
    try {
      const account = await this.getAccount();
      const payload = preparePayload(account);
      let signed: unknown;
      try {
        signed = await this.requestSignature(payload);
      } catch (error) {
        throw this.toSignError(error);
      }
      if (signed === undefined || signed === null) throw this.toSignError(undefined);
      return checkSignedPayload(signed, payload, account);
    } finally {
      signing = false;
    }
  }

  protected toSignError(cause: unknown): WalletAdapterError {
    return new WalletAdapterError('SIGN_FAILED', '署名を得られませんでした', { cause });
  }
}

export class KusabitAdapter extends BaseAdapter {
  readonly type = 'kusabit';

  static isAvailable(): boolean {
    return walletWindow().catapult?.isKusabistWallet === true;
  }

  async connect(): Promise<WalletAccount> {
    try {
      return await this.getAccount();
    } catch (error) {
      if (!(error instanceof WalletAdapterError) || errorCode(error.cause) !== 'Unauthorized') throw error;
    }
    try {
      await this.#api().requestPermissions();
    } catch (error) {
      throw errorCode(error) === 'UserRejected' ? this.#rejected(error) : notConnected(error);
    }
    return this.getAccount();
  }

  async getAccount(): Promise<WalletAccount> {
    return readAccount(await this.#read(api => api.refreshActiveAccount()));
  }

  async getNetwork(): Promise<WalletNetwork> {
    return readNetwork(await this.#read(api => api.refreshNetwork()));
  }

  protected async requestSignature(payload: string): Promise<unknown> {
    return this.#api().requestSignTransaction(payload);
  }

  protected override toSignError(cause: unknown): WalletAdapterError {
    if (errorCode(cause) === 'UserRejected') return this.#rejected(cause);
    if (errorCode(cause) === 'Unauthorized') return notConnected(cause);
    return super.toSignError(cause);
  }

  async #read(read: (api: KusabitApi) => unknown): Promise<unknown> {
    try {
      return await read(this.#api());
    } catch (error) {
      throw notConnected(error);
    }
  }

  #api(): KusabitApi {
    const api = walletWindow().catapult;
    if (!api) throw notConnected();
    return api;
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
