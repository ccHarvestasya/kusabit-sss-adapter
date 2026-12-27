export type WalletType = 'kusabit' | 'sss';

export interface WalletAccount {
  name: string;
  /** ハイフンなし・大文字 */
  address: string;
  /** Hex 64文字・大文字 */
  publicKey: string;
  /** 104: メインネット、152: テストネット */
  networkType: number;
}

/** `networkType` 以外は、SSS からは取得できないため null になる。 */
export interface WalletNetwork {
  networkType: number;
  name: string | null;
  nodeUrl: string | null;
  generationHash: string | null;
  epochAdjustment: number | null;
}

export interface SignedTransactionResult {
  /** 署名済みペイロードの Hex・大文字 */
  payload: string;
  /** `payload` から取り出した署名者の公開鍵 */
  signerPublicKey: string;
}

export interface SignedDataResult {
  /** データを入れた署名済み転送の Hex・大文字。アナウンスしない */
  payload: string;
  signerPublicKey: string;
}

export interface WalletAdapter {
  readonly type: WalletType;
  /** ウォレットに接続してアカウントを返す。Kusabit Wallet は未接続なら確認画面を開く。 */
  connect(): Promise<WalletAccount>;
  /** 接続を要求せずに、現在のアカウントを返す。 */
  getAccount(): Promise<WalletAccount>;
  getNetwork(): Promise<WalletNetwork>;
  /**
   * symbol-sdk v3 でシリアライズした未署名トランザクションに署名する。アナウンスはしない。
   * @param payload 未署名トランザクションの Hex
   */
  signTransaction(payload: string): Promise<SignedTransactionResult>;
  /**
   * データを入れた期限切れの転送に署名する。署名画面には転送として表示される。
   * @param data UTF-8 で1〜1023バイトの文字列
   */
  signData(data: string): Promise<SignedDataResult>;
}
