/**
 * ページを Kusabit のアプリ内ブラウザで開くリンクを作る。スマホのブラウザに出すボタンの href に使う。
 * 開く前にアプリが利用者に確認する。接続・署名はしない
 */
export function openInKusabitUrl(url, { network } = {}) {
    const page = new URL(url);
    if (page.protocol !== 'https:' || page.username || page.password)
        throw new TypeError('The page URL must be https without credentials');
    // 形はアプリの core/link/model.ts と対。1 は版、- はネットワークの指定なし
    const code = network === 'mainnet' ? 'm' : network === 'testnet' ? 't' : '-';
    const target = encodeURI(page.href.slice('https://'.length)).replace(/#/g, '%23');
    return `https://kusabist.one/o#1/${code}/${target}`;
}
