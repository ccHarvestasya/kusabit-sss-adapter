# Kusabit Wallet・SSS アダプタ 外部仕様

- 状態：初版（2026-12-27 承認）。実装は `src/`、確認条件のテストは `test/`。
- 配布形式：TypeScript の型定義を含む ES Modules の パッケージ `kusabit-sss-adapter`。npm には公開せず、GitHub からインストールする。
- 対象読者：アダプタの実装者と、アダプタを使う Web アプリの開発者。

## 1. 目的と範囲

Web アプリが、Kusabit Wallet の内蔵ブラウザと SSS Extension（以下 SSS）の違いを意識せず、アカウントの取得とトランザクションの署名を行えるようにする。

| 区分 | 内容 |
| --- | --- |
| 対象 | ウォレットの検出、接続、アカウント取得、ネットワーク取得、トランザクション署名、データ署名 |
| 対象外 | Kusabit Wallet と SSS 以外のウォレット、トランザクションの作成（データ署名用の転送を除く）、ハッシュ計算、アナウンス、秘密鍵の取り扱い、連署、メッセージの暗号化・復号、SSS の認証トークン |

## 2. 根拠と確度

本書では、ウォレット側の事実を次の3段階で区別する。

| 表記 | 意味 | 根拠 |
| --- | --- | --- |
| 実機 | Kusabit Wallet の実機（iOS 27.3.1、テストネット）で確認した | 調査ページ `research/interface/` と `research/behavior/` の結果 |
| KeyStone | 前身の KeyStone で動作を確認済み。Kusabit Wallet での動作は未確認 | [KeyStone の型定義記事](https://qiita.com/ccHarvestasya/items/23097ff2d33935502f7e) |
| SSS ソース | 公開ソースで確認した。実機では未確認 | [SSS-Extension](https://github.com/SafelySignSymbol/SSS-Extension) の `68a97e7`（manifest 3.5.0）、[SSS 開発者ガイド](https://github.com/SafelySignSymbol/SSS-Docs)、[sss-module](https://www.npmjs.com/package/sss-module) 1.0.4 |

## 3. ウォレットのインターフェース

### 3.1 Kusabit Wallet

Kusabit Wallet は KeyStone の後継で、API は `window.catapult` に公開される。`window.catapult` は列挙不可、再定義不可、書き換え不可である（実機）。

| メンバー | 引数と戻り値 | 確度 |
| --- | --- | --- |
| `isKusabistWallet` | `true` | 実機 |
| `getActiveAccount` | `() => AccountInfo` | 実機 |
| `getCurrentNetwork` | `() => NetworkInfo` | 実機 |
| `refreshActiveAccount` | `() => AccountInfo` | 実機 |
| `refreshNetwork` | `() => NetworkInfo` | 実機 |
| `requestPermissions` | `(permissions?: unknown) => Promise<void>` | 実機。`permissions` は省略できる |
| `requestSignTransaction` | `(payloadHex: string) => Promise<string>`。署名済みペイロードの Hex を返す | 実機 |
| `requestSignData` | `(data: string, options: { description: string }) => Promise<SignedData>` | KeyStone。実機では失敗した |

- 記事にある7つのメソッドは、名前と引数の個数がすべて実機と一致した。`isKusabistWallet` は記事にない。
- `isKusabistWallet` の綴りは画面の表示どおりで、製品名の `Kusabit` とは異なる（`s` が入る）。
- `window.__catapultReceive`（function(1)）も存在する。名前からウォレットの内部通信用と推定されるため、アダプタは使用しない。

戻り値の型は次のとおり。`AccountInfo` と `NetworkInfo` は実機、`SignedData` は KeyStone による。

```ts
interface AccountInfo { name: string; address: string; publicKey: string; networkType: number }
interface NetworkInfo { name: string; type: number; nodeUrl: string; generationHash: string; epochAdjustment: number }
interface SignedData { originalData: string; signature: string; signerPublicKey: string; prefix: string }
```

実機で確認した挙動は次のとおり。

- アカウントとネットワークの取得は同期的に値を返す。アドレスはハイフンなし、公開鍵は大文字の Hex である。
- `window.catapult` と `isKusabistWallet` は、サイトの接続状態によらず検出できる。
- 未接続の状態で `getActiveAccount` を呼ぶと、`code: "Unauthorized"`、`reason: "Call requestPermissions first"` の例外になる。`refreshActiveAccount` も同じ処理を使う（関数の定義による）。
- `refreshActiveAccount` と `refreshNetwork` は、ウォレットに最新の状態を要求したうえで、その応答を待たずに手元の値を返す。変更は次回以降の呼び出しに反映される（関数の定義による）。
- `requestPermissions` は引数を省略すると `null` を渡し、成功しても値を返さない。未接続の状態で引数なしで呼ぶと接続の確認画面が開き、許可すると直後からアカウントを取得できる。拒否すると `code: "UserRejected"` で reject され、未接続のままとなる。接続済みの状態では、画面を開かずにすぐ成功する。
- symbol-sdk v3 の形式の転送とアグリゲート v3 に署名でき、105バイト目以降は入力と一致し、署名も有効だった。
- 失敗は、`code` を持つ `Error` で reject される。`reason` は付く場合と付かない場合がある。
- 署名画面を閉じる方法は、承認か拒否だけである。拒否すると `code: "UserRejected"` で reject される。
- 手数料を0、有効期限を過去にした転送にも署名できた。
- 署名画面を90秒放置しても、時間切れにならず応答待ちが続く。
- 署名画面の表示中に、ホームへ戻る操作や画面ロックでアプリがバックグラウンドに移ると、フリーズして応答を確認できない。ウォレット側の問題であり、アダプタでは回避できない。
- `requestSignData` に日本語の文字列と `description` を渡すと、画面を開かずに `code: "InvalidRequest"`、`reason: "UnsupportedType"` で失敗した。開発者は、任意のデータへの署名をバージョン 0.0.2 に入れる予定だと X で告知している（2026年12月）。

KeyStone の `requestSignData` の署名対象は、`prefix + originalData` を UTF-8 にしたバイト列である。

### 3.2 SSS

以下は SSS ソースによる。このうち、連携の確認、アカウントの取得、署名の成功は、配布中の SSS（Windows の Chrome、テストネット）の実機でも確認した。

| メンバー | 内容 |
| --- | --- |
| `window.installedSSS` | 拡張機能のスクリプトが読み込まれると `true` になる |
| `window.isAllowedSSS()` | `window.SSS` があるか（このサイトが連携済みか）を返す |
| `window.requestSSS()` | 連携しているかを確認する。連携済みなら `true`、未連携なら `false`（実機で確認）。未連携の場合は画面の隅に3秒間メッセージを出すだけで、連携を許可する画面は開かない |
| `window.SSS.activeName` / `activeAddress` / `activePublicKey` / `activeNetworkType` | アクティブアカウントの情報 |
| `window.SSS.setTransactionByPayload(payloadHex)` | 署名対象を登録し、署名画面を開く。戻り値なし |
| `window.SSS.requestSign()` | 登録済みの対象への署名を待ち、`payload`、`hash`、`signerPublicKey` などを持つオブジェクトを返す |

アダプタで吸収が必要な挙動は次のとおり。

- `window.SSS` はページの読み込みより遅れて現れる。連携を Web アプリから要求する手段はない。ユーザーがページの右クリックメニューで「Link to SSS」を選ぶか、SSS の設定ページで URL を登録する。右クリックメニューの場合、ページは再読み込みされる。
- 署名は約60秒で失敗する。拒否を伝える仕組みはなく、署名画面を閉じた場合も時間切れまで待つ。失敗時は `Error` ではなく文字列で reject する。
- 署名対象がない状態で `requestSign()` を呼ぶと、Promise ではなく `undefined` が返る。
- 時間切れの後に署名が届くと完了フラグが残り、次の要求に前回の署名が返る可能性がある。
- `window.SSS` のアカウント情報は注入時の値のままで、拡張機能で切り替えても再読み込みまで更新されない。
- 任意のデータへの署名機能はない。

実機で確認した挙動は次のとおり。

- `window.SSS` は、ページを開いてから約0.5秒後に現れた。
- アカウントは同期的に取得できる。アドレスはハイフンなし、公開鍵は大文字の Hex である。
- symbol-sdk v3 の形式の転送とアグリゲート v3 に署名でき、版を含む105バイト目以降は入力と一致し、署名も有効だった。
- 手数料を0、有効期限を過去にした転送にも署名できた。
- 署名画面を放置すると、約60秒後に文字列 `ERROR: The transaction was not signed.` で reject された。署名画面だけを閉じた場合は、直後は応答待ちのままだった。時間切れはページ側で計測しているため、放置と同じく約60秒で失敗すると見込む（ソースによる）。

### 3.3 機能の対応

| アダプタの機能 | Kusabit Wallet | SSS |
| --- | --- | --- |
| アカウント取得 | `refreshActiveAccount` | `active*` プロパティ |
| ネットワーク取得 | `refreshNetwork` | `activeNetworkType` のみ |
| トランザクション署名 | `requestSignTransaction` | `setTransactionByPayload` と `requestSign` |
| データ署名 | トランザクション署名で代用 | トランザクション署名で代用 |

データ署名は、データを入れた転送への署名で代用する（4.5）。両ウォレットの実機で署名できることを確認した。Kusabit Wallet 0.0.2 で `requestSignData` が使えるようになっても、結果の形式を両ウォレットでそろえるため、初版の `signData` では使用しない。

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
  payload: string;          // データを入れた署名済み転送の Hex・大文字
  signerPublicKey: string;
}

interface WalletAdapter {
  readonly type: WalletType;
  connect(): Promise<WalletAccount>;
  getAccount(): Promise<WalletAccount>;
  getNetwork(): Promise<WalletNetwork>;
  signTransaction(payload: string): Promise<SignedTransactionResult>;
  signData(data: string): Promise<SignedDataResult>;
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

- Kusabit Wallet：アカウントを取得して返す。`Unauthorized` の場合だけ `requestPermissions()` を引数なしで呼び、成功したら取得し直す。拒否された場合は `USER_REJECTED`、許可後も取得できない場合は `NOT_CONNECTED` とする。
- SSS：`window.SSS` があればアカウントを返す。なければ `requestSSS()` で連携を確認し、`window.SSS` が遅れて現れる場合に備えて最大3秒待つ。それでもなければ `NOT_CONNECTED` とする。アプリは「Link to SSS」での連携方法をユーザーに案内し、ページの再読み込み後に再度 `connect` を呼ぶ。

### 4.3 `getAccount` / `getNetwork`

- 呼び出すたびにウォレットから取得し、アダプタ内に保持しない。
- ウォレット側で切り替えた直後は、古い値を返す場合がある（3.1、3.2）。署名時の不一致は 4.4 の確認で検出する。
- Kusabit Wallet が `Unauthorized` を返した場合は `NOT_CONNECTED` とする。`getAccount` からは接続を要求しない。
- 必須の値が欠けている、または形式が違う場合は `INVALID_RESPONSE` とする。

### 4.4 `signTransaction`

入力は、symbol-sdk v3 でシリアライズした未署名トランザクションの Hex とする。symbol-sdk v2 は使用しない。アダプタは次の順に処理する。

1. Hex の形式、先頭4バイトのサイズと実際の長さの一致、ネットワーク種別がアカウントと同じことを確認する。違反は `INVALID_PAYLOAD` とし、ウォレットを呼び出さない。
2. ウォレットに署名を要求する。
3. 返されたペイロードを確認する。105バイト目以降（トランザクション本体）が入力と一致し、署名者の公開鍵が要求時のアカウントと一致し、署名がすべて0ではないこと。違反は `RESULT_MISMATCH` とし、結果を返さない。

手順3により、SSS で前回の署名が返る場合と、署名画面でアカウントを切り替えた場合を検出する。署名の暗号学的な検証は行わない。

アダプタはアナウンスしない。ハッシュは SSS しか返さないため結果に含めず、必要ならアプリが symbol-sdk で計算する。

### 4.5 `signData`

データを平文メッセージに入れた転送を作り、`signTransaction` と同じ手順で署名と確認を行う。転送は次の内容で固定する。

| 項目 | 値 |
| --- | --- |
| 種別 | 転送 v1。ネットワークはアカウントと同じ |
| 宛先 | 署名するアカウント自身 |
| モザイク | なし |
| メッセージ | `0x00` に続けて、データの UTF-8 |
| 手数料 | 0 |
| 有効期限 | 1（ネットワークの開始から1ミリ秒後。常に期限切れ） |

- 期限切れにするのは、署名済みの転送を第三者がアナウンスしても受理されないようにするためである。アプリもアナウンスしない。
- データは UTF-8 で1〜1023バイトとする（メッセージの上限1024バイトから先頭の1バイトを除いた長さ）。範囲外と、UTF-8 で表せない文字列は `INVALID_PAYLOAD` とし、ウォレットを呼び出さない。
- 署名画面には転送として表示される。アプリは、送金ではなくデータへの署名であることを事前に説明する。

署名を受け取った側は、symbol-sdk v3 で次をすべて確認する。

1. 転送の各項目が上の表と一致し、メッセージが期待するデータと一致すること。
2. 宛先が `signerPublicKey` から求めたアドレスと一致し、署名が有効であること。

本人確認に使う場合は、サーバーが発行した使い捨ての値、サイトのドメイン、発行時刻をデータに含め、サーバーで一致と未使用を確認する。含めない場合、過去の署名や他サイト向けの署名を使い回される。

### 4.6 同時実行

署名要求は、ページ内で同時に1件だけとする。処理中の `signTransaction` と `signData` の呼び出しは、アダプタのインスタンスが違っても `BUSY` とする。ウォレットの処理が完了または失敗したら解除する。アダプタは独自の時間切れを設けず、ウォレットが応答しない場合は、ページを再読み込みするまで解除しない。応答待ちの間に次の署名を要求すると、どちらの結果か分からなくなるためである。

## 5. エラー

失敗はすべて `WalletAdapterError`（`Error` の派生。`code` と、元のエラーを入れる `cause` を持つ）で reject する。同期的な例外、文字列での reject、`undefined` の返却もこの形にそろえる。

| `code` | 条件 |
| --- | --- |
| `NOT_CONNECTED` | ウォレットが未連携、またはアカウントやネットワークを取得できない |
| `BUSY` | 別の署名要求を処理中 |
| `INVALID_PAYLOAD` | 入力のペイロードまたはデータが不正、またはネットワークが異なる |
| `USER_REJECTED` | ユーザーが署名または接続を拒否した。Kusabit Wallet のみ |
| `SIGN_FAILED` | 拒否と判別できない理由で署名が得られなかった。SSS では拒否と時間切れも含む |
| `INVALID_RESPONSE` | ウォレットの応答の形式が不正 |
| `RESULT_MISMATCH` | 署名結果が要求した内容またはアカウントと一致しない |

`USER_REJECTED` は、Kusabit Wallet の `code: "UserRejected"` から変換する。SSS には拒否を伝える仕組みがないため、アプリは `SIGN_FAILED` も拒否の可能性があるものとして扱う。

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
| Kusabit Wallet が最初に `Unauthorized` を返す | `requestPermissions` を1回呼んだ後にアカウントを返す |
| Kusabit Wallet で接続を拒否 | `USER_REJECTED`。再度 `connect` を呼べる |
| 同じ未署名ペイロードを両ウォレットで署名 | 同じ形の結果が返る |
| SSS が前回の別トランザクションの署名を返す | `RESULT_MISMATCH` |
| 要求時と異なるアカウントで署名される | `RESULT_MISMATCH` |
| ネットワークが異なるペイロード | `INVALID_PAYLOAD`。ウォレットは呼ばれない |
| Kusabit Wallet が `UserRejected` で reject | `USER_REJECTED`。続けて次の署名を要求できる |
| ウォレットが文字列で reject、同期例外、`undefined` | `SIGN_FAILED` の `WalletAdapterError` |
| 両ウォレットで同じアカウントが同じデータに `signData` | 署名を除いて同じペイロードになり、symbol-sdk v3 で署名を検証できる |
| `signData` に空文字列または1024バイト以上のデータ | `INVALID_PAYLOAD`。ウォレットは呼ばれない |
| 署名中に次の署名を要求 | `BUSY`。先の要求は影響を受けない |

## 8. 未確認事項

アダプタの動作は、両ウォレットの実機とテストネットのアカウントを使い、`research/adapter/` で確認した（2026-12-27）。確認した範囲は、接続、アカウントとネットワークの取得、転送・アグリゲート v3・データへの署名、Kusabit Wallet での署名の拒否（`USER_REJECTED`）、SSS での署名の失敗（`SIGN_FAILED`）と二重の要求（`BUSY`）である。

次は未確認である。結果が本書と異なる場合は該当箇所を改訂する。

| 対象 | 確認すること | 影響箇所 |
| --- | --- | --- |
| Kusabit Wallet 0.0.2 | `requestSignData` の引数、戻り値、署名対象のバイト列。初版の完了条件には含めない | 3.3 |
| テストネット | `signData` で作った署名済みの転送が、アナウンスしても期限切れで拒否されるか | 4.5 |
