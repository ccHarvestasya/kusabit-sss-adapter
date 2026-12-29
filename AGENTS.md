# AGENTS.md

## 対象と責務

- このリポジトリの責務：Kusabit Wallet と SSS を簡単に使えるようにするアダプタを作成する。
- 作業対象：アダプタ（`src/`、`test/`）と文書（`README.md`、`docs/`）。パッケージ名は `kusabit-sss-adapter`。npm には公開せず、GitHub からインストールして使う。
- `research/` はウォレットの調査用ページ。`interface/` は公開される名前と型を調べ、`behavior/` はメソッドを実行して応答を調べる。`adapter/` はアダプタを通した動作を実機で確認する。`deeplink/` は Kusabit Wallet のディープリンクを実機で確認する。`adapter/lib/` は `npm run build:research` の生成物で、直接編集しない。アダプタ本体には含めない。
- `.agents/` は https://github.com/ccHarvestasya/.agents を Git Subtree で取り込んだもの。スキルの変更は上流で行い、このリポジトリでは直接編集しない。

## 正式資料

| 種別                 | 所在        |
| -------------------- | ----------- |
| 目的・使い方 | `README.md` |
| アダプタの外部仕様 | `docs/adapter-spec.md` |
| ディープリンクの調査結果 | `docs/deeplink.md` |

要件・基本設計の独立した文書はない。

## Change-aware validation

CI は未導入。コマンドはリポジトリのルートで実行する。

| 変更範囲               | 検証手順・コマンド |
| ---------------------- | ------------------ |
| 文書のみ               | リンク・参照と、対象の実際の動作との一致を確認する |
| `src/`、`test/`、パッケージの設定 | `npm run typecheck`、`npm test`、`npm run build`。`src/` を変更したら `npm run build:research` も実行し、生成物をコミットする |
| `.agents/` の更新      | `node .agents/scripts/validate.mjs` |
| `research/interface/`  | 静的サーバーで配信してブラウザで開き、自動調査、再調査、絞り込み、検索、JSON の表示・コピー・ダウンロードと、コンソールにエラーがないことを確認する |
| `research/behavior/`、`research/adapter/` | 静的サーバーで配信し、ウォレットを模したオブジェクトで各ボタン、応答なし、テストネット以外の拒否を確認する。`payload.js` を変更したら、生成したペイロードと署名検証を symbol-sdk v3 の出力と照合する |
| `research/deeplink/` | 静的サーバーで配信してブラウザで開き、各リンクの URL、宛先とモザイク ID の入力検査、結果の保存・コピー・消去と、コンソールにエラーがないことを確認する |

Kusabit Wallet と SSS での確認は実機が必要。実施していない場合は未確認と報告する。

## プロジェクト固有のルール

- トランザクションは symbol-sdk v3 の形式で扱う。symbol-sdk v2 は使用しない。
- 実行時の依存パッケージは、公式の `@kusabist/catapult-client` だけとする。Kusabit Wallet とのやり取りにはこれを使い、`window.catapult` を直接読むのは検出だけとする。symbol-sdk はテストだけで使う。
- アダプタの動作を変えるときは、`docs/adapter-spec.md` とテストも更新する。
- 対応するウォレットは Kusabit Wallet と SSS だけとし、他のウォレットへの拡張を見込んだ抽象化を加えない。
- npm に公開しないため、`package.json` の `private` を外さない。GitHub からのインストール時にビルドするため、`prepare` を残す。

以下は `research/` に適用する。

- ビルドや外部ライブラリを必要としない構成を保つ。例外として、`adapter/lib/catapult-client/` に公式パッケージの写しを置き、import map で読み込む。
- 調査は端末内で完結させ、結果を外部へ送信しない。
- 公開中の URL（`/kusabit-sss-adapter/research/interface/`、`/kusabit-sss-adapter/research/behavior/`、`/kusabit-sss-adapter/research/adapter/`、`/kusabit-sss-adapter/research/deeplink/`）を保つ。
- `interface/`：検出したメソッドや Getter を実行せず、プロパティの値を記録しない。署名・送金・接続承認を行わない。
- `behavior/`、`adapter/`：ユーザーがボタンを押したときだけメソッドを実行する。署名はテストネットの、自分宛てでモザイクなしのトランザクションとデータに限り、アナウンスしない。アカウント名と署名を結果に記録せず、アドレスと公開鍵は一部を伏せる。
- `deeplink/`：リンクはユーザーが押したときだけ開く。送金画面に渡す宛先はテストネットのアドレスに限り、入力値を保存・記録しない。

## Git・公開範囲

- コミットは `git-commit` スキルの手順で作る。メッセージは Conventional Commits 形式の日本語とする。
- `main` へは直接 push できない（GitHub のルールセットで PR を必須にし、削除と force push を禁止している）。作業ブランチを作って push し、PR を通して反映する。承認は必須にしていない。PR はスカッシュでマージする。
- PR のタイトルと本文は、スカッシュコミットの件名と本文の初期値になる。履歴に残る文章として書く。
  - タイトル：コミットメッセージと同じく Conventional Commits 形式の日本語とする。
  - 本文：変更の理由と内容、実施した検証と未確認の事項を簡潔に書く。コミットの `Co-Authored-By:` は、スカッシュ時に GitHub が自動で追加するため、本文には書かない。
- スキル集の更新：`git subtree pull --prefix=.agents https://github.com/ccHarvestasya/.agents.git main --squash`。作業ブランチで実行する。PR の本文とスカッシュコミットのメッセージに `git-subtree-dir:` と `git-subtree-split:` の行を残さない（次回の更新で取り込みの基点を誤認するため）。
