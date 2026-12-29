import { CatapultError, toCatapultError } from './errors.js';
/** アカウントの変化を確かめる間隔 (ミリ秒)。ページの中の写しを読むだけで、ウォレットとは通信しない */
const WATCH_INTERVAL_MS = 500;
/** 依頼を送って返事を待つ。中断済みなら依頼を送らない */
function send(start, signal) {
    return new Promise((resolve, reject) => {
        if (signal?.aborted)
            return reject(signal.reason);
        const onAbort = () => reject(signal?.reason);
        signal?.addEventListener('abort', onAbort, { once: true });
        // プロバイダが同期で投げても拒否にそろえる
        Promise.resolve()
            .then(start)
            .then(resolve, (e) => reject(toCatapultError(e)))
            .finally(() => signal?.removeEventListener('abort', onAbort));
    });
}
const accountKey = (a) => a && JSON.stringify([a.address, a.publicKey, a.networkType, a.name]);
export function createWallet(provider) {
    const getAccount = () => {
        try {
            return provider.getActiveAccount();
        }
        catch (e) {
            const error = toCatapultError(e);
            if (error.code === 'Unauthorized')
                return null;
            throw error;
        }
    };
    return {
        getAccount,
        getNetwork: () => provider.getCurrentNetwork(),
        async connect(options) {
            await send(() => provider.requestPermissions(['account']), options?.signal);
            const account = getAccount();
            // 承認の直後に接続を解除された・アクティブなアカウントが無い
            if (!account)
                throw new CatapultError('Unauthorized');
            return account;
        },
        onAccountChange(listener) {
            // 変更のイベントは無いが、ウォレットは変わるたびに写しを差し替える。それを見比べる
            let last = accountKey(getAccount());
            const timer = setInterval(() => {
                const account = getAccount();
                const key = accountKey(account);
                if (key === last)
                    return;
                last = key;
                listener(account);
            }, WATCH_INTERVAL_MS);
            return () => clearInterval(timer);
        },
        signTransaction: (transaction, options) => send(() => provider.requestSignTransaction(transaction), options?.signal),
        // ウォレットは nonce 以外のオプションを拒否するので、signal は渡さない
        signData: (data, { nonce, signal }) => send(() => provider.requestSignData(data, { nonce }), signal),
    };
}
