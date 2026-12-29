import { createWallet } from './wallet.js';
export { CatapultError } from './errors.js';
export { openInKusabitUrl } from './link.js';
const injected = () => window.catapult;
/** 古い Android の WebView では、注入がページのスクリプトより遅れることがある */
function waitForInjection(timeoutMs) {
    return new Promise((resolve) => {
        const done = () => {
            clearTimeout(timer);
            window.removeEventListener('catapult#initialized', done);
            resolve();
        };
        const timer = setTimeout(done, timeoutMs);
        window.addEventListener('catapult#initialized', done);
    });
}
/** Kusabit のウォレットを探す。アプリ内ブラウザの外・サーバー側では null */
export async function getWallet({ timeoutMs = 1500, } = {}) {
    if (typeof window === 'undefined')
        return null;
    if (!injected())
        await waitForInjection(timeoutMs);
    const provider = injected();
    return provider?.isKusabistWallet ? createWallet(provider) : null;
}
