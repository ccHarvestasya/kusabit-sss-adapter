# AGENTS.md

## 対象と責務

- このリポジトリの責務：Kusabit Wallet と SSS を簡単に使えるようにするアダプタを作成する。
- 作業対象：アダプタ（未実装。構成と配置は未定）と `README.md`。
- `research/` はウォレットの調査用ページ。`interface/` は公開される名前と型を調べ、`behavior/` はメソッドを実行して応答を調べる。アダプタ本体には含めない。
- `.agents/` は https://github.com/ccHarvestasya/.agents を Git Subtree で取り込んだもの。スキルの変更は上流で行い、このリポジトリでは直接編集しない。

## 正式資料

| 種別                 | 所在        |
| -------------------- | ----------- |
| 目的・調査ページの使い方 | `README.md` |
| アダプタの外部仕様（草案・未承認） | `docs/adapter-spec.md` |

要件・基本設計の独立した文書はない。

## Change-aware validation

自動テスト、静的解析、ビルド、CI は未導入。コマンドはリポジトリのルートで実行する。

| 変更範囲               | 検証手順・コマンド |
| ---------------------- | ------------------ |
| 文書のみ               | リンク・参照と、対象の実際の動作との一致を確認する |
| `.agents/` の更新      | `node .agents/scripts/validate.mjs` |
| `research/interface/`  | 静的サーバーで配信してブラウザで開き、自動調査、再調査、絞り込み、検索、JSON の表示・コピー・ダウンロードと、コンソールにエラーがないことを確認する |
| `research/behavior/`   | 静的サーバーで配信し、ウォレットを模したオブジェクトで各ボタン、応答なし、テストネット以外の拒否を確認する。`payload.js` を変更したら、生成したペイロードと署名検証を symbol-sdk v3 の出力と照合する |

Kusabit Wallet と SSS での確認は実機が必要。実施していない場合は未確認と報告する。

## プロジェクト固有のルール

- トランザクションは symbol-sdk v3 の形式で扱う。symbol-sdk v2 は使用しない。

以下は `research/` に適用する。アダプタの規則は設計時に定める。

- ビルドや外部ライブラリを必要としない構成を保つ。
- 調査は端末内で完結させ、結果を外部へ送信しない。
- 公開中の URL（`/kusabit/research/interface/`、`/kusabit/research/behavior/`）を保つ。
- `interface/`：検出したメソッドや Getter を実行せず、プロパティの値を記録しない。署名・送金・接続承認を行わない。
- `behavior/`：ユーザーがボタンを押したときだけメソッドを実行する。署名はテストネットの、自分宛てでモザイクなしのトランザクションとデータに限り、アナウンスしない。アカウント名と署名を結果に記録せず、アドレスと公開鍵は一部を伏せる。

## Git・公開範囲

- スキル集の更新：`git subtree pull --prefix=.agents https://github.com/ccHarvestasya/.agents.git main --squash`
