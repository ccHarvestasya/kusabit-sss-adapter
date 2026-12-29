# Kusabit Wallet・SSS アダプタ 外部仕様

- 状態：0.2.0（2026-12-29 改訂）。初版は 2026-12-27 承認。Kusabit Wallet とのやり取りを公式パッケージに切り替え、`signData` を変更した。実装は `src/`、確認条件のテストは `test/`。
- 配布形式：TypeScript の型定義を含む ES Modules の パッケージ `kusabit-sss-adapter`。npm には公開せず、GitHub からインストールする。
- 対象読者：アダプタの実装者と、アダプタを使う Web アプリの開発者。

## 1. 目的と範囲

Web アプリが、Kusabit Wallet の内蔵ブラウザと SSS Extension（以下 SSS）の違いを意識せず、アカウントの取得とトランザクションの署名を行えるようにする。

| 区分 | 内容 |
| --- | --- |
| 対象 | ウォレットの検出、接続、アカウント取得、ネットワーク取得、トランザクション署名、データ署名 |
| 対象外 | Kusabit Wallet と SSS 以外のウォレット、トランザクションの作成（データ署名用の転送を除く）、ハッシュ計算、アナウンス、秘密鍵の取り扱い、連署、メッセージの暗号化・復号、SSS の認証トークン |

## 2. 根拠と確度

本書では、ウォレット側の事実を次の4段階で区別する。

