# 滋賀銀 仮審査申込フォーム（社内用）／ Slack連動版

公開URL: `https://hasegawa212.github.io/ma-furikomi/shigagin/`

| ファイル | 役割 |
|---|---|
| `index.html` | フロント（3商品・STEP1〜5・社内管理欄・Slack送信・ダブル組ガイド・見積書フォーマットDL） |
| `config.js` | 送信先GASエンドポイントの設定（**秘密情報は置かない**） |
| `files/滋賀銀行_リフォーム見積書フォーマット.xlsx` | 滋賀銀行 提出用「工事御見積書」フォーマット（宛名は〇〇、見積番号はMA-0001の空雛形） |
| `files/滋賀銀行_リフォーム見積書フォーマット_見本.pdf` | 同フォーマットの記入見本（架空の「山田 太郎 様」1ページ） |
| `gas/Code.gs` | GASバックエンド（doPost でSlack #21 へ投稿、doGet ヘルスチェック、`runAllTests()`） |
| `gas/appsscript.json` | GASマニフェスト（Asia/Tokyo・V8・webapp access ANYONE） |
| `gas/DEPLOY.md` | プロパティ設定〜デプロイ〜テスト送信までの手順・障害時の対処 |
| `test_shigagin.py` | TDD/E2Eテスト（18件・GAS単体28件） |

## 本番環境（2026-12-14 公開）

| 項目 | 値 |
|---|---|
| GASプロジェクト | `shigagin-form-slack`（scriptId `1j5TlN_u_W8LMlK0uXXbpnr5kMhNS4pyaRQe1tmKixVfEsnjxH670ePYN`） |
| デプロイID | `AKfycbx2QSjDAj0K0HUJ9xp6zHaqvTmH5NqKV1hiowcvj2CCosNNYf4mYN7FTNvCswTV3kV_Tw`（バージョン1・実行:自分／アクセス:全員） |
| 送信先 | Slack `#21_住宅ローン審査報告`（`C0AT4FQ4SQP`） |

## 見積書フォーマットの配布場所

`index.html` のダブル組ガイド枠（`#estimateFiles`）内に、Excel（`#dlExcel`）と見本PDF（`#dlPdf`）の
ダウンロードボタンと「見積書作成の注意点」（宛名一致／金額一致／「一式」禁止／NGワード禁止／物件・口座明記）を掲載。
ガイド内のため**入力欄にもSlack送信payloadにも混ざらない**。

## テスト

```bash
cd work/ma-furikomi/shigagin
python3 test_shigagin.py      # 18/18 PASS を確認（約27秒）
```

Playwright は `work/chromedeps/root` を `LD_LIBRARY_PATH` に指定して `chrome-headless-shell` を使用。
ローカルHTTPサーバー（静的）+ モックGAS（CORS応答・受信JSON記録）で、3商品すべての
同意→入力→確認→Slack送信→完了、必須エラー、二重送信防止、失敗→再送、API未設定案内、
見積書リンク・実ファイルのHTTP 200、スマホ幅390×844のはみ出し0px／コンソールエラー0件まで検証します。

## 反映手順（コード変更時）

1. `python3 test_shigagin.py` が全件PASS
2. `git add shigagin/` → commit → push（GitHub Pages は数十秒で反映）
3. GAS側も変えた場合は `gas/Code.gs` を貼り替え → `runAllTests` → 「デプロイを管理」から新バージョンに更新
