# 滋賀銀 仮審査申込フォーム（社内用）／ Slack連動版

公開URL: `https://hasegawa212.github.io/ma-furikomi/shigagin/`

| ファイル | 役割 |
|---|---|
| `index.html` | フロント（3商品・STEP1〜5・社内管理欄・Slack送信・ダブル組ガイド・見積書／収支表DL・流れページへのボタン） |
| `flow.html` | 初心者向け「審査期間と流れ」（商品別期間の比較・STEP0〜5・NG注意点・資料DL） |
| `config.js` | 送信先GASエンドポイントの設定（**秘密情報は置かない**） |
| `files/滋賀銀行_リフォーム見積書フォーマット.xlsx` | 滋賀銀行 提出用「工事御見積書」フォーマット（宛名は〇〇、見積番号はMA-0001の空雛形） |
| `files/滋賀銀行_リフォーム見積書フォーマット_見本.pdf` | 同フォーマットの記入見本（架空の「山田 太郎 様」1ページ） |
| `files/滋賀銀行_物件収支計算書フォーマット.xlsx` | 不動産担保型・収益物件購入の審査用「物件収支計算書」（本表＋提出前チェックリストの2シート） |
| `files/滋賀銀行_物件収支計算書フォーマット_見本.pdf` | 同フォーマットの記入見本（架空の物件・人物） |
| `files/滋賀銀行_個人返済余力・資金計画表.xlsx` | 無担保リフォーム／フリーローン用「個人返済余力・資金計画表」（本表＋提出前チェックリストの2シート） |
| `files/滋賀銀行_個人返済余力・資金計画表_見本.pdf` | 同フォーマットの記入見本（架空の人物・リフォーム） |
| `gas/Code.gs` | GASバックエンド（doPost でSlack #21 へ投稿、doGet ヘルスチェック、`runAllTests()`） |
| `gas/appsscript.json` | GASマニフェスト（Asia/Tokyo・V8・webapp access ANYONE） |
| `gas/DEPLOY.md` | プロパティ設定〜デプロイ〜テスト送信までの手順・障害時の対処 |
| `test_shigagin.py` | TDD/E2Eテスト（22件・GAS単体28件） |

## 本番環境（2026-12-14 公開）

| 項目 | 値 |
|---|---|
| GASプロジェクト | `shigagin-form-slack`（scriptId `1j5TlN_u_W8LMlK0uXXbpnr5kMhNS4pyaRQe1tmKixVfEsnjxH670ePYN`） |
| デプロイID | `AKfycbx2QSjDAj0K0HUJ9xp6zHaqvTmH5NqKV1hiowcvj2CCosNNYf4mYN7FTNvCswTV3kV_Tw`（バージョン1・実行:自分／アクセス:全員） |
| 送信先 | Slack `#21_住宅ローン審査報告`（`C0AT4FQ4SQP`） |

## 配布場所（2026-12-14 追加分）

### 1. 資料のダウンロード（`index.html` のダブル組ガイド枠内）

- `#estimateFiles` … リフォーム見積書フォーマット（Excel `#dlExcel`／見本PDF `#dlPdf`）＋「見積書作成の注意点」
- `#fundFiles` … **物件収支計算書**（Excel `#dlShushiExcel`／見本PDF `#dlShushiPdf`）と
  **個人返済余力・資金計画表**（Excel `#dlHensaiExcel`／見本PDF `#dlHensaiPdf`）＋2表の使い分け（`#fundNotes`）
- ガイド枠の中に置いているため、**入力欄にもSlack送信payloadにも混ざらない**

### 2. 初心者向け「審査期間と流れ」（`flow.html`）

`index.html` ヘッダー直下の大きなボタン `#flowBtn`「📖 初心者向け：審査期間と流れを見る」から開く。
`flow.html` の上下に「← 申込フォームに戻る」（`#backTop`／`#backBottom`）で戻れる。

- **① 商品別・期間の目安**：PCは4列の比較表、スマホ（〜559px）は商品ごとのカードに自動で切り替わる
  - 不動産担保型（物件購入）＝仮審査2〜3営業日／本審査約10日／実行まで平均1〜1.5か月
  - 無担保リフォーム（目的型）＝仮審査当日〜2営業日／本審査〜実行 約3日〜1週間
  - 無担保フリーローン＝仮審査当日〜2営業日／本審査〜実行 最短数日〜1週間
  - 口座がない場合はWeb口座開設7〜10日を上乗せ
- **② STEP0〜5**：誰が（営業／お客様／当社／銀行）・何をするか・どのくらい・必要書類・ここでのポイント
- **③ NG・注意点**：同時申込（マイページ閉鎖）／借入隠し（CIC・JICC）／ダブル組の順番（①リフォーム20年→②フリー10年）／
  見積書のNGワード／取り下げ132,000円・仮審査3か月有効／事業資金不可
- **④ 関連資料**：見積書・物件収支・返済余力の6ファイルへ再掲リンク

## テスト

```bash
cd work/ma-furikomi/shigagin
python3 test_shigagin.py      # 22/22 PASS を確認（約27秒）
```

Playwright は `work/chromedeps/root` を `LD_LIBRARY_PATH` に指定して `chrome-headless-shell` を使用。
ローカルHTTPサーバー（静的）+ モックGAS（CORS応答・受信JSON記録）で、3商品すべての
同意→入力→確認→Slack送信→完了、必須エラー、二重送信防止、失敗→再送、API未設定案内、
**files/ の全6ファイルのHTTP 200**、**flow.html の内容・戻りリンク・390×844はみ出し0px／PC幅の崩れ**まで検証します。

## 反映手順（コード変更時）

1. `python3 test_shigagin.py` が全件PASS
2. `git add shigagin/` → commit → push（GitHub Pages は数十秒で反映）
3. GAS側も変えた場合は `gas/Code.gs` を貼り替え → `runAllTests` → 「デプロイを管理」から新バージョンに更新
