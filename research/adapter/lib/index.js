import { KusabitAdapter, SssAdapter, waitUntil } from './wallets.js';
export { WalletAdapterError } from './errors.js';
/**
 * 使えるウォレットを Kusabit Wallet、SSS の順に返す。確認画面は開かない。
 * 見つからなければ `timeoutMs`（既定 3000）まで待ち、空の配列を返す。
 */
export async function detectWallets({ timeoutMs = 3000 } = {}) {
    await waitUntil(() => KusabitAdapter.isAvailable() || SssAdapter.isAvailable(), timeoutMs);
    const wallets = [];
    const kusabit = await KusabitAdapter.open();
    if (kusabit)
        wallets.push(kusabit);
    if (SssAdapter.isAvailable())
        wallets.push(new SssAdapter());
    return wallets;
}
