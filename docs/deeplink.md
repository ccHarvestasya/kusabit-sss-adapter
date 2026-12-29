# Kusabit Wallet ディープリンク調査

- 状態：Android 版の静的解析と、iOS の実機確認が完了（2026-12-27）。Android の実機では未確認。
- 対象読者：アダプタの開発者と、Kusabit Wallet へのリンクを検討する Web アプリの開発者。

## 0. 追記（2026-12-29）

公式パッケージ [`@kusabist/catapult-client`](https://www.npmjs.com/package/@kusabist/catapult-client) 0.1.0 に、ページを Kusabit Wallet の内蔵ブラウザで開くリンクを作る `openInKusabitUrl` が加わった。リンクは `https://kusabist.one/o#1/…` の形で、Kusabit 0.0.2 以降が必要である。実機では確認していない。

以下は 0.0.1 を調べた結果である。dApp を開くリンクには、公式の `openInKusabitUrl` を使う。

## 1. 結論

- `kusabit://` のリンクで、アプリの画面を開ける。
- 送金画面には、宛先とモザイクを渡せる。
- dApp の URL を渡し、内蔵ブラウザで開くリンクは見つからなかった。
- 接続や署名を要求するリンクと、結果を呼び出し元に返す仕組みも見つからなかった。このため、アダプタの機能にはディープリンクを使えない。

ここに挙げるリンクは Android 版の解析で分かり、iOS の実機で動作を確認したものだが、公開された仕様ではない。アプリの更新で予告なく変わる可能性がある。

## 2. 調査対象と方法

| 項目 | 内容 |
| --- | --- |
| アプリ | Android 版 `one.kusabist.kusabit` 0.0.1（versionCode 1） |
| APK の SHA-256 | `564d126440e2b1b83e4a745024e5827cfed4a5c1225d54d9a127c1bbe35945e1` |
| マニフェスト | バイナリ XML を復号し、`intent-filter` を確認した |
| JavaScript | Hermes バイトコード（version 99）を `hermes-compiler` 260318099.0.9 の `hermesc` で逆アセンブルし、画面の一覧とパラメータを読む処理を確認した |

APK と解析の生成物は、リポジトリに含めない。

## 3. スキーム

`MainActivity` が次のスキームを受け付ける。`BROWSABLE` の指定があり、ブラウザのリンクからも起動できる。

| スキーム | 内容 |
| --- | --- |
| `kusabit` | アプリの設定（`app.config`）で指定されたスキーム |
| `exp+kusabit` | Expo が開発用に加えたものと推定される。iOS の実機でも開けたが、利用しない |

- `https` の App Links は宣言されていない。
- `web+symbol` など、Symbol の共通スキームは宣言されていない。

## 4. 画面とパラメータ

画面の遷移には expo-router が使われ、URL のパスが画面に対応する。

| URL | 画面 | パラメータ |
| --- | --- | --- |
| `kusabit:///` | ウォレット | `sendTo`、`sendMosaic` |
| `kusabit://assets` | 資産 | なし |
| `kusabit://contacts` | 連絡先 | なし |
| `kusabit://dapps` | dApps（Kusabi タブ） | なし |
| `kusabit://settings` | 設定 | `page` |

リンクを書き換える独自の処理（expo-router の `+native-intent`）は含まれていない。

### 4.1 送金画面

```text
kusabit:///?sendTo=<アドレス>&sendMosaic=<モザイク ID>
```

- どちらか一方だけでもよい。有効なアカウントがあるときに、値を初期値とした送金画面が開く。
- リンクを受け取る処理は、送金画面を開いてパラメータを消すだけで、署名や送信を呼び出さない。
- 金額とメッセージを渡すパラメータはない。
- アドレスのハイフンの有無、モザイク ID の大文字と小文字、不正な値の扱いは確認していない。

### 4.2 設定画面

| `page` の値 | 開く設定 |
| --- | --- |
| `network` | ネットワーク |
| `accounts` | アカウント |
| `language` | 言語 |

これ以外の値は無視され、設定画面の最初の表示になる。

## 5. dApp を開く方法

dApps 画面には、リンクのパラメータを読む処理がない。`kusabit://dapps` で画面を開き、dApp の URL はユーザーが入力するか QR コードで読み取る。

[サンプル dApp](https://demo.kusabist.one/) も、アプリの外で開いたときは「Kusabi」タブで QR コードを読み取るか URL を入力するよう案内している（2026-12-27 時点）。

## 6. 実機確認

[ディープリンクの確認ページ](https://ccharvestasya.github.io/kusabit-sss-adapter/research/deeplink/)を、アプリを入れたスマートフォンの Chrome や Safari で開いて行う。手順はページに記載している。

iOS では、ページの13個のリンクをアプリの終了時と起動中の両方で試し、すべて予想どおりだった。

| 項目 | iOS での確認環境 |
| --- | --- |
| 確認日 | 2026-12-27 |
| OS | iOS 27.3.1 |
| ブラウザ | Chrome 159.0.8154.57 |
| アプリの版 | 0.0.1 |

| 確認すること | Android | iOS |
| --- | --- | --- |
| 各画面が開く | 未確認 | 確認済み |
| 設定の `page` で各項目が開く | 未確認 | 確認済み |
| 送金画面に宛先とモザイクが入る | 未確認 | 確認済み |
| `kusabit://dapps?url=…` で URL が無視される | 未確認 | 確認済み |
| アプリ終了時と起動中で結果が同じになる | 未確認 | 確認済み |

iOS の Safari では確認していない。iOS 版のアプリは解析していない。Android 版に含まれる共通の設定では、スキームは同じ `kusabit` である。

Android では、adb からも確認できる。

```sh
adb shell "am start -a android.intent.action.VIEW -d 'kusabit://settings?page=network'"
```
