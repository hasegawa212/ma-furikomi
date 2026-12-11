# BC間販売価格＝物件価格の同額化と「不動産取得税」追加（GAS 実装メモ・2026-12-11）

フォーム（`shikin/index.html`）の2点の修正に合わせて、**GAS（`submit` の受け側）でも同じ数字になるようにする**ための手順です。

- 対象スクリプト: 資金計画 GAS（スクリプトID `1Kl3WRMZCvajai3cpwrqsbhiNv2Bkwvfe9xl37p437kppMqOYcHujz5Q`／フォームの `CALC_SCRIPT_ID` と同じもの）
- 追加ファイル: `gas/shikin_bc_tax_patch.gs`（新規関数2つだけ。既存関数の置き換えなし）
- 既存コードの書き換え: 下の **5か所**（`commission` 2行＋`normalize_` 1行＋`internalRows_` 2か所＋`buildComment_` 2か所）

## 0. なぜ GAS も直すのか（調査結果）

フォームは `submitFromForm(payload)` に計算前の入力値を送り、**GAS 側が `CalcCore.commission({sell: p.sellPrice, ..., expense: p.commExpense, ...})` で想定粗利を再計算**しています（`internalRows_`＝社内シート、`buildComment_`＝#17 Slack 文面）。フォームのプレビューに表示される金額をそのまま受け取っているわけではありません。

そのため、フォームだけ直すと:

| 直す前の状態 | 起きること |
| --- | --- |
| 不動産取得税を足しただけ | 社内シート・#17 の「想定粗利」が **取得税の分だけ高く出る**（プレビューと食い違う）。歩合原資も同じ率で高く出る |
| BC間販売価格だけフォームで固定 | 古い下書き・編集URLの `sellPrice`（例 1,949）が payload に残ると、**GAS は今も `p.sellPrice` を優先**するので 1,949 のまま計算される |

→ GAS 側で (1) `sellPrice` を物件価格にそろえる (2) `acquisitionTax` を減算する、の2つが必要です。

**あわせて守ること（想定粗利を出すかの判定）**: フォームはこれまで「BC間販売価格が入っているか」で
#17 に想定粗利・歩合を出すかを決めていました。今回 BC間販売価格が物件価格で**画面では常に自動で入る**
ため、フォームは **04（仕入れ・リフォーム・不動産取得税）を使っていない案件では payload の `sellPrice` を空で送る**
ようにし、GAS の `bcTaxNormalize_` も同じ規則にしています。これで銀行用だけの案件の #17 の文面・社内シートは
今までと変わりません（物件価格が粗利のように見える行は出ません）。`slackCard_` の判定は変える必要ありません。

## 1. `CalcCore.commission(o)`（1関数・2行＋戻り値1項目）

**探す文字列**

```js
    var sell = num(o.sell) || num(o.priceTotal);
    var buy = num(o.buy), exp = num(o.expense);
```

**置き換え**

```js
    /* 販売価格は「01 物件価格（建物＋土地）」を正とする（BC間販売価格は常に同額） */
    var sell = bcSellPrice(o.priceTotal, o.sell);
    var buy = num(o.buy), exp = num(o.expense), tax = num(o.tax);
```

さらに、同じ関数の数行下:

```js
    var gross = round1(sell - buy - exp - cb);
```

**置き換え**

```js
    var gross = round1(sell - buy - exp - tax - cb);
```

戻り値に1項目足す（`expense: exp,` の行）:

```js
      label: LABELS[kind], rate: rate, sell: sell, buy: buy, expense: exp, tax: tax,
```

`bcSellPrice` は CalcCore の中に置く（フォームの `CalcCore.bcSellPrice` と同じ本文）:

```js
  /* BC間 販売価格は 01 物件価格（建物＋土地）と必ず同額（空のときだけ渡された値） */
  function bcSellPrice(priceTotalMan, sellMan) {
    var price = round1(num(priceTotalMan));
    if (price > 0) return price;
    return round1(num(sellMan));
  }
```

`return { … }` に `bcSellPrice: bcSellPrice,` を追加（不要ですが、フォームと同じ書き方にそろえるため）。

## 2. `normalize_(p)`（1行＋既存1行の削除）

**探す文字列**

```js
  out.sellPrice = CalcCore.numOrNull(out.sellPrice);
```

**置き換え**（この1行を消して、`return out;` の直前に1行入れる）

```js
  out = bcTaxNormalize_(out);   /* 01物件価格＝BC間販売価格・不動産取得税を数値に */
```

これで `submitFromForm` → 社内シート・#17・送信履歴（編集で開き直したとき）まで、すべて同じ `sellPrice` / `acquisitionTax` が入ります。`bcTaxNormalize_` は `gas/shikin_bc_tax_patch.gs` にあります。

