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

export interface SignDataOptions {
  /** 使い回しを防ぐ値。`A-Z a-z 0-9 - _` の22〜64文字。認証に使うときはサーバーが発行する */
  nonce: string;
}

/** 形式と検証方法はウォレットごとに異なるため、`type` で見分ける。 */
export type SignedDataResult =
  | {
      type: 'kusabit';
      version: 1;
      /** 署名されたバイト列の Hex・大文字。トランザクションではない */
      payload: string;
      /** `payload` に対する Ed25519 の署名の Hex・大文字 */
      signature: string;
      signerPublicKey: string;
    }
  | {
      type: 'sss';
      /** nonce、改行、データをメッセージに入れた署名済み転送の Hex・大文字。アナウンスしない */
      payload: string;
      signerPublicKey: string;
    };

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
   * データに署名する。Kusabit Wallet は公式のデータ署名（0.0.2 以降）を使い、
   * SSS は期限切れの転送への署名で代用する。SSS の署名画面には転送として表示される。
   * @param data 空でない文字列。UTF-8 の上限は、Kusabit Wallet が2048バイト、SSS が nonce と改行を合わせて1023バイト
   */
  signData(data: string, options: SignDataOptions): Promise<SignedDataResult>;
}
