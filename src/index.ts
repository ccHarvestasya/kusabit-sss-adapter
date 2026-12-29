import type { WalletAdapter } from './types.ts';
import { KusabitAdapter, SssAdapter, waitUntil } from './wallets.ts';

export { WalletAdapterError } from './errors.ts';
export type { WalletAdapterErrorCode } from './errors.ts';
export type {
  SignDataOptions,
  SignedDataResult,
  SignedTransactionResult,
  WalletAccount,
  WalletAdapter,
  WalletNetwork,
  WalletType,
} from './types.ts';

/**
 * 使えるウォレットを Kusabit Wallet、SSS の順に返す。確認画面は開かない。
 * 見つからなければ `timeoutMs`（既定 3000）まで待ち、空の配列を返す。
 */
export async function detectWallets({ timeoutMs = 3000 }: { timeoutMs?: number } = {}): Promise<WalletAdapter[]> {
  await waitUntil(() => KusabitAdapter.isAvailable() || SssAdapter.isAvailable(), timeoutMs);
  const wallets: WalletAdapter[] = [];
  const kusabit = await KusabitAdapter.open();
  if (kusabit) wallets.push(kusabit);
  if (SssAdapter.isAvailable()) wallets.push(new SssAdapter());
  return wallets;
}