- 04を使っている案件 … `sellPrice` = 物件価格（01 建物＋土地）。旧データの別値（例 1,949）は物件価格に直る
- 04を使っていない案件（銀行用だけ） … `sellPrice` = 空（今までと同じ。想定粗利の行は出ない）

## 3. `internalRows_(p, est, files, steps, meta)`（社内シート）

`CalcCore.commission({` の引数に1行足す（`expense: p.commExpense,` の行の下）:

```js
    expense: p.commExpense, tax: p.acquisitionTax,
```

シートの行を1行足す（`['リフォーム・諸経費（諸々込み・万円）', c.expense, '', '', ''],` の下）:

```js
    ['不動産取得税（万円）', c.tax, '', '', ''],
```

## 4. `buildComment_(p, est, files, steps, sub)`（#17 Slack 文面）

`CalcCore.commission({` の引数に同じ1行:

```js
    expense: p.commExpense, tax: p.acquisitionTax,
```

「想定粗利」の内訳（3行の連結）を、`grossFormula_(c)` の1行に置き換え:

**探す文字列**

```js
  L.push('売価 ' + fmtMan_(c.sell) + ' − 仕入 ' + fmtMan_(c.buy) + ' − リフォーム・諸経費 ' + fmtMan_(c.expense) +
    (c.cbFixed ? ' − CB ' + fmtMan_(c.cb) : ''));
```

**置き換え**

```js
  L.push(grossFormula_(c));
```

（不動産取得税が0円のときは今までとまったく同じ文面、入っているときだけ `− 不動産取得税 30` が付きます。）

## 5. 新規ファイルの追加

Apps Script エディタ →「＋」→「スクリプト」→ 名前 `ShikinBcTax` → `gas/shikin_bc_tax_patch.gs` の中身を貼り付けて保存。
（`bcTaxNormalize_` / `grossFormula_` の2関数だけ。同名関数が既にある場合は貼らずに報告してください。）

## 6. 本番反映の順番

1. **GAS を先に**反映（フォームだけ先に出すと、#17 の想定粗利が取得税の分だけ高く出る）
   - 保存 →「デプロイ」→「デプロイを管理」→ いまの Web アプリ（`/exec`）の鉛筆 → バージョン「新バージョン」→「デプロイ」
   - **URL は変えない**（変えるとフォームの `GAS_API_URL` と食い違います）
2. **GitHub Pages**（`work/ma-furikomi-shikin` は `hasegawa212/ma-furikomi` の main のクローン）
   ```
   cd work/ma-furikomi-shikin
   git add shikin/index.html test_shikin_bc_sell_tax.py test_shikin_date_line.py gas/
   git commit -m "feat(shikin): BC間販売価格を物件価格と同額に固定・04に不動産取得税を追加（v11.11）"
   git push origin main
   ```
   公開URL: `https://hasegawa212.github.io/ma-furikomi/shikin/?v=20261211a`（`?v=` を上げると端末のキャッシュを避けられます）
3. **確認**（1件、社内用だけでよい）
   - 01 建物 1,599 → 04 BC間販売価格が `1,599` で固定され、手入力できないこと
   - 01 を 1,700 に変える → BC間も `1,700` に変わること
   - 04 不動産取得税 30 → 想定粗利が 30万円下がること
   - 送信後: 社内シートに「不動産取得税（万円） 30」の行、#17 に `想定粗利 … / 売価 1,700 − 仕入 … − リフォーム・諸経費 … − 不動産取得税 30`
   - プレビューの金額と #17 の金額が一致すること（ここが今回の要点）

## 7. 戻し方

- GAS:「デプロイを管理」→ 鉛筆 → バージョンを1つ前に戻して「デプロイ」
- GitHub: `git revert <コミット>` して push

## 8. テスト

```
cd work/ma-furikomi-shikin
python3 -m pytest test_shikin_bc_sell_tax.py -q   # この修正の検証
python3 -m pytest test_shikin_date_line.py -q    # 既存（日付行）が壊れていないこと
```

- `bcTaxNormalize_` は実際に quickjs で動かし、フォームの `CalcCore.bcSellPrice` と同じ結果になることを照合（1,599/1,949 → 1,599、1,200+399 → 1,599、物件価格なし → 入力値のまま）。
- `grossFormula_` は `CalcCore.commission` の戻り値（`tax`）を受けて、取得税があるときだけ1項を足すことを確認。

## 9. 触っていないもの

- 銀行提出用 Excel／PDF（`bankCells_`・テンプレート・数式46本）— 不動産取得税は**社内専用**なので銀行用には出しません
- `slack_date_line.gs`（日付行）・受付ログ照会・承認フロー・送信履歴の構造
