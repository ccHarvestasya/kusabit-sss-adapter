export type WalletAdapterErrorCode =
  | 'NOT_CONNECTED'
  | 'BUSY'
  | 'INVALID_PAYLOAD'
  | 'USER_REJECTED'
  | 'SIGN_FAILED'
  | 'INVALID_RESPONSE'
  | 'RESULT_MISMATCH';

/** アダプタのすべての失敗を表す。ウォレットが返した元のエラーは `cause` に入る。 */
export class WalletAdapterError extends Error {
  override readonly name = 'WalletAdapterError';
  readonly code: WalletAdapterErrorCode;

  constructor(code: WalletAdapterErrorCode, message: string, options?: { cause?: unknown }) {
    super(message, options);
    this.code = code;
  }
}
