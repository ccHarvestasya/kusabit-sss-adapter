# Kusabit Wallet・SSS アダプタ 外部仕様

- 状態：草案（未承認）。アダプタは未実装。
- 対象読者：アダプタの実装者と、アダプタを使う Web アプリの開発者。

## 1. 目的と範囲

Web アプリが、Kusabit Wallet の内蔵ブラウザと SSS Extension（以下 SSS）の違いを意識せず、アカウントの取得とトランザクションの署名を行えるようにする。

| 区分 | 内容 |
| --- | --- |
| 対象 | ウォレットの検出、接続、アカウント取得、ネットワーク取得、トランザクション署名、データ署名（Kusabit Wallet のみ） |
| 対象外 | トランザクションの作成、ハッシュ計算、アナウンス、秘密鍵の取り扱い、連署、メッセージの暗号化・復号、SSS の認証トークン |

## 2. 根拠と確度

本書では、ウォレット側の事実を次の3段階で区別する。

| 表記 | 意味 | 根拠 |
| --- | --- | --- |
| 実機 | Kusabit Wallet の実機で存在を確認した | 調査ページ `research/interface/` の結果画面 |
| KeyStone | 前身の KeyStone で動作を確認済み。Kusabit Wallet での動作は未確認 | [KeyStone の型定義記事](https://qiita.com/ccHarvestasya/items/23097ff2d33935502f7e) |
| SSS ソース | 公開ソースで確認した。実機では未確認 | [SSS-Extension](https://github.com/SafelySignSymbol/SSS-Extension) の `68a97e7`（manifest 3.5.0）、[SSS 開発者ガイド](https://github.com/SafelySignSymbol/SSS-Docs)、[sss-module](https://www.npmjs.com/package/sss-module) 1.0.4 |

この調査ページはメソッドを実行せず値も記録しないため、「実機」で分かるのは名前、型、引数の個数までである。

## 3. ウォレットのインターフェース

### 3.1 Kusabit Wallet

Kusabit Wallet は KeyStone の後継で、API は `window.catapult` に公開される。`window.catapult` は列挙不可、再定義不可、書き換え不可である（実機）。

| メンバー | 実機で確認した型 | 引数と戻り値（KeyStone） |
| --- | --- | --- |
| `isKusabistWallet` | boolean | 記事に記載なし |
| `getActiveAccount` | function(0) | `() => AccountInfo` |
| `getCurrentNetwork` | function(0) | `() => NetworkInfo` |
| `refreshActiveAccount` | function(0) | `() => AccountInfo` |
| `refreshNetwork` | function(0) | `() => NetworkInfo` |
| `requestPermissions` | function(1) | `(permissions: unknown) => Promise<void>`。用途は不明 |
| `requestSignTransaction` | function(1) | `(payloadHex: string) => Promise<string>`。署名済みペイロードの Hex を返す |
| `requestSignData` | function(2) | `(data: string, options: { description: string }) => Promise<SignedData>` |

- 記事にある7つのメソッドは、名前と引数の個数がすべて実機と一致した。`isKusabistWallet` は記事にない。
- `isKusabistWallet` の綴りは画面の表示どおりで、製品名の `Kusabit` とは異なる（`s` が入る）。
- `window.__catapultReceive`（function(1)）も存在する。名前からウォレットの内部通信用と推定されるため、アダプタは使用しない。

KeyStone での戻り値は次のとおり。

```ts
interface AccountInfo { name: string; address: string; publicKey: string; networkType: number }
interface NetworkInfo { name: string; type: number; nodeUrl: string; generationHash: string; epochAdjustment: number }
interface SignedData { originalData: string; signature: string; signerPublicKey: string; prefix: string }
```

`requestSignData` の署名対象は、`prefix + originalData` を UTF-8 にしたバイト列である。

### 3.2 SSS

以下はすべて SSS ソースによる。

| メンバー | 内容 |
| --- | --- |
| `window.installedSSS` | 拡張機能のスクリプトが読み込まれると `true` になる |
| `window.isAllowedSSS()` | `window.SSS` があるか（このサイトが連携済みか）を返す |
| `window.requestSSS()` | 連携済みなら `true`。未連携なら案内を表示して `false` を返す |
| `window.SSS.activeName` / `activeAddress` / `activePublicKey` / `activeNetworkType` | アクティブアカウントの情報 |
| `window.SSS.setTransactionByPayload(payloadHex)` | 署名対象を登録し、署名画面を開く。戻り値なし |
| `window.SSS.requestSign()` | 登録済みの対象への署名を待ち、`payload`、`hash`、`signerPublicKey` などを持つオブジェクトを返す |

アダプタで吸収が必要な挙動は次のとおり。

- `window.SSS` はページの読み込みより遅れて現れる。連携はユーザーが拡張機能のメニューから許可し、その際にページが再読み込みされる。
- 署名は約60秒で失敗する。拒否を伝える仕組みはなく、署名画面を閉じた場合も時間切れまで待つ。失敗時は `Error` ではなく文字列で reject する。
- 署名対象がない状態で `requestSign()` を呼ぶと、Promise ではなく `undefined` が返る。
- 時間切れの後に署名が届くと完了フラグが残り、次の要求に前回の署名が返る可能性がある。
- `window.SSS` のアカウント情報は注入時の値のままで、拡張機能で切り替えても再読み込みまで更新されない。
- 任意のデータへの署名機能はない。

### 3.3 機能の対応

| アダプタの機能 | Kusabit Wallet | SSS |
| --- | --- | --- |
| アカウント取得 | `refreshActiveAccount` | `active*` プロパティ |
| ネットワーク取得 | `refreshNetwork` | `activeNetworkType` のみ |
| トランザクション署名 | `requestSignTransaction` | `setTransactionByPayload` と `requestSign` |
| データ署名 | `requestSignData` | 非対応 |

## 4. アダプタの公開 API

```ts
type WalletType = 'kusabit' | 'sss';

interface WalletAccount {
  name: string;
  address: string;      // ハイフンなし・大文字
  publicKey: string;    // Hex 64文字・大文字
  networkType: number;  // 104: メインネット、152: テストネット
}

interface WalletNetwork {
  networkType: number;
  // SSS からは取得できないため null
  name: string | null;
  nodeUrl: string | null;
  generationHash: string | null;
  epochAdjustment: number | null;
}

interface SignedTransactionResult {
  payload: string;          // 署名済みペイロードの Hex・大文字
  signerPublicKey: string;  // payload から取り出した署名者の公開鍵
}

interface SignedDataResult {
  originalData: string;
  prefix: string;
  signature: string;
  signerPublicKey: string;
}

interface WalletAdapter {
  readonly type: WalletType;
  readonly canSignData: boolean;  // kusabit: true、sss: false
  connect(): Promise<WalletAccount>;
  getAccount(): Promise<WalletAccount>;
  getNetwork(): Promise<WalletNetwork>;
  signTransaction(payload: string): Promise<SignedTransactionResult>;
  signData(data: string, options: { description: string }): Promise<SignedDataResult>;
}

function detectWallets(options?: { timeoutMs?: number }): Promise<WalletAdapter[]>;
```

ウォレットの戻り値が同期か非同期かによらず、アダプタのメソッドはすべて Promise を返す。

### 4.1 `detectWallets`

- `window.catapult.isKusabistWallet === true` なら Kusabit Wallet、`window.installedSSS === true` または `window.SSS` があれば SSS と判定する。
- 1つ以上見つかった時点で返す。見つからなければ `timeoutMs`（既定 3000）まで待ち、空の配列を返す。
- 両方見つかった場合は Kusabit Wallet、SSS の順に返し、選択はアプリに委ねる。
- 検出時に、接続要求や署名要求などの画面を表示しない。

### 4.2 `connect`

- Kusabit Wallet：アカウントを取得して返す。`requestPermissions` は引数の仕様が不明なため呼び出さない。
- SSS：`window.SSS` があればアカウントを返す。なければ `requestSSS()` で案内を表示し、最大3秒待つ。それでも連携されなければ `NOT_CONNECTED` とする。ユーザーが許可するとページが再読み込みされるため、アプリは読み込み後に再度 `connect` を呼ぶ。

### 4.3 `getAccount` / `getNetwork`

- 呼び出すたびにウォレットから取得し、アダプタ内に保持しない。
- SSS のアカウントは、3.2 のとおり切り替え後に古い場合がある。
- 必須の値が欠けている、または形式が違う場合は `INVALID_RESPONSE` とする。

### 4.4 `signTransaction`

入力は、symbol-sdk v3 でシリアライズした未署名トランザクションの Hex とする。symbol-sdk v2 は使用しない。アダプタは次の順に処理する。

1. Hex の形式、先頭4バイトのサイズと実際の長さの一致、ネットワーク種別がアカウントと同じことを確認する。違反は `INVALID_PAYLOAD` とし、ウォレットを呼び出さない。
2. ウォレットに署名を要求する。
3. 返されたペイロードを確認する。105バイト目以降（トランザクション本体）が入力と一致し、署名者の公開鍵が要求時のアカウントと一致し、署名がすべて0ではないこと。違反は `RESULT_MISMATCH` とし、結果を返さない。

手順3により、SSS で前回の署名が返る場合と、署名画面でアカウントを切り替えた場合を検出する。署名の暗号学的な検証は行わない。

アダプタはアナウンスしない。ハッシュは SSS しか返さないため結果に含めず、必要ならアプリが symbol-sdk で計算する。

### 4.5 `signData`

- Kusabit Wallet：`requestSignData` の結果を返す。`originalData` が入力と異なる場合と、署名者がアカウントと異なる場合は `RESULT_MISMATCH` とする。検証側は `prefix + originalData` を UTF-8 にして検証する。
- SSS：`UNSUPPORTED` とする。暗号化や認証トークンで代用しない。

### 4.6 同時実行

署名要求は、ページ内で同時に1件だけとする。処理中の `signTransaction` と `signData` の呼び出しは、アダプタのインスタンスが違っても `BUSY` とする。ウォレットの処理が完了または失敗したら解除する。

## 5. エラー

失敗はすべて `WalletAdapterError`（`Error` の派生。`code` と、元のエラーを入れる `cause` を持つ）で reject する。同期的な例外、文字列での reject、`undefined` の返却もこの形にそろえる。

| `code` | 条件 |
| --- | --- |
| `NOT_CONNECTED` | ウォレットが未連携、またはアカウントを取得できない |
| `UNSUPPORTED` | ウォレットが対応していない機能を呼び出した |
| `BUSY` | 別の署名要求を処理中 |
| `INVALID_PAYLOAD` | 入力のペイロードが不正、またはネットワークが異なる |
| `SIGN_FAILED` | 署名が得られなかった。拒否と時間切れは区別しない |
| `INVALID_RESPONSE` | ウォレットの応答の形式が不正 |
| `RESULT_MISMATCH` | 署名結果が要求した内容またはアカウントと一致しない |

拒否と時間切れを区別しないのは、SSS に両者を区別する手段がなく、Kusabit Wallet の拒否時の応答も未確認のためである。

## 6. 安全上の条件

- 秘密鍵、ニーモニック、パスワードを受け取らない。SSS の `requestSignWithCosignatories` は連署者の秘密鍵をページ内のメッセージで渡すため使用しない。
- 署名は、アプリが署名メソッドを呼んだときだけ要求し、失敗しても自動で再試行しない。
- ペイロード、署名、アカウント情報をログや外部へ送信しない。
- 動作確認はテストネットで行う。

## 7. 確認条件

ウォレットを模したオブジェクトを使う自動テストで、次を確認する。

| 条件 | 期待結果 |
| --- | --- |
| どちらのウォレットもない | `timeoutMs` 経過後に空の配列 |
| `window.SSS` が遅れて現れる | `connect` がアカウントを返す |
| SSS が未連携のまま | `NOT_CONNECTED` |
| 同じ未署名ペイロードを両ウォレットで署名 | 同じ形の結果が返る |
| SSS が前回の別トランザクションの署名を返す | `RESULT_MISMATCH` |
| 要求時と異なるアカウントで署名される | `RESULT_MISMATCH` |
| ネットワークが異なるペイロード | `INVALID_PAYLOAD`。ウォレットは呼ばれない |
| ウォレットが文字列で reject、同期例外、`undefined` | `SIGN_FAILED` の `WalletAdapterError` |
| 署名中に次の署名を要求 | `BUSY`。先の要求は影響を受けない |
| SSS で `signData` | `UNSUPPORTED` |

## 8. 未確認事項

次は実装完了までに、テストネットのアカウントを使って調査ページ `research/behavior/` などを使い実機で確認する。結果が本書と異なる場合は該当箇所を改訂する。

| 対象 | 確認すること | 影響箇所 |
| --- | --- | --- |
| Kusabit Wallet | `isKusabistWallet` の値が `true` か | 4.1 |
| Kusabit Wallet | 各メソッドの戻り値が KeyStone と同じか。同期か非同期か | 3.1、4.3 |
| Kusabit Wallet | `requestPermissions` を呼ばずに取得と署名ができるか。できなければ引数の仕様 | 4.2 |
| Kusabit Wallet | 拒否時、画面を閉じた時、放置した時の応答。応答がないと `BUSY` が解除されない | 4.6、5 |
| Kusabit Wallet | 署名結果の105バイト目以降が入力と一致するか | 4.4 |
| SSS | 配布中の版の挙動が、参照したソースと同じか | 3.2 |
| SSS | symbol-sdk v3 で作成したアグリゲート v3 が、版を変えずに署名されるか。参照したソースの SSS は内部で symbol-sdk 2.0.4 を使い、この SDK を単体で動かすと版が 2 に変わった。実機でも変わる場合は `RESULT_MISMATCH` になる | 4.4 |

次は実装の開始前に決める。

- 配布形式（npm パッケージ、または `<script>` で読み込む単一ファイル）とパッケージ名。