| 表記 | 意味 | 根拠 |
| --- | --- | --- |
| 実機 | Kusabit Wallet の実機（iOS 27.3.1、テストネット）で確認した | 調査ページ `research/interface/` と `research/behavior/` の結果 |
| KeyStone | 前身の KeyStone で動作を確認済み。Kusabit Wallet での動作は未確認 | [KeyStone の型定義記事](https://qiita.com/ccHarvestasya/items/23097ff2d33935502f7e) |
| 公式 | 公式パッケージのソースか文書で確認した。実機では未確認 | [`@kusabist/catapult-client`](https://www.npmjs.com/package/@kusabist/catapult-client) 0.1.0、[dApp 開発ガイド](https://wallet.kusabist.one/developers)（2026-12-29 時点） |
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
| `requestSignData` | `(data: string, options: { nonce: string }) => Promise<SignedData>`。Kusabit 0.0.2 以降 | 公式 |

- 記事にある7つのメソッドは、名前と引数の個数がすべて実機と一致した。`isKusabistWallet` は記事にない。
- `isKusabistWallet` の綴りは画面の表示どおりで、製品名の `Kusabit` とは異なる（`s` が入る）。
- `window.__catapultReceive`（function(1)）も存在する。名前からウォレットの内部通信用と推定されるため、アダプタは使用しない。

アダプタは、これらを公式パッケージの `getWallet` が返す `Wallet` を通して使う。`window.catapult` を直接読むのは、検出のときだけである。

戻り値の型は次のとおり。`AccountInfo` と `NetworkInfo` は実機、`SignedData` は公式による。

```ts
interface AccountInfo { name: string; address: string; publicKey: string; networkType: number }
interface NetworkInfo { name: string; type: number; nodeUrl: string; generationHash: string; epochAdjustment: number }
interface SignedData { version: 1; payload: string; signature: string; signerPublicKey: string }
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
- `requestSignData` に日本語の文字列と `description` を渡すと、画面を開かずに `code: "InvalidRequest"`、`reason: "UnsupportedType"` で失敗した（0.0.1）。公式ガイドは、データ署名に 0.0.2 以降が必要で、0.0.2 は配信前としている（2026-12-29 時点）。

公式パッケージの挙動は次のとおり（公式）。

- `connect` は、接続済みかによらず `requestPermissions(['account'])` を呼ぶ。接続済みなら確認画面は開かない（実機でも、接続済みの `connect` は4ミリ秒で成功した）。
- ページを開いた直後の `getAccount` は、接続済みでも `null` を返す場合がある。
- 署名の確認中に接続やアカウントが変わると、応答が返らない場合がある。
- 失敗は `CatapultError` になり、`code` と `reason` を持つ。元の値は `cause` に入る。
- トランザクションの `signerPublicKey` が接続中のアカウントと違う場合や、利用者が署名の許可を外した場合は `Unauthorized` になる。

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

| アダプタの機能 | Kusabit Wallet（公式パッケージ） | SSS |
| --- | --- | --- |
| 接続 | `connect` | `requestSSS` で連携を確認 |
| アカウント取得 | `getAccount` | `active*` プロパティ |
| ネットワーク取得 | `getNetwork` | `activeNetworkType` のみ |
| トランザクション署名 | `signTransaction` | `setTransactionByPayload` と `requestSign` |
| データ署名 | `signData` | トランザクション署名で代用 |

SSS のデータ署名は、データを入れた転送への署名で代用する（4.5）。このため、結果の形式と検証方法はウォレットごとに異なる。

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

interface SignDataOptions {
  nonce: string;            // A-Z a-z 0-9 - _ の22〜64文字
}

type SignedDataResult =
  | {
      type: 'kusabit';
      version: 1;
      payload: string;          // 署名されたバイト列の Hex・大文字
      signature: string;        // payload に対する Ed25519 の署名の Hex・大文字
      signerPublicKey: string;
    }
  | {
      type: 'sss';
      payload: string;          // nonce とデータを入れた署名済み転送の Hex・大文字
      signerPublicKey: string;
    };

interface WalletAdapter {
  readonly type: WalletType;
  connect(): Promise<WalletAccount>;
  getAccount(): Promise<WalletAccount>;
  getNetwork(): Promise<WalletNetwork>;
  signTransaction(payload: string): Promise<SignedTransactionResult>;
  signData(data: string, options: SignDataOptions): Promise<SignedDataResult>;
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

- Kusabit Wallet：公式パッケージの `connect` を呼び、アカウントを返す。拒否された場合は `USER_REJECTED`、それ以外の失敗は `NOT_CONNECTED` とする。
- SSS：`window.SSS` があればアカウントを返す。なければ `requestSSS()` で連携を確認し、`window.SSS` が遅れて現れる場合に備えて最大3秒待つ。それでもなければ `NOT_CONNECTED` とする。アプリは「Link to SSS」での連携方法をユーザーに案内し、ページの再読み込み後に再度 `connect` を呼ぶ。

### 4.3 `getAccount` / `getNetwork`

- 呼び出すたびにウォレットから取得し、アダプタ内に保持しない。
- ウォレット側で切り替えた直後は、古い値を返す場合がある（3.1、3.2）。署名時の不一致は 4.4 の確認で検出する。
- Kusabit Wallet のアカウントが `null` の場合は `NOT_CONNECTED` とする。`getAccount` からは接続を要求しない。ページを開いた直後は接続済みでも `null` の場合があるため、アプリは先に `connect` を呼ぶ。
- 必須の値が欠けている、または形式が違う場合は `INVALID_RESPONSE` とする。

### 4.4 `signTransaction`

入力は、symbol-sdk v3 でシリアライズした未署名トランザクションの Hex とする。symbol-sdk v2 は使用しない。アダプタは次の順に処理する。

1. Hex の形式、先頭4バイトのサイズと実際の長さの一致、ネットワーク種別がアカウントと同じことを確認する。違反は `INVALID_PAYLOAD` とし、ウォレットを呼び出さない。
2. ウォレットに署名を要求する。
3. 返されたペイロードを確認する。105バイト目以降（トランザクション本体）が入力と一致し、署名者の公開鍵が要求時のアカウントと一致し、署名がすべて0ではないこと。違反は `RESULT_MISMATCH` とし、結果を返さない。

手順3により、SSS で前回の署名が返る場合と、署名画面でアカウントを切り替えた場合を検出する。署名の暗号学的な検証は行わない。

アダプタはアナウンスしない。ハッシュは SSS しか返さないため結果に含めず、必要ならアプリが symbol-sdk で計算する。

### 4.5 `signData`

データと `nonce` に署名する。`nonce` は `A-Z a-z 0-9 - _` の22〜64文字とし、認証に使う場合はサーバーが128ビット以上の乱数で発行して、1回だけ使えるようにする。

データは空でない文字列とし、UTF-8 での上限は、Kusabit Wallet が2048バイト、SSS が `nonce` と改行を合わせて1023バイトとする（`nonce` が64文字ならデータは958バイトまで）。`nonce` やデータがこの条件に合わない場合と、データを UTF-8 で表せない場合は `INVALID_PAYLOAD` とし、ウォレットを呼び出さない。

#### Kusabit Wallet

公式パッケージの `signData` を使う。Kusabit 0.0.2 以降が必要で、それより前の版では `SIGN_FAILED` になる（`cause.reason` は `UnsupportedType`）。

- LF 以外の制御文字、ゼロ幅の文字、文字の向きを変える制御文字を含むデータと、空白と改行だけのデータは、ウォレットが拒否する。アダプタは `INVALID_PAYLOAD` とする。
- アダプタは、返された公開鍵と `payload` 内の公開鍵が要求時のアカウントと一致し、`payload` の末尾が要求した `nonce` とデータに一致し、署名がすべて0ではないことを確認する。違反は `RESULT_MISMATCH` とする。ネットワーク、依頼元、署名の有効性は確認しない。

`payload` のバイト列と、サーバーでの検証方法は、公式の [dApp 開発ガイド](https://wallet.kusabist.one/developers)に従う。

#### SSS

`nonce`、改行（LF）、データの順につないだ文字列を平文メッセージに入れた転送を作り、`signTransaction` と同じ手順で署名と確認を行う。`nonce` は改行を含まないため、最初の改行で区切れる。転送は次の内容で固定する。

| 項目 | 値 |
| --- | --- |
| 種別 | 転送 v1。ネットワークはアカウントと同じ |
| 宛先 | 署名するアカウント自身 |
| モザイク | なし |
| メッセージ | `0x00` に続けて、`nonce`、改行、データの UTF-8 |
| 手数料 | 0 |
| 有効期限 | 1（ネットワークの開始から1ミリ秒後。常に期限切れ） |

- 期限切れにするのは、署名済みの転送を第三者がアナウンスしても受理されないようにするためである。アプリもアナウンスしない。
- 署名画面には転送として表示される。アプリは、送金ではなくデータへの署名であることを事前に説明する。

署名を受け取った側は、symbol-sdk v3 で次をすべて確認する。

1. 転送の各項目が上の表と一致し、メッセージが期待する `nonce` とデータに一致すること。
2. 宛先が `signerPublicKey` から求めたアドレスと一致し、署名が有効であること。

Kusabit Wallet と異なり、SSS の署名対象には依頼元のサイトが含まれない。本人確認に使う場合は、サイトのドメインをデータに含める。含めない場合、他サイト向けの署名を使い回されるおそれがある。どちらのウォレットでも、サーバーは `nonce` の一致と未使用を確認する。

### 4.6 同時実行

署名要求は、ページ内で同時に1件だけとする。処理中の `signTransaction` と `signData` の呼び出しは、アダプタのインスタンスが違っても `BUSY` とする。ウォレットの処理が完了または失敗したら解除する。アダプタは独自の時間切れを設けず、ウォレットが応答しない場合は、ページを再読み込みするまで解除しない。応答待ちの間に次の署名を要求すると、どちらの結果か分からなくなるためである。

## 5. エラー

失敗はすべて `WalletAdapterError`（`Error` の派生。`code` と、元のエラーを入れる `cause` を持つ）で reject する。同期的な例外、文字列での reject、`undefined` の返却もこの形にそろえる。

| `code` | 条件 |
| --- | --- |
| `NOT_CONNECTED` | ウォレットが未連携、またはアカウントやネットワークを取得できない。Kusabit Wallet で署名の許可がない場合も含む |
| `BUSY` | 別の署名要求を処理中。Kusabit Wallet が `Busy` を返した場合も含む |
| `INVALID_PAYLOAD` | 入力のペイロード、データ、`nonce` が不正、またはネットワークが異なる。Kusabit Wallet が `InvalidRequest` の `Malformed` か `WrongNetwork` を返した場合も含む |
| `USER_REJECTED` | ユーザーが署名または接続を拒否した。Kusabit Wallet のみ |
| `SIGN_FAILED` | 拒否と判別できない理由で署名が得られなかった。SSS では拒否と時間切れも含む |
| `INVALID_RESPONSE` | ウォレットの応答の形式が不正 |
| `RESULT_MISMATCH` | 署名結果が要求した内容またはアカウントと一致しない |

Kusabit Wallet の失敗では、`cause` に公式パッケージの `CatapultError` が入る。`USER_REJECTED` は、その `code: "UserRejected"` から変換する。SSS には拒否を伝える仕組みがないため、アプリは `SIGN_FAILED` も拒否の可能性があるものとして扱う。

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
| Kusabit Wallet のアカウントがまだ届いていない | `getAccount` は `NOT_CONNECTED`、`connect` はアカウントを返す |
| Kusabit Wallet で接続を拒否 | `USER_REJECTED`。再度 `connect` を呼べる |
| 同じ未署名ペイロードを両ウォレットで署名 | 同じ形の結果が返る |
| SSS が前回の別トランザクションの署名を返す | `RESULT_MISMATCH` |
| 要求時と異なるアカウントで署名される | `RESULT_MISMATCH` |
| ネットワークが異なるペイロード | `INVALID_PAYLOAD`。ウォレットは呼ばれない |
| Kusabit Wallet が `UserRejected` で reject | `USER_REJECTED`。続けて次の署名を要求できる |
| ウォレットが文字列で reject、同期例外、`undefined` | `SIGN_FAILED` の `WalletAdapterError` |
| Kusabit Wallet で `signData` | 公式の形式の結果が返り、署名を検証できる |
| Kusabit Wallet の `signData` が、別のデータ、`nonce`、アカウントの署名を返す | `RESULT_MISMATCH` |
| Kusabit Wallet が `signData` に対応していない | `SIGN_FAILED` |
| SSS で `signData` | `nonce` とデータを入れた期限切れの転送が返り、symbol-sdk v3 で署名を検証できる |
| `signData` に条件外のデータまたは `nonce` | `INVALID_PAYLOAD`。ウォレットは呼ばれない |
| 署名中に次の署名を要求 | `BUSY`。先の要求は影響を受けない |

## 8. 未確認事項

初版（0.1.0）の動作は、両ウォレットの実機とテストネットのアカウントを使い、`research/adapter/` で確認した（2026-12-27）。確認した範囲は、接続、アカウントとネットワークの取得、転送・アグリゲート v3・データへの署名、Kusabit Wallet での署名の拒否（`USER_REJECTED`）、SSS での署名の失敗（`SIGN_FAILED`）と二重の要求（`BUSY`）である。

0.2.0 の動作は、同じページで 2026-12-29 に確認した。

| 対象 | 確認した結果 |
| --- | --- |
| Kusabit Wallet（iOS、`signData` に未対応の版） | 接続、アカウントとネットワークの取得、転送とアグリゲート v3 への署名が成功した。署名の拒否は `USER_REJECTED`、`signData` は `SIGN_FAILED`（`InvalidRequest: UnsupportedType`）になった。接続済みの `connect` は4ミリ秒で成功した |
| SSS（Windows の Chrome） | 接続、アカウントとネットワークの取得、転送とアグリゲート v3 への署名、`nonce` を含む `signData` が成功し、署名も有効だった |

次は未確認である。結果が本書と異なる場合は該当箇所を改訂する。

| 対象 | 確認すること | 影響箇所 |
| --- | --- | --- |
| Kusabit Wallet 0.0.2 | `signData` の結果の形式と署名対象のバイト列 | 4.5 |
| テストネット | `signData` で作った署名済みの転送が、アナウンスしても期限切れで拒否されるか | 4.5 |
