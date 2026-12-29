# Kusabit Wallet・SSS アダプタ

Kusabit Wallet と [SSS Extension](https://github.com/SafelySignSymbol/SSS-Extension) を、同じ API で使うためのアダプタです。TypeScript の型定義を含みます。Kusabit Wallet とのやり取りには、公式パッケージの [`@kusabist/catapult-client`](https://www.npmjs.com/package/@kusabist/catapult-client) を使います。

Kusabit Wallet だけに対応するなら、このアダプタを使わず、公式パッケージを直接使えます。使い方は公式の [dApp 開発ガイド](https://wallet.kusabist.one/developers)にあります。

詳しい動作は[外部仕様](docs/adapter-spec.md)を参照してください。

## インストール

npm には公開していません。GitHub からインストールします。公式パッケージは npm から自動で入ります。

npm 12 以降は Git からのインストールを標準で禁止しているため、使う側のプロジェクトの `.npmrc` に次の1行を加えます。`root` は、自分の `package.json` に直接書いた Git の依存だけを許可する指定です。

```ini
allow-git=root
```

```sh
npm install github:ccHarvestasya/kusabit-sss-adapter#v0.2.0
```

`#v0.2.0` は使う版のタグです。省略すると、開発中の `main` が入ります。

インストール時に `prepare` のスクリプトを止めたという警告が出ることがありますが、ビルド済みのファイルが入るため、許可しなくても使えます。

## 使い方

```ts
import { detectWallets, WalletAdapterError } from 'kusabit-sss-adapter';

const [wallet] = await detectWallets();
if (!wallet) throw new Error('対応するウォレットがありません');

try {
  const account = await wallet.connect();

  // symbol-sdk v3 でシリアライズした未署名トランザクションの Hex を渡す
  const { payload } = await wallet.signTransaction(unsignedPayload);

  // データに署名する。nonce はサーバーが発行した使い捨ての値（22〜64文字）
  const signed = await wallet.signData('Example にログイン', { nonce });
  // signed.type（'kusabit' か 'sss'）によって、結果の形式と検証方法が異なる
} catch (error) {
  if (error instanceof WalletAdapterError && error.code === 'USER_REJECTED') {
    // ユーザーが拒否した
  } else {
    throw error;
  }
}
```

- 署名済みトランザクションのアナウンスは、アプリで行います。
- `signData` の結果は、受け取ったサーバーで検証します。検証する項目は[外部仕様の 4.5](docs/adapter-spec.md#45-signdata) にあります。
  - Kusabit Wallet は公式のデータ署名を使います。Kusabit 0.0.2 以降が必要で、それより前の版では `SIGN_FAILED` になります。
  - SSS は、`nonce` とデータを入れた期限切れの転送への署名で代用します。署名画面には転送として表示されるため、事前にユーザーへ説明してください。結果はアナウンスしません。
- SSS は、アプリから連携を要求できません。`NOT_CONNECTED` になったら、ページを右クリックして「Link to SSS」を選ぶようユーザーに案内してください。
- SSS は拒否を通知しません。署名をやめた場合も、約60秒後に `SIGN_FAILED` になります。
- Kusabit Wallet は、署名画面のままホームに戻るか画面をロックするとフリーズします。

## 0.1 からの変更

- `signData` の第2引数に `{ nonce }` が必須になりました。
- `signData` の結果に `type` が加わりました。Kusabit Wallet の `payload` は署名済みの転送ではなくなり、`signature` を別に返します。
- SSS のメッセージは「`nonce`、改行、データ」になりました。0.1 の検証処理はそのままでは使えません。

## 開発

Node.js 24 以降を使います。

```sh
npm install
npm run typecheck
npm test
npm run build
```

## 調査ページ

Kusabit Wallet と SSS の仕様を調べるためのページです。アダプタ本体には含まれません。

| ページ | 調べる内容 |
| --- | --- |
| [インターフェース調査](https://ccharvestasya.github.io/kusabit-sss-adapter/research/interface/) | Kusabit Wallet の内蔵ブラウザが `window` に公開する名前と型。メソッドは実行しません |
| [動作調査](https://ccharvestasya.github.io/kusabit-sss-adapter/research/behavior/) | Kusabit Wallet と SSS のメソッドを実行したときの応答 |
| [アダプタの実機確認](https://ccharvestasya.github.io/kusabit-sss-adapter/research/adapter/) | アダプタを通した接続、トランザクション署名、データ署名 |
| [ディープリンクの確認](https://ccharvestasya.github.io/kusabit-sss-adapter/research/deeplink/) | リンクから開く Kusabit Wallet の画面。解析の結果は[ディープリンク調査](docs/deeplink.md)にあります |

GitHub Pages は `main` ブランチのルートを公開します。調査ページにビルドや外部ライブラリは不要です。`src/` を変更したときは、`npm run build:research` で実機確認ページのアダプタ（`research/adapter/lib/`）を更新します。

## 動作調査の使い方

1. ウォレットをテストネットのアカウントに切り替えます。署名の調査はテストネット以外では実行しません。
2. Kusabit Wallet は内蔵ブラウザで、SSS は拡張機能を入れたブラウザでページを開き、ボタンを上から順に実行します。
3. 署名の前に「署名画面で行う操作」を選び、そのとおりに操作します。承認のほか、拒否、放置、署名画面だけを閉じる操作も調べます。Kusabit Wallet は署名画面のままホームに戻るか画面をロックするとフリーズするため、避けてください。応答が返らないときは「応答待ちをやめる」を押すと次へ進めます。
4. 「結果をコピー」で JSON を取得します。

署名するのは、自分宛てでモザイクなしのトランザクションです。ページはアナウンスせず、結果を外部へ送信しません。JSON ではアドレスと公開鍵の一部を伏せ、アカウント名と署名は記録しません。

## インターフェース調査の使い方

1. Kusabit Wallet の内蔵ブラウザでページを開きます。
2. 読み込み時、読み込み完了時、その3秒後に自動で調査します。「再調査」で手動でも実行できます。
3. 「追加候補」のツリーを展開すると、アクセスパス、型、プロパティディスクリプター、メソッドの引数個数（`Function.length`）、プロトタイプを確認できます。名前やパス、型で検索できます。
4. 「JSON 表示」から全履歴をダウンロードまたはコピーできます。

### 結果の見方

空の iframe とプロパティ名を照合し、標準 API の目安を「共通」として表示します。iframe にも同じ独自 API が注入されると「共通」に含まれる場合があります。候補が見つからないときは「すべて」で検索してください。

調査は端末内で完結します。検出したメソッドや Getter は実行せず、プロパティの値は記録しません。署名・送金・接続承認も行いません。

## ライセンス

[Apache License 2.0](LICENSE)
