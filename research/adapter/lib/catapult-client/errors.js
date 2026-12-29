const CODES = ['UserRejected', 'Unauthorized', 'InvalidRequest', 'Busy', 'InternalError'];
/** ウォレットが依頼を断った・処理できなかった */
export class CatapultError extends Error {
    name = 'CatapultError';
    code;
    /** InvalidRequest の詳細 (`Malformed` など)。無ければ undefined */
    reason;
    constructor(code, reason, options) {
        super(reason ? `${code}: ${reason}` : code, options);
        this.code = code;
        this.reason = reason;
    }
}
/** プロバイダが投げた値を CatapultError にする。知らない形は InternalError にし、元の値を cause に残す */
export function toCatapultError(cause) {
    if (cause instanceof CatapultError)
        return cause;
    const { code, reason } = (cause ?? {});
    const known = CODES.find((c) => c === code) ?? 'InternalError';
    return new CatapultError(known, typeof reason === 'string' ? reason : undefined, { cause });
}
