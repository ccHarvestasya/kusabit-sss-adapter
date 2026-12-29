import { CatapultError, getWallet } from '@kusabist/catapult-client';
import { WalletAdapterError } from './errors.js';
import { MAX_KUSABIT_DATA_SIZE, checkData, checkSignedData, checkSignedPayload, checkUnsignedPayload, createDataPayload } from './payload.js';
import { readAccount, readNetwork } from './response.js';
const POLL_INTERVAL_MS = 50;
const SSS_CONNECT_TIMEOUT_MS = 3000;
const walletWindow = () => globalThis;
const notConnected = (cause) => new WalletAdapterError('NOT_CONNECTED', 'ウォレットに接続していません', { cause });
/** 条件を満たすか時間切れになるまで待ち、最後の判定を返す。 */
export async function waitUntil(condition, timeoutMs) {
    const deadline = Date.now() + timeoutMs;
    while (!condition()) {
        const remaining = deadline - Date.now();
        if (remaining <= 0)
            return false;
        await new Promise(resolve => setTimeout(resolve, Math.min(POLL_INTERVAL_MS, remaining)));
    }
    return true;
}
// ウォレットはどの要求への応答かを示さないため、署名要求はページ全体で1件に限る。
let signing = false;
class BaseAdapter {
    signTransaction(payload) {
        return this.exclusive(account => this.signPayload(checkUnsignedPayload(payload, account), account));
    }
    /** 署名要求を1件に限り、要求時のアカウントを渡して実行する。 */
    async exclusive(sign) {
        if (signing)
            throw new WalletAdapterError('BUSY', '別の署名要求を処理しています');
        signing = true;
        try {
            return await sign(await this.getAccount());
        }
        finally {
            signing = false;
        }
    }
    async signPayload(payload, account) {
        return checkSignedPayload(await this.request(() => this.requestSignature(payload)), payload, account);
    }
    /** ウォレットの失敗と、値が返らない場合を WalletAdapterError にそろえる。 */
    async request(send) {
        let result;
        try {
            result = await send();
        }
        catch (error) {
            throw this.toSignError(error);
        }
        if (result === undefined || result === null)
            throw this.toSignError(undefined);
        return result;
    }
    toSignError(cause) {
        return new WalletAdapterError('SIGN_FAILED', '署名を得られませんでした', { cause });
    }
}
export class KusabitAdapter extends BaseAdapter {
    type = 'kusabit';
    #wallet;
    constructor(wallet) {
        super();
        this.#wallet = wallet;
    }
    static isAvailable() {
        return walletWindow().catapult?.isKusabistWallet === true;
    }
    static async open() {
        const wallet = KusabitAdapter.isAvailable() ? await getWallet({ timeoutMs: 0 }) : null;
        return wallet && new KusabitAdapter(wallet);
    }
    async connect() {
        let account;
        try {
            account = await this.#wallet.connect();
        }
        catch (error) {
            throw error instanceof CatapultError && error.code === 'UserRejected' ? this.#rejected(error) : notConnected(error);
        }
        return readAccount(account);
    }
    async getAccount() {
        const account = await this.#read(() => this.#wallet.getAccount());
        if (account === null)
            throw notConnected();
        return readAccount(account);
    }
    async getNetwork() {
        return readNetwork(await this.#read(() => this.#wallet.getNetwork()));
    }
    signData(data, options) {
        return this.exclusive(async (account) => {
            const nonce = checkData(data, options, MAX_KUSABIT_DATA_SIZE);
            const signed = await this.request(() => this.#wallet.signData(data, { nonce }));
            return checkSignedData(signed, data, nonce, account);
        });
    }
    requestSignature(payload) {
        return this.#wallet.signTransaction(payload);
    }
    toSignError(cause) {
        if (cause instanceof CatapultError) {
            if (cause.code === 'UserRejected')
                return this.#rejected(cause);
            if (cause.code === 'Unauthorized')
                return notConnected(cause);
            if (cause.code === 'Busy')
                return new WalletAdapterError('BUSY', 'ウォレットが別の要求を処理しています', { cause });
            if (cause.reason === 'Malformed' || cause.reason === 'WrongNetwork') {
                return new WalletAdapterError('INVALID_PAYLOAD', 'ウォレットが署名の対象を受け付けませんでした', { cause });
            }
        }
        return super.toSignError(cause);
    }
    async #read(read) {
        try {
            return await read();
        }
        catch (error) {
            throw notConnected(error);
        }
    }
    #rejected(cause) {
        return new WalletAdapterError('USER_REJECTED', 'ユーザーが拒否しました', { cause });
    }
}
export class SssAdapter extends BaseAdapter {
    type = 'sss';
    static isAvailable() {
        return walletWindow().installedSSS === true || !!walletWindow().SSS;
    }
    async connect() {
        if (!walletWindow().SSS) {
            try {
                walletWindow().requestSSS?.();
            }
            catch (error) {
                throw notConnected(error);
            }
            await waitUntil(() => !!walletWindow().SSS, SSS_CONNECT_TIMEOUT_MS);
        }
        return this.getAccount();
    }
    async getAccount() {
        const { activeName, activeAddress, activePublicKey, activeNetworkType } = this.#api();
        return readAccount({ name: activeName, address: activeAddress, publicKey: activePublicKey, networkType: activeNetworkType });
    }
    async getNetwork() {
        const { networkType } = await this.getAccount();
        return { networkType, name: null, nodeUrl: null, generationHash: null, epochAdjustment: null };
    }
    signData(data, options) {
        return this.exclusive(async (account) => ({ type: 'sss', ...await this.signPayload(createDataPayload(data, options, account), account) }));
    }
    async requestSignature(payload) {
        const api = this.#api();
        api.setTransactionByPayload(payload);
        const signed = await api.requestSign();
        return typeof signed === 'object' && signed !== null && 'payload' in signed ? signed.payload : signed;
    }
    #api() {
        const api = walletWindow().SSS;
        if (!api)
            throw notConnected();
        return api;
    }
}
