# 滋賀銀 仮審査申込フォーム（社内用）／ Slack連動版

公開予定: `https://hasegawa212.github.io/ma-furikomi/shigagin/`（**未push・未公開**）

| ファイル | 役割 |
|---|---|
| `index.html` | フロント（3商品・STEP1〜5・社内管理欄・Slack送信・ダブル組ガイド） |
| `config.js` | 送信先GASエンドポイントの設定（**秘密情報は置かない**。現在は空） |
| `gas/Code.gs` | GASバックエンド（doPost でSlack #21 へ投稿、doGet ヘルスチェック、`runAllTests()`） |
| `gas/appsscript.json` | GASマニフェスト（Asia/Tokyo・V8・webapp access ANYONE） |
| `gas/DEPLOY.md` | プロパティ設定〜デプロイ〜テスト送信までの手順・障害時の対処 |
| `test_shigagin.py` | TDD/E2Eテスト（17件・GAS単体28件） |

## テスト

```bash
cd work/ma-furikomi/shigagin
python3 test_shigagin.py      # 17/17 PASS を確認（約25秒）
```

Playwright は `work/chromedeps/root` を `LD_LIBRARY_PATH` に指定して `chrome-headless-shell` を使用。
ローカルHTTPサーバー（静的）+ モックGAS（CORS応答・受信JSON記録）で、3商品すべての
同意→入力→確認→Slack送信→完了、必須エラー、二重送信防止、失敗→再送、API未設定案内、
スマホ幅390×844のはみ出し0px／コンソールエラー0件まで検証します。

## 未実施（承認後）

- `git push`（GitHub Pages 反映）
- GAS の新規デプロイ・スクリプトプロパティ設定
- Slack #21_住宅ローン審査報告 へのテスト送信（実顧客情報は使わない）

手順は `gas/DEPLOY.md` を参照。
