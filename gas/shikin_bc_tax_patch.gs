/** BC間 販売価格を物件価格と同額にそろえる・不動産取得税を数値で受ける（2026-12-11 追加分）
 *
 *  このファイルは【追加するだけ】の関数。既存コードの書き換えは gas/README_bc_sell_tax.md の
 *  5か所だけ（commission / normalize_ / internalRows_ / buildComment_ の2か所）。
 *
 *  - bcTaxNormalize_ … normalize_ の最後に1行入れる。01 物件価格（建物＋土地）と
 *    04 BC間販売価格を必ず同額にし、不動産取得税を数値（未入力は null）にする。
 *    これが無いと、古い下書き・編集URLの別値（例：01=1,599 / BC間=1,949）が
 *    そのまま社内シート・#17投稿・歩合計算に入ります。
 *  - grossFormula_ … #17 の「想定粗利」の内訳1行。不動産取得税があるときだけ
 *    「− 不動産取得税 X万円」を足す（0円のときは今までと同じ文面）。
 */

/** 01 物件価格（建物＋土地）を正として BC間販売価格をそろえ、不動産取得税を数値にする。
 *  04（仕入れ・収支）を使っていない案件では sellPrice を空（null）にする
 *  （銀行用だけの案件で #17 の「想定粗利を出すか」の判定が変わらないようにするため）。
 *  フォーム（shikin/index.html）の payload()・CalcCore.bcSellPrice と同じ規則。 */
function bcTaxNormalize_(p) {
  p = p || {};
  var price = CalcCore.round1(CalcCore.num(p.building) + CalcCore.num(p.land));
  var usePnl = CalcCore.num(p.commBuy) > 0 || CalcCore.num(p.commExpense) > 0 || CalcCore.num(p.acquisitionTax) > 0;
  if (!usePnl) p.sellPrice = null;
  else p.sellPrice = price > 0 ? price : CalcCore.numOrNull(p.sellPrice);
  p.acquisitionTax = CalcCore.numOrNull(p.acquisitionTax);
  return p;
}

/** 想定粗利の「計算の内訳」1行（#17 の Slack 文面）。
 *  c は CalcCore.commission の戻り値（tax を持つ）。 */
function grossFormula_(c) {
  return '売価 ' + fmtMan_(c.sell) + ' − 仕入 ' + fmtMan_(c.buy) +
    ' − リフォーム・諸経費 ' + fmtMan_(c.expense) +
    (CalcCore.num(c.tax) ? ' − 不動産取得税 ' + fmtMan_(c.tax) : '') +
    (c.cbFixed ? ' − CB ' + fmtMan_(c.cb) : '');
}
