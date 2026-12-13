# 滋賀銀 仮審査申込フォーム（社内用）／ GASバックエンド設置手順

フロント（GitHub Pages）: `https://hasegawa212.github.io/ma-furikomi/shigagin/`
送信先: Slack **#21_住宅ローン審査報告**（チャンネルID `C0AT4FQ4SQP`）

> このフォルダの作業は「コードと手順の準備」までです。**デプロイ・Slack実送信・push は承認後に実行**します。

---

## 1. GASプロジェクトを作る

1. https://script.google.com/home →「新しいプロジェクト」
2. プロジェクト名: `shigagin-form-slack`
3. `Code.gs` の中身を **このフォルダの `gas/Code.gs` で全置換**
4. 左メニュー「プロジェクトの設定」→「`appsscript.json` マニフェスト ファイルをエディタで表示する」をON
5. `appsscript.json` を **このフォルダの `gas/appsscript.json` で全置換**
   （`timeZone: Asia/Tokyo` / `runtimeVersion: V8` / `webapp.access: ANYONE`）

## 2. スクリプトプロパティを設定

「プロジェクトの設定」→「スクリプト プロパティ」に追加します。

| キー | 値 | 必須 | 用途 |
|---|---|---|---|
| `SLACK_BOT_TOKEN` | `xoxb-...`（`chat:write` 権限、#21 へ招待済みのBot） | 推奨 | チャンネルIDを指定して投稿できる |
| `SLACK_WEBHOOK_URL` | `https://hooks.slack.com/services/...`（**#21 用に作成したもの**） | 代替 | Bot Token が無い場合のみ。投稿先はWebhook固定 |
| `LOG_SPREADSHEET_ID` | 受付ログ用スプレッドシートのID | 任意 | 設定時のみ「受付ログ」シートへ1行追記 |
| `FORM_KEY` | 任意の文字列 | 任意 | 設定すると `?key=...` が無い送信を拒否（URL流出時のいたずら防止） |

`SLACK_BOT_TOKEN` と `SLACK_WEBHOOK_URL` は **どちらか一方**で動きます（Token優先）。
※ Token/Webhook URL は **HTML・config.js・リポジトリには絶対に置かない**。

## 3. 単体テスト（GAS単体）

エディタ上部の関数選択で `runAllTests` を選び「実行」→ 表示 → ログ。

- 期待: `--- 26 / 26 passed ---` 前後（全PASS）
- 失敗時は `NG: ...` 行に actual / expected が出ます

## 4. デプロイ

1. 「デプロイ」→「新しいデプロイ」→ 種類「ウェブアプリ」
2. 説明: `shigagin-form v1.0.0`
3. 実行ユーザー: **自分**
4. アクセスできるユーザー: **全員**（フロントは静的HTMLのため）
5. デプロイ → **ウェブアプリのURL（`/exec`）** をコピー

動作確認（読み取りのみ）:
`https://script.google.com/macros/s/…/exec` をブラウザで開き
`{"ok":true,"service":"shigagin-form",...}` が返ればOK。

## 5. フロントに送信先を設定

`shigagin/config.js` の1行を書き換えます（コード修正はここだけ）。

```js
window.SHIGAGIN_API = "https://script.google.com/macros/s/AKfy.../exec";
```

- 一時確認だけなら `…/shigagin/?api=https://script.google.com/macros/s/…/exec` でも可
- 変更後 `git push`（**承認後**）で GitHub Pages に反映（数十秒）

## 6. テスト送信（承認後）

1. 公開URLを開く（スマホ幅でOK）
2. 商品を選び、必ず **社内管理欄の「担当営業」「案件名・顧客メモ」** を入れる
3. STEP4 →「Slack（#21_住宅ローン審査報告）へ送信する」
4. #21 に投稿され、STEP5 に「✓ #21_住宅ローン審査報告 へ送信しました」が出れば完了
5. 投稿内容に個人情報が含まれるため、**テストは実在の顧客情報ではなく「テスト 太郎」等**で行う

## 7. トラブル時

| 症状 | 原因と対処 |
|---|---|
| 「サーバーの応答を読み取れませんでした」 | デプロイURLの `/exec` 違い、アクセス権が「全員」でない、GAS再デプロイ後のURL変更 |
| 「Slackへの送信に失敗しました（Slack API エラー: not_in_channel）」 | Bot を #21 に招待（`/invite @Bot名`） |
| 「…not_authed / invalid_auth」 | Token の貼り間違い、失効。再発行してスクリプトプロパティ更新 |
| 「合言葉（FORM_KEY）が必要です」 | `FORM_KEY` を設定した場合。`…/shigagin/?key=合言葉` で開く |
| 送信ボタンが「Slackへ送信（未設定）」で押せない | `config.js` の `window.SHIGAGIN_API` が空。手順5を実施 |
| 二重に投稿された | 送信ボタンは `isSubmitting` で連打を止めています。通信タイムアウト後の再送時は #21 を確認してから |

## 8. 仕様メモ

- 投稿形式: Block Kit（ヘッダー／商品・担当・案件名・補足・送信日時／セクション別の項目／注記）
- `blocks` は50個・`section` は3,000文字のSlack上限内に自動で分割・省略（省略時は注記を付与）
- 入力値の `& < >` は mrkdwn 用にエスケープ
- 受付ログは `LOG_SPREADSHEET_ID` 設定時のみ。列: 受信日時／商品／担当営業／案件名／補足メモ／項目数／Slack ts／JSON
- 本番フォームへの転記は従来どおり必要（このフォームは社内共有用で、銀行への送信は行いません）
