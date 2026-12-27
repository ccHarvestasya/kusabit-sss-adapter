/** アダプタのすべての失敗を表す。ウォレットが返した元のエラーは `cause` に入る。 */
export class WalletAdapterError extends Error {
    name = 'WalletAdapterError';
    code;
    constructor(code, message, options) {
        super(message, options);
        this.code = code;
    }
}
