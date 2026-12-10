# #17 資金計画 の投稿に日付を出す（実装メモ・2026-12-10）

投稿の一番上（`👤` より上）に次の1行を出します。

```
📅 案件相談シート 2026/12/04 19:03 提出 → 🕒 資金計画 2026/12/10 11:40 投稿
```

- 編集（`editId` で同じ投稿を更新）したときは `🕒 資金計画 2026/12/10 11:40 更新`
- 案件相談シートが特定できないときは嘘を書かずに、次のように出します。
  - `📅 案件相談シート 未取得（No.未入力）` … 顧客No.が空
  - `📅 案件相談シート 未取得（受付ログに無し）` … No.はあるが受付ログに無い（12/3 以前の旧シート案件・No.397 など）
  - `📅 案件相談シート 未取得（自動取得できず）` … 照会（GAS）に届かない／未デプロイ
  - `📅 案件相談シート 確認中` … 照会中

## 1. どこを直したか（フォーム＝ shikin/index.html）

| 場所 | 内容 |
| --- | --- |
| `dlStamp()` / `dlNow()` / `slackDateLine()` | 日付行の生成（純粋関数。`=== 日付行 … ===` で囲んだ範囲をテストが抜き出して実行） |
| `slackCard(m, postAt)` | `card.dateLine` / `card.postAt` を追加。`_editId` があれば「更新」 |
| `slackCardText(v)` | 先頭に `v.dateLine` を push（`v.header` より前） |
| `renderSlack(m, postAt)` | プレビューの先頭に `.sp-date` の行を追加 |
| `payload(postAt)` | `ankenAt`（受付日時）`slackPostedAt`（今回の投稿日時）を追加 |
| `send()` | 投稿日時を1回だけ決め、プレビュー・payload・投稿で同じ値を使う |
| `requestAnkenInfo()` | 顧客No.の変更時（入力中は700ms待ち）と送信時に GAS の `ankenInfo` で受付日時を照会 |
| `?v=` 用のバージョン表記 | `v11.9.2` → `v11.9.3` |

受付日時は「フォームが照会した値を payload で GAS に渡す」方式にしています。プレビューと実際の投稿が同じ値になり、GAS 側がシートを引き直す必要もありません（渡されなかったときだけ GAS が受付ログを引きます）。

## 2. GAS（Apps Script）に入れるもの

`gas/slack_date_line.gs` を **新規ファイルとして追加**（既存関数の置き換えなし）。そのうえで次の3か所だけ手を入れます。

### 2-1. 新規ファイル
Apps Script エディタ →「＋」→「スクリプト」→ 名前 `SlackDateLine` → `gas/slack_date_line.gs` の中身を貼り付けて保存。

### 2-2. `doPost(e)` に1行（`ankenInfo` の受け口）
`submit` / `get` / `listRecent` / `settleApproval` を分けている所の先頭（`submit` の分岐より前）に追加します。

```js
  if (body.action === 'ankenInfo') return json_(ankenInfoApi_(body.payload || body));
```

（関数名が `json_` でない場合は、その応答用の関数に合わせてください。`ContentService…JSON` を返す既存の関数名です。）

### 2-3. `slackCard_(…)` に1行
`card.meta`（`📄 No.…`）を作っている近くに追加します。「（修正n回目）」を出している条件（`sub && sub.isEdit` 等）をそのまま `revised` として渡してください。

```js
  card.dateLine = dateLineOf_(p, revised);
```

### 2-4. `slackCardText_(v)` の先頭
いま `var L = [v.header];` のようになっている配列の先頭に日付行を入れます。

```js
  var L = [];
  if (v.dateLine) L.push(v.dateLine);
  L.push(v.header);
```

（`👤` 見出しを push している行が見つからない場合は、生成した文字列の先頭に `v.dateLine + '\n'` を付けるだけでも同じ結果になります。）

## 3. 本番反映の順番

1. **GAS を先に**反映（フォームが `ankenInfo` を呼び、無くても「未取得」に落ちるだけで壊れませんが、先に入れると確認が1回で済みます）
   - 保存 →「デプロイ」→「デプロイを管理」→ いまの Web アプリ（`/exec`）の鉛筆 → バージョン「新バージョン」→「デプロイ」
   - **URL は変えない**（変えるとフォームの `GAS_API_URL` と食い違います）
2. **GitHub Pages**（`work/handoff17/repo` が origin/main と同じ履歴のクローン。`shikin/index.html` は変更済み・ステージ済み）
   ```
   cd work/handoff17/repo
   git commit -m "feat(shikin): #17投稿の先頭に案件相談シート提出日時と投稿日時を表示（v11.9.3）"
   git push origin main
   ```
   公開URL: `https://hasegawa212.github.io/ma-furikomi/shikin/?v=20261210a`（`?v=` を上げると端末のキャッシュを避けられます）
3. **確認**
   - No.425（櫻 翔太様）→ `📅 案件相談シート 2026/12/04 19:03 提出 → 🕒 資金計画 … 投稿`
   - No.397（酒井 悠希様）→ `📅 案件相談シート 未取得（受付ログに無し） → …`（12/3 以前のため受付ログに行が無い）
   - 1回投稿したあと同じフォームで直して再送 → `🕒 … 更新` になり、新しい投稿は増えないこと

## 4. 戻し方

- GAS:「デプロイを管理」→ 鉛筆 → バージョンを1つ前に戻して「デプロイ」
- GitHub: `git revert <コミット>` して push（または直前の `shikin/index.html` に戻して push）
- フォームだけ戻しても GAS が `dateLine` を出さなくなるだけで、投稿・PDF・シート記録は止まりません（`dateLine` は独立した1行です）。

## 5. テスト

```
cd work/handoff17/repo
python3 -m pytest test_shikin_date_line.py -q     # 37 passed
```

- 日付行は `shikin/index.html` の `=== 日付行 … ===` の範囲を抜き出し、quickjs で実際に実行して検証（受付日時あり／なし／No.未入力／編集／照会中）。
- GAS 側 `gas/slack_date_line.gs` は上のテストで、偽の受付ログを与えて照会規則（テスト行を除外・0埋め）まで検証。
- `dlStamp` / `slackDateLine` はフォームと GAS で本文が同一かどうかもテストで照合（ズレたら落ちる）。

## 6. 触っていないもの

- 銀行提出用 PDF／Excel の生成、社内シート記録、Slack 投稿の independent try/catch、社内専用項目を銀行用に出さない方針（日付行は Slack 文面のみ・PDF には入れていません）
