import { WalletAdapterError } from './errors.js';
const NETWORK_TYPES = [104, 152];
const asRecord = (value) => typeof value === 'object' && value !== null ? value : {};
const isNetworkType = (value) => NETWORK_TYPES.includes(value);
export function readAccount(value) {
    const { name, address, publicKey, networkType } = asRecord(value);
    const plainAddress = typeof address === 'string' ? address.replaceAll('-', '').toUpperCase() : '';
    if (typeof name !== 'string' ||
        !/^[A-Z2-7]{39}$/.test(plainAddress) ||
        typeof publicKey !== 'string' ||
        !/^[0-9A-Fa-f]{64}$/.test(publicKey) ||
        !isNetworkType(networkType)) {
        throw new WalletAdapterError('INVALID_RESPONSE', 'ウォレットが返したアカウントの形式が不正です');
    }
    return { name, address: plainAddress, publicKey: publicKey.toUpperCase(), networkType };
}
export function readNetwork(value) {
    const { type, name, nodeUrl, generationHash, epochAdjustment } = asRecord(value);
    if (!isNetworkType(type) ||
        typeof name !== 'string' ||
        typeof nodeUrl !== 'string' ||
        typeof generationHash !== 'string' ||
        typeof epochAdjustment !== 'number') {
        throw new WalletAdapterError('INVALID_RESPONSE', 'ウォレットが返したネットワークの形式が不正です');
    }
    return { networkType: type, name, nodeUrl, generationHash, epochAdjustment };
}
