import { WalletAdapterError } from './errors.js';
import { checkSignedPayload, checkUnsignedPayload, createDataPayload } from './payload.js';
import { readAccount, readNetwork } from './response.js';
const POLL_INTERVAL_MS = 50;
const SSS_CONNECT_TIMEOUT_MS = 3000;
const walletWindow = () => globalThis;
const errorCode = (error) => typeof error === 'object' && error !== null && 'code' in error ? error.code : undefined;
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
        return this.#sign(account => checkUnsignedPayload(payload, account));
    }
    signData(data) {
        return this.#sign(account => createDataPayload(data, account));
    }
    async #sign(preparePayload) {
        if (signing)
            throw new WalletAdapterError('BUSY', '別の署名要求を処理しています');
        signing = true;
        try {
            const account = await this.getAccount();
            const payload = preparePayload(account);
            let signed;
            try {
                signed = await this.requestSignature(payload);
            }
            catch (error) {
                throw this.toSignError(error);
            }
            if (signed === undefined || signed === null)
                throw this.toSignError(undefined);
            return checkSignedPayload(signed, payload, account);
        }
        finally {
            signing = false;
        }
    }
    toSignError(cause) {
        return new WalletAdapterError('SIGN_FAILED', '署名を得られませんでした', { cause });
    }
}
export class KusabitAdapter extends BaseAdapter {
    type = 'kusabit';
    static isAvailable() {
        return walletWindow().catapult?.isKusabistWallet === true;
    }
    async connect() {
        try {
            return await this.getAccount();
        }
        catch (error) {
            if (!(error instanceof WalletAdapterError) || errorCode(error.cause) !== 'Unauthorized')
                throw error;
        }
        try {
            await this.#api().requestPermissions();
        }
        catch (error) {
            throw errorCode(error) === 'UserRejected' ? this.#rejected(error) : notConnected(error);
        }
        return this.getAccount();
    }
    async getAccount() {
        return readAccount(await this.#read(api => api.refreshActiveAccount()));
    }
    async getNetwork() {
        return readNetwork(await this.#read(api => api.refreshNetwork()));
    }
    async requestSignature(payload) {
        return this.#api().requestSignTransaction(payload);
    }
    toSignError(cause) {
        if (errorCode(cause) === 'UserRejected')
            return this.#rejected(cause);
        if (errorCode(cause) === 'Unauthorized')
            return notConnected(cause);
        return super.toSignError(cause);
    }
    async #read(read) {
        try {
            return await read(this.#api());
        }
        catch (error) {
            throw notConnected(error);
        }
    }
    #api() {
        const api = walletWindow().catapult;
        if (!api)
            throw notConnected();
        return api;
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
