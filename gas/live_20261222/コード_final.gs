/****************************************************************************************
 * 株式会社Martial Arts ／ 資金計画書 v11.4（1入力 → 2系統）  Code.gs
 * 2026-12-04 本番反映（v10）→ v11.3 2系統一本化・耐障害設計（未デプロイ）
 *                          → v11.4 現金物件（キャッシュ購入）＋650万円利益目標（未デプロイ）
 *   ① 銀行提出用Excel／PDF … 原本フォーム（FMシート）を1回複製し、46本の数式はそのまま
 *                              （お客様への概算提示もこのPDFをそのまま使う。原本が同じため）
 *   ② 社内用            … 社内シート（社内用タブ）記録 ＋ #17_仕入物件-資金計画 への投稿
 *                              （事前資金確認＋歩合。社内専用）
 * ・社内項目（買い付け時期・仕入れ値・お客様CB・手付/決済・歩合・粗利）は ①に一切入れない
 * ・耐障害：①銀行提出用 ②社内シート ③Slack投稿 をそれぞれ独立した try/catch で実行する。
 *   どれか1つが失敗しても他は止めず、返り値の steps に各成否、recovery に手動リカバリ情報
 *   （Slack文面・入力payload・失敗一覧・案内）を返す。画面はそれを使って止まらずに立て直せる。
 * ・出力モード（payload.outputMode）：both／bank／internal。
 *   bank は①だけ（②③は skipped:true, reason:'bank_only'）、internal は②③だけ（①は skipped:true, reason:'internal_only'）。
 *   片方の必須項目でもう片方を止めないように validatePayload_ もモードで範囲を変える。
 * ・Slack は files.getUploadURLExternal → completeUploadExternal（files.upload は 2025年に廃止）
 * ・2026-12-06 追加：社長承認ボタン。#17 の案件投稿のスレッドに社長（U09ESD7T79V）へのメンション付き
 *   承認カードを出し、✅承認／❌却下の押下で chat.update・スレッド記録・「社長承認」シートを更新。
 *   受信は doPost の Slack interactivity（form-urlencoded の payload、署名検証あり）。
 *   ボタンは section+accessory（actions ブロックが自動削除される環境のため）。「銀行用だけ」では出さない。
 * ・数式は消さない。AG1(作成日)・AB5(年齢)・AC7(最長期間) だけは値で上書きする
 *   （Googleスプレッドシート変換で DATEDIF(和暦文字列) が #VALUE! になるため）
 * ・参考表（AQ〜BL列）は作成物では非表示にする（印刷に載せない）
 * ・ボタン投稿は section+accessory 形式（actions ブロックは自動削除されることがある）
 * ・v11.5：送信履歴タブ（editId）で「投稿はそのまま・内容だけ編集」。再送信は chat.update、
 *   社内用タブは同じ行を修正N回目で上書き、完了画面と投稿文に「✏️ この内容を編集する」リンク。
 *   #17 のボタンは送信ごと／10分おきトリガー（ensureButtonAtBottom）で最下部に戻す。
 *   画面（Index.html）は iPhone 幅（375/390/320px）で横はみ出しゼロ（誕生日欄を折り返し）。
 * ・v11.4：購入方法（purchaseMethod）が「現金物件（キャッシュ購入）」のときは、借入0・
 *   自己資金＝総必要資金で①を作り（C42に「現金購入（借入なし）」・R45=AB35）、借入行の必須で止めない。
 *   利益目標650万円（CalcCore.PROFIT_TARGET_MAN）の判定は②（Slack・社内シート）にだけ出す。
 * ・v11.6：PDFの文字重なり・見切れ・右端の黒帯を解消（原本FMの列幅・高さ・印刷範囲A1:AM57、
 *   参考表AQ〜BLと区切り列AO・APを非表示）。編集リンクを社内ドメイン形式（/a/macros/<domain>/s/）に統一、
 *   お客様名の「様」二重を解消、Slack投稿を13行に短縮（PDFリンク付き）、全角＋＝を半角化（[?]化け対策）。
 * ・v11.9：フォームに「投稿者（入力した人）」を追加（payload.poster・送信履歴で復元・過去データは空でOK）。
 *   #17 投稿を Block Kit のカードに変更（お客様名と担当・同行を header で大きく、投稿者を明記、
 *   0円・未入力の行は出さない、長いURLは短いリンク）。カードとテキストは slackCard_ の同じ材料から作る。
 *   Block Kit にはファイルを直接添付できないため、生成物は同じ投稿のスレッドへ添付し、
 *   本文に「📄 銀行用PDFを開く」（rich_text の link）を出す。
 *   v11.9追加（2026-12-09 夜の要望）：金融機関と融資金額を「🏦 融資：水戸信用金庫 2,070万円」の1行に、
 *   リフォームローンの有無・金額・機関・実行工程を「🔧 リフォームローン：あり（アプラス 350万円）」、
 *   自社立替の有無を「🏗️ 自社立替：あり（1,352.4万円）／なし（仲介）」、物件決済を「📅 物件決済：08/28まで（1,852.4万円）」で必ず出す。
 *   v11.9.1追加（2026-12-09）：リフォームローンに「区分（銀行／信販会社）・金融機関名・工事の箇所」を追加。
 *   カードは「🔧 リフォームローン：あり（信販・アプラス 350万円）」＋「　工事：外壁・水回り｜実行：物件決済時」。
 *   区分が空のときは社名（アプラス・オリコ等＝信販、〇〇銀行＝銀行）から推定する（過去データもそのまま出る）。
 *   v11.9.2追加（2026-12-09 夜）：社長承認のボタンを Slack Interactive から URL 方式へ。
 *   ボタンは GitHub Pages の確認画面（?p=approve&edit=…&act=approve|reject）を開き、
 *   画面の「✅ この内容で社長承認する」「❌ 差し戻す」を押したときだけ settleApproval で実行する。
 *   GET（プレビュー展開・自動アクセス）だけでは承認しない。実行時は スレッドの承認カード・スレッド1行・
 *   親カードの「⏳ 社長 事前承認待ち」・社長承認シート を一気通貫で更新する。
 * v11.10追加（2026-12-11 本人指示「めちゃくちゃ見づらい」「決済前と決済後の色変えて」「CBはそのまま」）：
 *   ① カードを決済前（オレンジ #F59E0B）／決済完了（緑 #10B981）で色分け（attachments[].color の縦帯）。
 *     判定＝フォームの「決済状況」→ 調達メモの文言（決済所有権移転完了済み 等）。日付だけでは決済済みにしない。
 *   ② 見やすさ：お客様名 → 担当・同行・投稿者 → 物件 → 要点4つ（決済／総必要資金／融資／想定粗利）
 *      → 詳細（1項目1行）→ リンク → 受付日時・次 の順に整理。案件相談シートの日付行は最下部へ下げた。
 *   ③ 入れ替え：編集時は同じ投稿を chat.update（スレッドのファイル・社長承認カードはそのまま）。
 *      同じ editId の古い投稿が残っていれば、返信の付いていないものだけ消して「1案件＝最新1本」にする。
 *   ④ 歩合計算（粗利からCB先引き×22%・上限110万円）は変えない。
 * v11.11追加（2027年1月決済分からの歩合新ルール・本人選択「🅰️ 1月決済分から新ルール適用」）：
 *   決済日 settleDate が 2027-01-01 以降＝新ルール（上限110万円撤廃・8枠配分・長谷川枠0円・
 *   私募債差引・リフォーム1年ライン22%/18%・ブツ上げ相場基準額×10%）、2026-12-31以前・未入力＝旧ルール。
 *   画面 05 に適用ルール表示と新項目、社内シートと #17 カードに新ルール要旨（上限撤廃・8枠配分・
 *   会社戻し額・長谷川枠参考→支給0・※個別案件の参考試算（月次利益目標・按分判定前））を出力。
 ****************************************************************************************/

var CONFIG = {
  VERSION          : 'v11.11',             // 2027年1月決済分からの歩合新ルール（2026-12-22）
  WEBAPP_DOMAIN    : 'hikaruhasegawa0708.com', // Webアプリを /a/macros/<domain>/s/ 形式で開くための社内ドメイン
  SPREADSHEET_ID   : '1GT-mkUA_18JXIQizS1mLBO1WKqBZI9j-E-nbNvx6vlM',
  INTERNAL_SHEET   : '社内用',                 // 社内ブロックの追記先（無ければ自動作成）
  SUMMARY_SHEET    : '案件一覧',               // 1枚のシートに日付とお客様ごとに1行ずつ自動追加
  HISTORY_SHEET    : '送信履歴',               // 編集用（投稿はそのまま・内容だけ更新）
  BANK_TEMPLATE_ID : '1xJugd0uT2oom5BqBiazmfjujVEPx37ohjbSRrNd4ZXw', // 銀行用_資金計画書_FM
  BANK_SHEET_NAME  : 'FM',
  SLACK_CHANNEL_ID : 'C09K90CGQ65',            // #17_仕入物件-資金計画
  CHANNEL_LABEL    : '#17_仕入物件-資金計画',
  APPROVAL_SHEET   : '社長承認',               // 社長承認ボタンの記録（2026-12-06 追加）
  CHIEF_SLACK_ID   : 'U09ESD7T79V',            // 承認できる人（長谷川光・社長）
  CHIEF_NAME       : '長谷川光',
  DRIVE_FOLDER     : '資金計画書_PDF',
  TZ               : 'Asia/Tokyo'
};

/* 2系統の出力ステップ（すべて独立して実行し、1つ失敗しても他を止めない） */
var STEP_KEYS = ['bankExcel', 'sheet', 'slack'];   // 生成 → 社内記録 → 投稿の順
var STEP_LABELS = {
  bankExcel: '銀行提出用Excel／PDF',
  sheet: '社内シート（社内用タブ）',
  slack: 'Slack #17 投稿'
};

/* 出力モード（1入力のまま、出す系統だけを選ぶ）
 *   both     … ①②③すべて（従来どおり）
 *   bank     … ①だけ。②③は {ok:true, skipped:true, reason:'bank_only'}
 *   internal … ②③だけ。①は {ok:true, skipped:true, reason:'internal_only'}
 */
var OUTPUT_MODES = ['both', 'bank', 'internal'];
var MODE_LABEL = { both: '両方', bank: '銀行用だけ', internal: '社内用だけ' };
function outputModeOf_(p) {
  var m = p && p.outputMode;
  return OUTPUT_MODES.indexOf(m) >= 0 ? m : 'both';
}
function modeLabel_(m) { return MODE_LABEL[m] || MODE_LABEL.both; }

/* 購入方法（お客様）が現金物件（キャッシュ購入）かどうか（判定は CalcCore と同一） */
function isCashPurchase_(p) { return CalcCore.isCashPurchase(p && p.purchaseMethod); }

var CalcCore = (function () {
  'use strict';

  function toHalf(v) {
    var s = String(v === null || v === undefined ? '' : v);
    s = s.replace(/[０-９]/g, function (ch) { return String.fromCharCode(ch.charCodeAt(0) - 65248); })
         .replace(/．/g, '.').replace(/[，、]/g, ',').replace(/[−－ー]/g, '-')
         .replace(/,/g, '');
    var cut = s.length;
    if (s.charAt(cut - 1) === '円') cut--;
    if (s.charAt(cut - 1) === '万') cut--;
    return s.slice(0, cut);
  }
  function num(v) {
    if (v === null || v === undefined) return 0;
    if (typeof v === 'number') return isFinite(v) ? v : 0;
    var s = toHalf(v);
    if (s === '' || s === '未定' || s === '-') return 0;
    var n = Number(s);
    return isFinite(n) ? n : 0;
  }
  function numOrNull(v) {
    if (v === null || v === undefined) return null;
    var s = toHalf(v);
    if (s === '' || s === '未定' || s === '-') return null;
    var n = Number(s);
    return isFinite(n) ? n : null;
  }
  function round6(v) { return Math.round(v * 1e6) / 1e6; }
  function round1(v) { return Math.round(round6(v) * 10) / 10; }
  function ceilMan(v) { return Math.ceil(round6(v) * 10 - 1e-9) / 10; }
  function ceilYen(v) { return Math.ceil(round6(v) / 1000) * 1000; }

  /* 仲介手数料 = (価格×3% + 6万円) × 1.1 → 千円切り上げ */
  function brokerageFee(priceTotalMan) {
    if (!(num(priceTotalMan) > 0)) return 0;   /* 価格0で6.6万円が乗るのを防ぐ */
    return ceilMan((num(priceTotalMan) * 0.03 + 6) * 1.1);
  }

  /* Excel -PMT(rate/100/12, years*12, pv) */
  function pmt(ratePct, years, principalYen) {
    var n = Math.round(num(years) * 12);
    var p = num(principalYen);
    if (n <= 0 || p <= 0) return 0;
    var r = num(ratePct) / 100 / 12;
    if (r === 0) return p / n;
    return p * r / (1 - Math.pow(1 + r, -n));
  }

  /* Excel CUMPRINC（返済元金の累計・Excelと同じマイナス符号） */
  function cumprinc(ratePct, years, principalYen, startPeriod, endPeriod) {
    var n = Math.round(num(years) * 12);
    var p = num(principalYen);
    if (n <= 0 || p <= 0) return 0;
    var r = num(ratePct) / 100 / 12;
    var pay = r === 0 ? p / n : p * r / (1 - Math.pow(1 + r, -n));
    var bal = p, total = 0;
    for (var k = 1; k <= n; k++) {
      var principal = pay - bal * r;
      if (k >= startPeriod && k <= endPeriod) total += principal;
      bal -= principal;
      if (k >= endPeriod) break;
    }
    return -total;
  }

  /* 2年目以降の毎月返済額（金利変更後の残債を残年数で組み直す） */
  function secondYearMonthly(loan, firstYearPeriods) {
    var fp = firstYearPeriods || 12;
    var p = num(loan.amount) * 10000;
    var years = Math.round(num(loan.years));
    if (p <= 0 || years <= 0 || years * 12 <= fp) return 0;
    var paid = -cumprinc(loan.rate1, years, p, 1, fp);
    var remain = p - paid;
    var rate2 = (loan.rate2 === null || loan.rate2 === undefined || loan.rate2 === '') ? loan.rate1 : loan.rate2;
    return pmt(rate2, years - Math.floor(fp / 12), remain);
  }

  /* 諸費用22枠の小計（Excel AD27 と同じ） */
  function costsTotal(lines) {
    var t = 0;
    for (var i = 0; i < lines.length; i++) t += num(lines[i].value);
    return round1(t);
  }

  /* 資金計画1パターン分（借入総額・自己資金・毎月返済額） */
  function patternTotals(loans, grandTotalMan) {
    var rows = [], sumM1 = 0, sumM2 = 0, borrow = 0, any = false;
    for (var i = 0; i < loans.length; i++) {
      var l = loans[i];
      var amt = num(l.amount);
      if (amt <= 0) continue;
      any = true;
      var p = amt * 10000;
      var m1 = pmt(l.rate1, l.years, p);
      var m2 = secondYearMonthly(l, 12);
      sumM1 += m1; sumM2 += m2; borrow += amt;
      rows.push({
        no: rows.length + 1, bank: l.bank || '', amount: amt, rateType: l.rateType,
        years: Math.round(num(l.years)), rate1: num(l.rate1),
        rate2: (l.rate2 === null || l.rate2 === undefined || l.rate2 === '') ? num(l.rate1) : num(l.rate2),
        monthly1: Math.round(m1), monthly2: Math.round(m2)
      });
    }
    borrow = round1(borrow);
    return {
      rows: rows,
      borrowTotal: borrow,
      ownFunds: any ? round1(num(grandTotalMan) - borrow) : null,
      monthly1: sumM1 ? ceilYen(sumM1) : 0,
      monthly2: sumM2 ? ceilYen(sumM2) : 0
    };
  }

  /* 最長ローン期間 = min(35, 79−年齢) */
  function maxLoanYears(age, upper) {
    if (age === null || age === undefined || age === '') return null;
    var u = upper || 35;
    var y = 79 - age;
    if (y < 1) return null;   /* 79歳以上は期間を出さない（負の年数を出さない） */
    return y >= u ? u : y;
  }

  function ageAt(birth, today) {
    if (!birth || !today) return null;
    var b = birth instanceof Date ? birth : new Date(birth);
    var t = today instanceof Date ? today : new Date(today);
    if (isNaN(b.getTime()) || isNaN(t.getTime())) return null;
    var y = t.getFullYear() - b.getFullYear();
    if ((t.getMonth() < b.getMonth()) || (t.getMonth() === b.getMonth() && t.getDate() < b.getDate())) y--;
    return y >= 0 ? y : null;
  }

  function eraOf(date) {
    var d = date instanceof Date ? date : new Date(date);
    if (isNaN(d.getTime())) return null;
    var y = d.getFullYear(), m = d.getMonth() + 1, day = d.getDate();
    if (y > 2019 || (y === 2019 && (m > 5 || (m === 5 && day >= 1)))) return { era: '令和', year: y - 2018, month: m, day: day };
    if (y > 1989 || (y === 1989 && (m > 1 || (m === 1 && day >= 8)))) return { era: '平成', year: y - 1988, month: m, day: day };
    return { era: '昭和', year: y - 1925, month: m, day: day };
  }

  /* ------------------------------------------------------------------
   * 現金物件（お客様キャッシュ購入）と1件あたりの利益目標
   *   購入方法は「ローン併用」（既定）と「現金物件（キャッシュ購入）」の2つ。
   *   現金物件では BC間はお客様のキャッシュ購入（ローンなし）として扱い、
   *   借入0・自己資金＝総必要資金 で出力する（銀行提出用でも止めない）。
   *   利益目標は「リフォーム・諸経費（諸々込み）」を引いた想定粗利で判定する。
   * ------------------------------------------------------------------ */
  var PROFIT_TARGET_MAN = 650;
  var PURCHASE_METHODS = ['ローン併用', '現金物件（キャッシュ購入）', 'パック（他社提携銀行）'];

  function isCashPurchase(method) {
    var s = String(method === null || method === undefined ? '' : method);
    return s.indexOf('現金') >= 0 || /^cash$/i.test(s);
  }
  function isPackPurchase(method) {
    var s = String(method === null || method === undefined ? '' : method);
    return s.indexOf('パック') >= 0 || /^pack$/i.test(s);
  }

  /* 万円の表示（カンマ区切り・小数第1位、.0 は省く） */
  function fmtMan(v) {
    var n = round1(num(v));
    var neg = n < 0;
    var a = Math.abs(n);
    var s = (Math.round(a * 10) % 10 === 0) ? String(Math.round(a)) : a.toFixed(1);
    var parts = s.split('.');
    parts[0] = parts[0].replace(/\B(?=(\d{3})+(?!\d))/g, ',');
    return (neg ? '-' : '') + parts.join('.');
  }

  /* 利益目標の判定（画面・Slack文面で同じ文言を使う）
   *   >= 650万円 … 🎯 利益目標 650万円以上：達成（+XXX万円）
   *   0超〜650未満 … ⚠️ 利益目標 650万円未満（あとXXX万円）
   *   <= 0      … 🔴 赤字（歩合0円）
   */
  function profitTarget(grossMan, targetMan) {
    var target = round1(num(targetMan === null || targetMan === undefined ? PROFIT_TARGET_MAN : targetMan));
    var gross = round1(num(grossMan));
    var diff = round1(gross - target);
    if (gross <= 0) {
      return { target: target, gross: gross, status: 'deficit', diff: diff,
               shortfall: round1(-diff), label: '🔴 赤字（歩合0円）' };
    }
    if (gross >= target) {
      return { target: target, gross: gross, status: 'achieved', diff: diff, shortfall: 0,
               label: '🎯 利益目標 ' + fmtMan(target) + '万円以上：達成（+' + fmtMan(diff) + '万円）' };
    }
    return { target: target, gross: gross, status: 'short', diff: diff,
             shortfall: round1(target - gross),
             label: '⚠️ 利益目標 ' + fmtMan(target) + '万円未満（あと' + fmtMan(target - gross) + '万円）' };
  }

  /* 現金物件の資金計画（借入0・自己資金＝総必要資金・月々0円） */
  function cashPattern(grandTotalMan) {
    return { no: 1, rows: [], borrowTotal: 0, ownFunds: round1(num(grandTotalMan)),
             monthly1: 0, monthly2: 0, cash: true };
  }

  var RATES = { solo: 22, with: 22, split: 22, buy_only: 10, sell_only: 22, reform: 18, shibosai: 5 };
  var LABELS = {
    solo: '単独', with: '担当同行', split: 'ブツ上げ', buy_only: 'ブツ上げのみ',
    sell_only: '販売のみ（不動産）', reform: 'リフォーム', shibosai: '私募債'
  };
  var CAP = 110;
  /* 2027年1月決済分から歩合の新ルール（上限撤廃・8枠配分・長谷川枠0円・私募債差引・リフォーム1年ライン・ブツ上げ相場基準） */
  var NEW_RULE_START = '2027-01-01';
  var ROLE_DEFS_OLD = [['担当', 'owner', 25], ['同行①', 'with1', 18], ['同行②', 'with2', 30], ['業務', 'ops', 21]];
  var ROLE_DEFS_NEW = [['担当', 'owner', 25], ['同行①', 'with1', 18], ['同行②', 'with2', 30], ['業務担当', 'ops', 21],
    ['業務部席', 'opsSeat', 2.5], ['営業部席', 'salesSeat', 1.5], ['営業課席', 'salesSection', 1.5], ['マスター', 'master', 0.5]];
  var RULE_LABELS = {
    old: '旧ルール（〜2026年12月決済分・上限110万円・4枠）',
    new: '新ルール（2027年1月決済分〜・上限撤廃・8枠配分）'
  };
  var COMMISSION_NOTE = '※個別案件の参考試算（月次利益目標・按分判定前）';

  function dateOnly(v) {
    var m = String(v === null || v === undefined ? '' : v).match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
    if (!m) return '';
    var mo = Number(m[2]), da = Number(m[3]);
    if (mo < 1 || mo > 12 || da < 1 || da > 31) return '';
    return m[1] + '-' + ('0' + mo).slice(-2) + '-' + ('0' + da).slice(-2);
  }
  function addOneYear(iso) {
    var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
    if (!m) return '';
    var y = Number(m[1]) + 1, mo = Number(m[2]), da = Number(m[3]);
    var d = new Date(Date.UTC(y, mo - 1, da));
    if (d.getUTCMonth() !== mo - 1) d = new Date(Date.UTC(y, mo, 0));   /* 2/29 → 2/28 */
    return d.getUTCFullYear() + '-' + ('0' + (d.getUTCMonth() + 1)).slice(-2) + '-' + ('0' + d.getUTCDate()).slice(-2);
  }
  function cleanName(v) {
    var s = String(v === null || v === undefined ? '' : v).replace(/\s+/g, ' ').trim();
    if (s === 'ー' || s === '-' || s === '—' || s === '–' || s === 'なし' || s === '未定') return '';
    return s;
  }
  function nameEq(a, b) {
    a = String(a || '').replace(/[\s\u3000]/g, '').replace(/(さん|様)$/, '');
    b = String(b || '').replace(/[\s\u3000]/g, '').replace(/(さん|様)$/, '');
    if (!a || !b) return false;
    return a === b || a.indexOf(b) >= 0 || b.indexOf(a) >= 0;
  }
  function isHasegawa(v) {
    return String(v || '').replace(/[\s\u3000]/g, '').indexOf('長谷川') >= 0;
  }
  function ruleOf(o) {
    if (o && (o.rule === 'new' || o.rule === 'old')) return o.rule;
    var d = dateOnly(o && o.settleDate);
    return (d && d >= NEW_RULE_START) ? 'new' : 'old';
  }
  function reformTermOf(o, rule) {
    var sel = String((o && o.reformWithinYear) || '');
    if (sel === 'within' || sel === '1年以内') return 'within';
    if (sel === 'over' || sel === '1年超') return 'over';
    if (rule !== 'new') return 'over';
    var cd = dateOnly(o.reformContractDate), sd = dateOnly(o.settleDate);
    if (cd && sd) return cd <= addOneYear(sd) ? 'within' : 'over';
    return 'unknown';
  }
  /* ブツ上げ歩合（相場基準額×10%・新ルールのみ）
   *   買取 >= 相場基準額 → 0円 ／ 販売 < 相場基準額 → (販売 − 買取)×10% ／ 通常 → (相場基準額 − 買取)×10% */
  function butsuageOf(o, sell, buy) {
    var raw = o && o.marketBase;
    var s = String(raw === null || raw === undefined ? '' : raw).trim();
    if (s === '' || s === '未定' || s === '—' || s === '-' || s === 'ー') return null;
    var market = num(raw);
    if (!(market > 0)) return null;
    var owner = cleanName(o.buyOwner);
    var base = { base: market, owner: owner, blank: !owner, hasegawa: isHasegawa(owner),
                 deduct: 0, payout: 0, companyReturn: 0 };
    if (buy >= market) {
      base.basis = market; base.amount = 0; base.reason = '相場基準額以上で買ったため0円';
      return base;
    }
    var low = sell > 0 && sell < market;
    base.basis = low ? sell : market;
    base.amount = round1(Math.max(0, base.basis - buy) * 0.10);
    base.reason = low ? '販売額が相場基準額未満のため販売額で計算' : '';
    return base;
  }


  function bcSellPrice(priceTotalMan, sellMan) { var price = round1(num(priceTotalMan)); if (price > 0) return price; return round1(num(sellMan)); }
  /* 歩合・案件収支（旧ルール＝上限110万円・4枠／新ルール＝2027年1月決済分〜・上限なし・8枠） */
  function commission(o) {
    o = o || {};
    var kind = o.kind || 'solo';
    var rule = ruleOf(o);
    var isNew = rule === 'new';
    var rate = RATES[kind] === undefined ? 22 : RATES[kind];
    var reformTerm = '';
    if (kind === 'reform') {
      reformTerm = reformTermOf(o, rule);
      if (isNew) rate = reformTerm === 'within' ? 22 : 18;
    }
    var sell = bcSellPrice(o.priceTotal, o.sell);   /* 01 物件価格（建物＋土地）を正とする（BC間販売価格は常に同額） */
    var buy = num(o.buy), exp = num(o.expense), reg = num(o.regFee), tax = num(o.tax);
    var cbFixed = !(o.cb === null || o.cb === undefined || String(o.cb).trim() === '' || String(o.cb).trim() === '未定');
    var cb = cbFixed ? num(o.cb) : 0;
    var packFee = num(o.packFee);
    var isPack = !!o.isPack;
    var gross = (isPack && buy <= 0 && packFee > 0)
      ? round1(packFee - exp - reg - tax - cb)
      : round1(sell - buy - exp - reg - tax - cb);
    var rawPool = round1(gross * rate / 100);
    var deficit = gross <= 0;
    var excluded = o.target === '対象外';
    var pool = (deficit || excluded) ? 0 : (isNew ? round1(Math.max(0, rawPool)) : round1(Math.min(CAP, Math.max(0, rawPool))));
    var capped = !isNew && !deficit && !excluded && rawPool > CAP;

    var splitBuy = null, splitSell = null;
    if (!isNew && kind === 'split' && pool > 0) {
      splitBuy = round1(pool * 10 / 22);
      splitSell = round1(pool - splitBuy);
    }
    var base = kind === 'split' ? (splitSell || 0) : pool;
    var roles = [];
    var allocations = null;
    var companyReturn = 0, hasegawaRef = 0, hasegawaCount = 0;
    var shibosaiPaid = round1(Math.max(0, num(o.shibosaiPaid)));
    var shibosaiPayee = cleanName(o.shibosaiPayee);
    var shibosaiDeducted = 0, shibosaiUncovered = 0, shibosaiPayeeFound = false;
    var butsuage = null, poolPayout = 0, butsuagePayout = 0, totalPayout = 0;

    if (!isNew) {
      if (pool > 0) {
        if (kind === 'split' && splitBuy && o.buyOwner) roles.push(['ブツ上げ', o.buyOwner, splitBuy]);
        for (var i = 0; i < ROLE_DEFS_OLD.length; i++) {
          var d0 = ROLE_DEFS_OLD[i];
          var nm0 = o[d0[1]];
          if (!nm0) continue;
          if (kind === 'split' && d0[0] === '担当' && nm0 === o.buyOwner) continue;
          roles.push([d0[0], nm0, round1(base * d0[2] / 100)]);
        }
      }
    } else {
      allocations = [];
      for (var j = 0; j < ROLE_DEFS_NEW.length; j++) {
        var dn = ROLE_DEFS_NEW[j];
        var nm = cleanName(o[dn[1]]);
        var share = pool > 0 ? round6(pool * dn[2] / 100) : 0;
        allocations.push({ role: dn[0], key: dn[1], pct: dn[2], name: nm, amount: share,
                           payout: 0, hasegawa: isHasegawa(nm), blank: !nm, deduct: 0, net: share });
      }
      if (pool > 0) butsuage = butsuageOf(o, sell, buy);

      /* 私募債の差引：既払分を「受け取った人」の取り分から先に引く（足りない分は他の人から引かない・マイナスは0円） */
      if (shibosaiPaid > 0) {
        if (shibosaiPayee) {
          var remain = shibosaiPaid;
          for (var k = 0; k < allocations.length && remain > 0; k++) {
            var a = allocations[k];
            if (a.blank || !nameEq(a.name, shibosaiPayee)) continue;
            shibosaiPayeeFound = true;
            var dd = round6(Math.min(a.amount, remain));
            a.deduct = dd; remain = round6(remain - dd);
          }
          if (butsuage && butsuage.amount > 0 && remain > 0 && butsuage.owner && nameEq(butsuage.owner, shibosaiPayee)) {
            shibosaiPayeeFound = true;
            var db = round1(Math.min(butsuage.amount, remain));
            butsuage.deduct = db; remain = round1(remain - db);
          }
          shibosaiDeducted = round1(shibosaiPaid - remain);
          shibosaiUncovered = round1(remain);
        } else {
          shibosaiUncovered = shibosaiPaid;
        }
      }

      /* 支給額の確定（未配置は会社戻し／長谷川枠は参考額のみ・支給0円＝会社戻し・再配分なし） */
      for (var m2 = 0; m2 < allocations.length; m2++) {
        var al = allocations[m2];
        al.net = round6(Math.max(0, al.amount - al.deduct));
        if (al.blank) {
          al.payout = 0; companyReturn = round6(companyReturn + al.amount);
          continue;
        }
        if (al.hasegawa) {
          al.payout = 0; hasegawaRef = round6(hasegawaRef + al.amount); hasegawaCount++;
          companyReturn = round6(companyReturn + al.net);
        } else {
          al.payout = al.net; poolPayout = round6(poolPayout + al.payout);
        }
        roles.push([al.role, al.name, round1(al.payout)]);
      }
      if (butsuage) {
        var bnet = round1(Math.max(0, butsuage.amount - (butsuage.deduct || 0)));
        if (butsuage.amount > 0) {
          if (butsuage.blank) butsuage.companyReturn = butsuage.amount;
          else if (butsuage.hasegawa) butsuage.companyReturn = bnet;
          else { butsuage.payout = bnet; butsuagePayout = bnet; }
        }
      }
      totalPayout = round1(round6(poolPayout + butsuagePayout));
      companyReturn = round6(companyReturn);
      hasegawaRef = round6(hasegawaRef);
    }

    /* 新ルールの表示用要旨（front のプレビューと GAS の投稿文で同じ文字列を使う） */
    var summaryLines = [];
    if (isNew) {
      summaryLines.push('歩合ルール 新ルール（2027年1月決済分〜・上限撤廃）');
      if (kind === 'reform') {
        if (rate === 22) summaryLines.push('リフォーム歩合 22%（物件決済日から1年以内の契約）');
        else summaryLines.push('リフォーム歩合 18%（' + (reformTerm === 'unknown' ? '契約日・物件決済日が未確定のため18%' : '1年超の契約') + '）');
      }
      if (deficit || excluded) {
        summaryLines.push('歩合原資 0円（' + (deficit ? '赤字' : '対象外') + '）');
        summaryLines.push('CB ' + (cbFixed ? fmtMan(cb) + '万円' : '未定'));
      } else {
        summaryLines.push('歩合原資 ' + fmtMan(pool) + '万円（上限なし）｜CB ' + (cbFixed ? fmtMan(cb) + '万円' : '未定'));
        var parts = [];
        for (var x = 0; x < allocations.length; x++) {
          var q = allocations[x];
          if (q.blank) parts.push(q.role + ' 未配置');
          else if (q.hasegawa) parts.push(q.role + ' ' + q.name + ' 参考' + fmtMan(q.amount) + '→支給0');
          else if (q.deduct > 0) parts.push(q.role + ' ' + q.name + ' ' + fmtMan(q.payout) + '（差引' + fmtMan(q.deduct) + '）');
          else parts.push(q.role + ' ' + q.name + ' ' + fmtMan(q.payout));
        }
        summaryLines.push('8枠配分 ' + parts.join('／'));
        summaryLines.push('会社戻し ' + fmtMan(companyReturn) + '万円' + (hasegawaCount ? '（未配置枠・長谷川枠）' : '（未配置枠）'));
        if (hasegawaCount) {
          summaryLines.push('長谷川枠 参考' + fmtMan(hasegawaRef) + '万円→支給0円（会社戻し・再配分なし）');
        }
        if (shibosaiPaid > 0) {
          if (shibosaiDeducted > 0) {
            summaryLines.push('私募債差引 既払' + fmtMan(shibosaiPaid) + '万円を' + shibosaiPayee + 'の取り分から' + fmtMan(shibosaiDeducted) + '万円差引' +
              (shibosaiUncovered > 0 ? '（引けない' + fmtMan(shibosaiUncovered) + '万円は他メンバーから引かない）' : ''));
          } else {
            summaryLines.push('私募債差引 既払' + fmtMan(shibosaiPaid) + '万円（受取者' + (shibosaiPayee || '未入力') + 'が配分にいないため差引0円・他メンバーから引かない）');
          }
        }
        if (butsuage) {
          var bt = 'ブツ上げ 相場基準額' + fmtMan(butsuage.base) + '万円基準＝' + fmtMan(butsuage.amount) + '万円';
          if (butsuage.reason) bt += '（' + butsuage.reason + '）';
          if (butsuage.amount > 0) {
            if (butsuage.blank) bt += '｜ブツ上げ担当未入力→会社戻し';
            else if (butsuage.hasegawa) bt += '｜' + butsuage.owner + ' 参考' + fmtMan(butsuage.amount) + '→支給0';
            else bt += '｜' + butsuage.owner + ' ' + fmtMan(butsuage.payout) + (butsuage.deduct > 0 ? '（差引' + fmtMan(butsuage.deduct) + '）' : '');
          }
          summaryLines.push(bt);
        }
      }
      summaryLines.push(COMMISSION_NOTE);
    }

    return {
      label: LABELS[kind], rate: rate, sell: sell, buy: buy, expense: exp, regFee: reg, tax: tax,
      cb: cb, cbFixed: cbFixed, gross: gross, rawPool: rawPool, pool: pool,
      capped: capped, deficit: deficit, excluded: excluded,
      splitBuy: splitBuy, splitSell: splitSell, roles: roles,
      rule: rule, newRule: isNew, ruleLabel: RULE_LABELS[rule], cap: isNew ? null : CAP,
      allocations: allocations, companyReturn: round1(companyReturn),
      hasegawaRef: round1(hasegawaRef), hasegawaCount: hasegawaCount,
      shibosaiPaid: shibosaiPaid, shibosaiPayee: shibosaiPayee,
      shibosaiDeducted: shibosaiDeducted, shibosaiUncovered: shibosaiUncovered, shibosaiPayeeFound: shibosaiPayeeFound,
      butsuage: butsuage, poolPayout: round1(poolPayout), butsuagePayout: round1(butsuagePayout), totalPayout: totalPayout,
      reformTerm: reformTerm, summaryLines: summaryLines, note: isNew ? COMMISSION_NOTE : '',
      profit: profitTarget(gross),
      payMonth: o.settleDate ? (String(o.settleDate).slice(0, 4) + '年' + Number(String(o.settleDate).slice(5, 7)) + '月末') : ''
    };
  }

  /* 会社の総必要手出し（社内専用）
   * = AB間の仕入れ価格 ＋ お客様エビデンス立替 ＋ お客様手付金立替
   * 銀行提出用には出さない（社内の資金繰り判断用）。調達方法によりピークは変わる。
   */
  function outlay(o) {
    o = o || {};
    var buy = round1(num(o.buy));
    var ev = round1(o.evidence ? num(o.evidenceAmount) : 0);
    var dep = round1(o.deposit ? num(o.depositAmount) : 0);
    return { buy: buy, evidence: ev, deposit: dep, total: round1(buy + ev + dep) };
  }

  /* 総合計までをまとめて計算 */
  function totals(o) {
    var price = round1(num(o.building) + num(o.land));
    var costs = costsTotal(o.costLines || []);
    var pricePlusCosts = round1(price + costs);
    var optionTotal = round1(num(o.optionWork) + num(o.omatome));
    var grand = round1(pricePlusCosts + optionTotal);
    return {
      price: price, costs: costs, pricePlusCosts: pricePlusCosts,
      optionTotal: optionTotal, grand: grand
    };
  }

  return {
    num: num, numOrNull: numOrNull, round1: round1, ceilMan: ceilMan, ceilYen: ceilYen,
    brokerageFee: brokerageFee, pmt: pmt, cumprinc: cumprinc,
    secondYearMonthly: secondYearMonthly, costsTotal: costsTotal,
    patternTotals: patternTotals, maxLoanYears: maxLoanYears, ageAt: ageAt, eraOf: eraOf,
    commission: commission, bcSellPrice: bcSellPrice, totals: totals, outlay: outlay,
    isCashPurchase: isCashPurchase, isPackPurchase: isPackPurchase, cashPattern: cashPattern, profitTarget: profitTarget,
    fmtMan: fmtMan,
    RATES: RATES, LABELS: LABELS, CAP: CAP,
    NEW_RULE_START: NEW_RULE_START, RULE_LABELS: RULE_LABELS, COMMISSION_NOTE: COMMISSION_NOTE, ruleOf: ruleOf,
    PROFIT_TARGET_MAN: PROFIT_TARGET_MAN, PURCHASE_METHODS: PURCHASE_METHODS
  };
})();

var COST_ROWS = [
  { key: 'stamp', label: '契約時印紙代', cell: 'O14' },
  { key: 'hyoji', label: '表示登記料', cell: 'O15' },
  { key: 'touki', label: '登記費用(保存、設定など)+-10万前後', cell: 'O16' },
  { key: 'tax_prorated', label: '固定資産税等日割', cell: 'AF14' },
  { key: 'tax_spare1', label: '', cell: 'AF15' },
  { key: 'tax_spare2', label: '', cell: 'AF16' },
  { key: 'loan_doc', label: 'ローン事務書類作成費用(10万ｻｰﾋﾞｽ)', cell: 'O18' },
  { key: 'loan_stamp', label: 'ローン契約印紙代', cell: 'O19' },
  { key: 'fee1', label: '住宅ローン融資事務手数料①', cell: 'O20' },
  { key: 'fee2', label: '住宅ローン融資事務手数料②', cell: 'O21' },
  { key: 'fee3', label: '住宅ローン融資事務手数料③', cell: 'O22' },
  { key: 'financing_fee', label: '融資手数料', cell: 'O23' },
  { key: 'guarantee1', label: '保証料①', cell: 'AF18' },
  { key: 'guarantee2', label: '保証料②（諸費用分）', cell: 'AF19' },
  { key: 'fire_insurance', label: '火災保険（任意）', cell: 'AF20' },
  { key: 'flat_danshin', label: 'フラット団体信用生命保険料', cell: 'AF21' },
  { key: 'flat_cert', label: 'フラット適合証明書代', cell: 'AF22' },
  { key: 'loan_spare', label: '', cell: 'AF23' },
  { key: 'brokerage', label: '仲介手数料(3%+6万)+税', cell: 'O25' },
  { key: 'mgmt_prorated', label: '管理費・修繕積立金日割', cell: 'O26' },
  { key: 'extra_work', label: '追加工事', cell: 'AF25' },
  { key: 'price_reduction', label: '値引き保証', cell: 'AF26' }
];




/* ============================================================ 画面
 */
function doGet(e) {
  var p = (e && e.parameter) || {};
  var boot = getBootData_();
  var editId = String(p.edit || '').trim();
  if (editId) {
    try {
      var found = historyFind_(editId);
      if (found) {
        boot.payload = found.record.payload || {};
        boot.edit = editInfo_(found.record, true, found.record.revision);
      } else {
        boot.editError = '編集する送信が見つかりませんでした（新規入力で開きます）';
      }
    } catch (errEdit) {
      boot.editError = '編集用の読み込みに失敗しました：' + errMsg_(errEdit);
    }
  }
  if (p.api === 'boot') return json_({ ok: true, boot: boot });
  var t = HtmlService.createTemplateFromFile('Index');
  t.boot = JSON.stringify(boot);
  return t.evaluate()
    .setTitle('資金計画書をつくる｜Martial Arts')
    .addMetaTag('viewport', 'width=device-width, initial-scale=1, viewport-fit=cover')
    .setXFrameOptionsMode(HtmlService.XFrameOptionsMode.ALLOWALL);
}

function include(name) {
  return HtmlService.createHtmlOutputFromFile(name).getContent();
}

function getBootData_() {
  return {
    channel: CONFIG.CHANNEL_LABEL,
    testMode: false,
    form: {},
    lists: {
      kinds: ['中古戸建', '新築戸建', 'マンション', '土地', '投資用不動産'],
      rateTypes: ['変動金利', '全期間固定', '段階金利', '固定期間選択']
    }
  };
}

function doPost(e) {
  var body = {};
  try { body = JSON.parse((e && e.postData && e.postData.contents) || '{}'); } catch (err) { body = {}; }
  if (body.action && body.action !== 'submit') return json_({ ok: false, message: '不明な操作です' });
  var r = submitFromForm(body.payload || body);
  return json_(r);
}

function json_(o) {
  return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON);
}

/* ============================================================ 送信履歴（編集用）
 * 「投稿はされたまま編集できる」ための管理タブ。
 *   送信のたびに 1 行（editId）を残し、フォームは ?p=form&edit=<editId> で全項目を復元して開く。
 *   再送信は #17 の同じ投稿を chat.update で書き換え（新しい投稿は増やさない）、
 *   社内用タブも同じ位置を書き換えて「修正N回目」として残す。
 * A:editId B:送信日時 C:更新日時 D:修正回数 E:案件No F:お客様 G:出力モード
 * H:Slack ts I:Slack channel J:社内シート位置 K:添付ファイル(JSON) L:入力内容(JSON) M:状態
 */
var HISTORY_HEADERS = ['editId', '送信日時', '更新日時', '修正回数', '案件No', 'お客様', '出力モード',
  'Slack ts', 'Slack channel', '社内シート位置', '添付ファイル(JSON)', '入力内容(JSON)', '状態'];

function historySheet_() {
  var ss = ss_();
  var sh = ss.getSheetByName(CONFIG.HISTORY_SHEET);
  if (!sh) sh = ss.insertSheet(CONFIG.HISTORY_SHEET);
  if (sh.getLastRow() === 0) {
    sh.getRange(1, 1, 1, HISTORY_HEADERS.length).setValues([HISTORY_HEADERS]).setFontWeight('bold');
    sh.getRange(1, 1, 1, HISTORY_HEADERS.length).setNumberFormat('@');
    sh.setFrozenRows(1);
  }
  return sh;
}

function newEditId_() {
  return Utilities.getUuid().replace(/-/g, '');
}

function stamp_() {
  return Utilities.formatDate(new Date(), CONFIG.TZ, 'yyyy/MM/dd HH:mm');
}

/* フォームのURL（編集用の editId 付き） */
function formUrl_(editId) {
  var base = webAppUrl_();
  if (!base) return '';
  var u = base + (base.indexOf('?') >= 0 ? '&' : '?') + 'p=form';
  if (editId) u += '&edit=' + encodeURIComponent(editId);
  return u;
}

function historyLabel_(r) {
  if (!r) return '';
  return (r.caseNo ? r.caseNo + ' ' : '') + (personName_(r.customer) || 'お客様') + ' 様';
}

function editInfo_(r, isEdit, revision) {
  var id = (r && r.editId) ? String(r.editId) : '';
  return {
    editId: id, url: id ? formUrl_(id) : '', label: historyLabel_(r),
    revision: revision === undefined ? Number((r && r.revision) || 0) : revision,
    isEdit: !!isEdit,
    updatedAt: r ? (r.updatedAt || r.createdAt || '') : ''
  };
}

function parseInternalAt_(v) {
  var m = String(v || '').match(/^(\d+):(\d+)$/);
  return m ? { start: Number(m[1]), rows: Number(m[2]) } : null;
}

function textOf_(v) {
  if (v === null || v === undefined) return '';
  if (Object.prototype.toString.call(v) === '[object Date]') return Utilities.formatDate(v, CONFIG.TZ, 'yyyy/MM/dd HH:mm');
  return String(v);
}

function historyRecord_(row) {
  var payload = {};
  try { payload = JSON.parse(row[11] || '{}'); } catch (e) { payload = {}; }
  var files = [];
  try { files = JSON.parse(row[10] || '[]'); } catch (e2) { files = []; }
  return {
    editId: String(row[0] || ''),
    createdAt: textOf_(row[1]),
    updatedAt: textOf_(row[2]),
    revision: Number(row[3] || 0),
    caseNo: String(row[4] || ''),
    customer: String(row[5] || ''),
    outputMode: String(row[6] || 'both'),
    ts: String(row[7] || ''),
    channel: String(row[8] || CONFIG.SLACK_CHANNEL_ID),
    internalAt: parseInternalAt_(row[9]),
    files: files,
    payload: payload,
    status: String(row[12] || 'active')
  };
}

function historyFind_(editId) {
  if (!editId) return null;
  var sh = historySheet_();
  var last = sh.getLastRow();
  if (last < 2) return null;
  var vals = sh.getRange(2, 1, last - 1, HISTORY_HEADERS.length).getValues();
  for (var i = 0; i < vals.length; i++) {
    if (String(vals[i][0]) === String(editId)) {
      return { row: i + 2, values: vals[i], record: historyRecord_(vals[i]) };
    }
  }
  return null;
}

/* Slack投稿より前に履歴行を確保する（editId を投稿文面に載せるため） */
function beginSubmission_(payload) {
  var editId = String((payload && payload.editId) || '').trim();
  var found = editId ? historyFind_(editId) : null;
  var isEdit = !!(found && found.record.status !== 'deleted');
  var sh = historySheet_();
  var now = stamp_();
  if (!isEdit) {
    editId = newEditId_();
    var row = [editId, now, now, 0, (payload.caseNo || ''), (payload.customer || ''),
      (payload.outputMode || 'both'), '', CONFIG.SLACK_CHANNEL_ID, '', '[]', '{}', '作成中'];
    sh.appendRow(row);
    var at = sh.getLastRow();
    sh.getRange(at, 2, 1, 2).setNumberFormat('@');
    return { editId: editId, editUrl: formUrl_(editId), isEdit: false, revision: 0, row: at, record: null };
  }
  var revision = Number(found.record.revision || 0) + 1;
  return { editId: found.record.editId, editUrl: formUrl_(found.record.editId), isEdit: true,
           revision: revision, row: found.row, record: found.record };
}

/* 送信結果（Slack ts・社内シート位置・添付・入力内容）を履歴に確定する */
function finishSubmission_(sub, payload, steps, files, internalAt) {
  if (!sub || !sub.editId) return null;
  var sh = historySheet_();
  var row = sub.row;
  if (!row) {
    var f = historyFind_(sub.editId);
    row = f ? f.row : 0;
  }
  if (!row) return null;
  var ts = (steps && steps.slack && steps.slack.ts) || (sub.record && sub.record.ts) || '';
  var at = internalAt || (sub.record && sub.record.internalAt) || null;
  sh.getRange(row, 1, 1, HISTORY_HEADERS.length).setNumberFormat('@');
  sh.getRange(row, 1).setValue(sub.editId);
  sh.getRange(row, 2).setValue((sub.record && sub.record.createdAt) || stamp_());
  sh.getRange(row, 3).setValue(stamp_());
  sh.getRange(row, 4).setValue(sub.revision || 0);
  sh.getRange(row, 5).setValue(payload.caseNo || '');
  sh.getRange(row, 6).setValue(payload.customer || '');
  sh.getRange(row, 7).setValue(payload.outputMode || 'both');
  sh.getRange(row, 8).setValue(ts);
  sh.getRange(row, 9).setValue(CONFIG.SLACK_CHANNEL_ID);
  sh.getRange(row, 10).setValue(at ? (at.start + ':' + at.rows) : '');
  sh.getRange(row, 11).setValue(JSON.stringify(files || []));
  sh.getRange(row, 12).setValue(JSON.stringify(payload || {}));
  sh.getRange(row, 13).setValue('active');
  SpreadsheetApp.flush();
  return { editId: sub.editId, row: row, revision: sub.revision || 0, ts: ts };
}

/* フォームの「過去の送信を読み込んで編集」用（新しい順） */
function listRecentSubmissions(limit) {
  var sh = historySheet_();
  var last = sh.getLastRow();
  if (last < 2) return { ok: true, records: [] };
  var n = Math.max(1, Math.min(Number(limit) || 20, 50));
  var start = Math.max(2, last - n + 1);
  var vals = sh.getRange(start, 1, last - start + 1, HISTORY_HEADERS.length).getValues();
  var out = [];
  for (var i = vals.length - 1; i >= 0; i--) {
    var v = vals[i];
    if (!v[0] || String(v[12]) === 'deleted') continue;
    out.push({
      editId: String(v[0]), createdAt: String(v[1] || ''), updatedAt: String(v[2] || ''),
      revision: Number(v[3] || 0), caseNo: String(v[4] || ''), customer: personName_(String(v[5] || '')),
      outputMode: String(v[6] || 'both')
    });
  }
  return { ok: true, records: out };
}

/* 一覧の氏名マスク（2026-12-06 本人指示により一覧では未使用。互換のため残置）
 *   市川龍之介 → 市＊＊＊介 / 山田 → 山＊ / 佐 → ＊ */
function maskName_(v) {
  var s = personName_(v);
  if (!s) return '';
  var chars = Array.from ? Array.from(s) : s.split('');
  if (chars.length <= 1) return '＊';
  if (chars.length === 2) return chars[0] + '＊';
  return chars[0] + new Array(chars.length - 1).join('＊') + chars[chars.length - 1];
}

/* 1件の送信内容（フォーム復元用） */
function getSubmission(editId) {
  try {
    var f = historyFind_(editId);
    if (!f) return { ok: false, message: 'この送信は見つかりません（削除された可能性があります）' };
    var r = f.record;
    var p = r.payload || {};
    var approval = null;
    try { approval = approvalView_(editId); } catch (eAp) { approval = null; }
    return {
      ok: true,
      record: {
        editId: r.editId, label: historyLabel_(r), createdAt: r.createdAt, updatedAt: r.updatedAt,
        revision: r.revision, outputMode: p.outputMode || r.outputMode,
        payload: p, edit: editInfo_(r, true, r.revision)
      },
      approval: approval
    };
  } catch (e) {
    return { ok: false, message: errMsg_(e) };
  }
}

/* ============================================================ 入口（1入力 → 2系統）
 * 2系統 = ①銀行提出用Excel／PDF（お客様への概算提示も同じPDF）／②社内用（シート＋Slack）
 * どのステップも独立した try/catch。1つが止まっても残りは完遂し、成否を steps で返す。
 */
function submitFromForm(p) {
  var steps = emptySteps_();
  var payload = {};
  var est = null;
  var files = [];
  var comment = '';
  var internalAt = null;   // 社内用タブに書いた位置（Slack の成否確定後に「処理結果」を書き換える）
  var sub = null;          // 送信履歴（編集用）の現在の送信
  var mode = outputModeOf_(p);

  /* --- 入力の正規化・検証・計算（ここだけは前提。失敗したら何も作らずに返す） --- */
  try {
    payload = normalize_(p || {});
    mode = payload.outputMode;
    var errors = validatePayload_(payload, mode);
    if (errors.length) {
      return {
        ok: false, partial: true, message: errors.join(' / '), files: [], steps: steps, outputMode: mode,
        recovery: { slackText: '', payload: (p || {}), failed: [], guidance: ['入力の不足を直してから、もう一度作成してください。'] }
      };
    }
    est = buildEstimate_(payload);
  } catch (errCalc) {
    return failure_('入力の読み取り／計算で止まりました', errCalc, payload || (p || {}), steps);
  }

  /* --- 送信履歴（編集用）の確保：新しい送信なら editId を発行、編集なら元の記録を読む --- */
  try {
    sub = beginSubmission_(payload);
    payload.editId = sub.editId;
  } catch (errHist) {
    Logger.log('history failed: ' + errMsg_(errHist));
    sub = { editId: String(payload.editId || ''), editUrl: formUrl_(payload.editId || ''),
            isEdit: false, revision: 0, row: 0, record: null, historyError: errMsg_(errHist) };
    steps.history = { key: 'history', label: '送信履歴', ok: false, message: errMsg_(errHist), files: [], ts: '', skipped: false, reason: '' };
  }

  /* --- すでに社長承認／却下されている提出か（次回編集送信時の文言切替用） --- */
  var approvalText = '';
  try { approvalText = approvalText_(sub && sub.editId); } catch (errApprovalText) { approvalText = ''; }
  if (sub) sub.approvalText = approvalText;

  /* --- ① 銀行提出用Excel／PDF（独立・「社内用だけ」では作らない） ---------- */
  if (mode === 'internal') {
    steps.bankExcel.ok = true;
    steps.bankExcel.skipped = true;
    steps.bankExcel.reason = 'internal_only';
    steps.bankExcel.message = '社内用だけのため作成していません（必要ならモードを「両方」か「銀行用だけ」に）';
  } else {
    try {
      var bank = createBankFiles_(payload, est) || {};
      if (bank.xlsx) files.push(bank.xlsx);
      if (bank.pdf) files.push(bank.pdf);
      steps.bankExcel.files = files.slice();
      steps.bankExcel.ok = !!(bank.xlsx || bank.pdf);
      if (!steps.bankExcel.ok) throw new Error('ファイルが作成されませんでした');
      steps.bankExcel.message = '作成: ' + files.map(function (f) { return f.name; }).join(' ／ ');
    } catch (errBank) {
      steps.bankExcel.ok = false;
      steps.bankExcel.message = errMsg_(errBank);
      Logger.log('bankExcel failed: ' + steps.bankExcel.message);
    }
  }

  /* --- ② 社内シート（社内用タブ）記録（独立・「銀行用だけ」では記録しない） --- */
  if (mode === 'bank') {
    steps.sheet.ok = true;
    steps.sheet.skipped = true;
    steps.sheet.reason = 'bank_only';
    steps.sheet.message = '銀行用だけのため記録していません';
  } else {
    try {
      var rowsInternal = internalRows_(payload, est, files, steps, { revision: sub && sub.isEdit ? sub.revision : 0, approvalText: approvalText });
      if (sub && sub.isEdit && sub.record && sub.record.internalAt) {
        internalAt = updateInternalBlock_(sub.record.internalAt, rowsInternal);
        steps.sheet.message = '社内用タブの前回の行を修正' + sub.revision + '回目として更新しました';
      } else {
        internalAt = writeInternalBlock_(payload, est, files, steps, { revision: sub && sub.isEdit ? sub.revision : 0, approvalText: approvalText });
        steps.sheet.message = '社内用タブに記録しました';
      }
      try {
        upsertSummaryRow_(payload, est, files, sub);
      } catch (errSum) {
        Logger.log('upsertSummaryRow_ error: ' + errSum);
      }
      steps.sheet.ok = true;
    } catch (errSheet) {
      steps.sheet.ok = false;
      steps.sheet.message = errMsg_(errSheet);
      Logger.log('sheet failed: ' + steps.sheet.message);
    }
  }

  /* --- ③ #17 投稿（独立・最後。「銀行用だけ」では投稿しない） ---------------- */
  if (mode === 'bank') {
    steps.slack.ok = true;
    steps.slack.skipped = true;
    steps.slack.reason = 'bank_only';
    steps.slack.message = '銀行用だけのため投稿していません';
  } else {
    var msg = { text: '', blocks: [], attachments: [], fallback: '' };
    try {
      msg = buildMessage_(payload, est, files, steps, sub);
      comment = msg.fallback || msg.text;
    } catch (errText) {
      msg = { text: '', blocks: [], attachments: [], fallback: '' };
      try { comment = fallbackComment_(payload, est, files, steps, errText); } catch (e2) { comment = ''; }
    }
    try {
      if (sub && sub.isEdit && sub.record && sub.record.ts) {
        /* 編集：元の投稿（スレッドのファイル・社長承認カード）はそのままで、本文を chat.update で最新へ */
        var updatedOk = false;
        try {
          updateChannelMessage_(sub.record.channel, sub.record.ts, msg.text, msg.blocks, msg.attachments);
          updatedOk = true;
        } catch (errUpdate) {
          Logger.log('chat.update failed: ' + errMsg_(errUpdate));
        }
        if (updatedOk) {
          steps.slack.ok = true;
          steps.slack.ts = sub.record.ts;
          steps.slack.updated = true;
          steps.slack.message = '元の#17投稿を更新しました（ts: ' + sub.record.ts + '・新しい投稿はしていません）';
          if (files.length) {
            try {
              postFilesToThread_(files, sub.record.channel, sub.record.ts, '更新版のファイル（修正' + sub.revision + '回目）');
              steps.slack.message += '／更新版のファイルをスレッドに添付しました';
            } catch (errThread) {
              steps.slack.message += '／スレッド添付に失敗（' + errMsg_(errThread) + '）';
            }
          }
        } else {
          /* 元の投稿が削除されていた等で更新できないときは、黙って失敗させず新規投稿に切り替える */
          var posted2 = postToChannel_((msg.text || '') + '\n（元の投稿を更新できなかったため、新しく投稿しました）',
            files, msg.blocks, msg.attachments);
          steps.slack.ok = true;
          steps.slack.ts = posted2.ts || '';
          steps.slack.message = '元の投稿を更新できなかったため、新しく投稿しました' +
            (posted2.ts ? '（ts: ' + posted2.ts + '）' : '');
        }
      } else {
        var posted = postToChannel_(msg.text, files, msg.blocks, msg.attachments);
        steps.slack.ok = true;
        steps.slack.ts = posted.ts || '';
        steps.slack.message = posted.ts ? ('#17 に投稿しました（ts: ' + posted.ts + '）') : '#17 に投稿しました';
        if (posted.fileNote) steps.slack.message += '／' + posted.fileNote;
      }
      /* v11.10 入れ替え：同じ案件（editId）の古い投稿が残っていたら片付ける */
      if (steps.slack.ok && steps.slack.ts && sub && sub.editId) {
        try {
          var dC = cleanupDuplicatePosts_(sub.editId, steps.slack.ts, CONFIG.SLACK_CHANNEL_ID);
          if (dC && dC.deleted && dC.deleted.length) {
            steps.slack.message += '／古い同じ案件の投稿を削除しました（' + dC.deleted.length + '件：' + dC.deleted.join(', ') + '）';
          }
          if (dC && dC.kept && dC.kept.length) {
            steps.slack.message += '／返信（社長承認・コメント）が付いている古い投稿は残しました（' + dC.kept.join(', ') + '）';
          }
        } catch (errDup) {
          Logger.log('duplicate cleanup failed: ' + errMsg_(errDup));
        }
      }
    } catch (errSlack) {
      steps.slack.ok = false;
      steps.slack.message = errMsg_(errSlack);
      Logger.log('slack failed: ' + steps.slack.message);
    }
    /* 投稿（または更新）のあと、社長への承認カードをそのスレッドに出す（失敗しても送信は止めない） */
    if (steps.slack.ok && !steps.slack.skipped && steps.slack.ts) {
      try {
        steps.approval = postApprovalCard_(CONFIG.SLACK_CHANNEL_ID, steps.slack.ts, payload, est, sub);
      } catch (errApproval) {
        steps.approval = { key: 'approval', label: '社長承認カード', ok: false, ts: '', message: errMsg_(errApproval) };
        Logger.log('approval failed: ' + errMsg_(errApproval));
      }
      /* 画面の「Slack投稿」行に、承認カードの結果も添える（失敗を黙殺しない） */
      if (steps.approval.ok) steps.slack.message += '／社長承認カードもスレッドに投稿しました';
      else steps.slack.message += '／社長承認カードは送信できませんでした（' + (steps.approval.message || '不明') + '）';
    } else if (steps.slack.ok && !steps.slack.skipped) {
      steps.slack.message += '／投稿の ts が取れなかったため社長承認カードは出していません（#17 を開いて確認してください）';
    }
    /* 投稿（または更新）のあと、ボタン投稿を一番下に戻す（失敗しても送信は止めない） */
    if (steps.slack.ok && !steps.slack.skipped) {
      try {
        steps.slack.button = repostButtonAtBottom_();
      } catch (errButton) {
        Logger.log('button reposition failed: ' + errMsg_(errButton));
      }
    }
  }

  /* --- ④ 「処理結果」の確定（③の成否が決まってから、社内用タブの行を書き換える） ----
   * 社内シートは②で先に書くため、その時点では Slack はまだ未実行。
   * ここで一度だけ最終結果（完了／失敗／スキップ）に更新する。失敗しても他の処理は止めない。 */
  if (internalAt) {
    try {
      updateInternalResult_(internalAt, steps);
    } catch (errResult) {
      Logger.log('result update failed: ' + errMsg_(errResult));
    }
  }

  /* --- ⑤ 送信履歴を確定（編集リンク・Slack ts・添付・入力内容） ------------------ */
  try {
    finishSubmission_(sub, payload, steps, files, internalAt);
  } catch (errHist2) {
    Logger.log('history finish failed: ' + errMsg_(errHist2));
  }

  var failed = failedSteps_(steps);
  var partial = failed.length > 0;
  return {
    ok: true,
    partial: partial,
    outputMode: mode,
    message: summaryMessage_(steps, failed, mode),
    files: files,
    steps: steps,
    edit: sub && sub.editId ? editInfo_({ editId: sub.editId, revision: sub.revision,
      caseNo: payload.caseNo, customer: payload.customer, createdAt: stamp_() }, sub.isEdit, sub.revision) : null,
    recovery: {
      slackText: comment,
      payload: payload,
      failed: failed,
      guidance: guidance_(failed)
    }
  };
}

/* 成否の入れ物（毎回同じ形で返す） */
function emptySteps_() {
  var steps = {};
  STEP_KEYS.forEach(function (k) {
    steps[k] = { key: k, label: STEP_LABELS[k], ok: false, message: '', files: [], ts: '', skipped: false, reason: '' };
  });
  return steps;
}

function failedSteps_(steps) {
  var out = [];
  STEP_KEYS.forEach(function (k) {
    if (!steps[k].ok) out.push({ key: k, label: steps[k].label, message: steps[k].message });
  });
  return out;
}

function summaryMessage_(steps, failed, mode) {
  if (!failed.length) {
    if (mode === 'bank') return '銀行提出用（Excel／PDF）を作成しました（「銀行用だけ」のため、社内記録・#17投稿は行っていません）';
    if (mode === 'internal') return '社内シートに記録し、#17 への投稿まで完了しました（「社内用だけ」のため、銀行提出用は作成していません）';
    return '銀行提出用（Excel／PDF）を作成し、社内記録・#17投稿まで完了しました';
  }
  var names = failed.map(function (f) { return f.label; }).join('／');
  if (steps.slack.ok && !steps.slack.skipped) return '一部の処理に失敗しましたが、#17 への投稿は完了しました（未完了: ' + names + '）';
  if (steps.bankExcel.ok || steps.sheet.ok) return '一部の処理に失敗しました。作成物・社内記録は残っています（未完了: ' + names + '）';
  return '作成・記録・投稿のすべてに失敗しました。入力はこの画面に残っています（' + names + '）';
}

/* 失敗したステップごとの、人が読んで次に動ける案内 */
function guidance_(failed) {
  var map = {
    bankExcel: '銀行提出用：Googleドライブ／銀行テンプレート（BANK_TEMPLATE_ID）の権限と容量を確認し、同じ内容でもう一度作成してください。',
    sheet: '社内シート：スプレッドシートの編集権限を確認してください。記録できなかった分は、下のSlack文面の社内セクションを「社内用」タブへ貼ってください。',
    slack: 'Slack投稿：下の「Slack文面をコピー」で #17 に手動投稿し、ファイルはDriveの「資金計画書_PDF」から添付してください。'
  };
  var out = [];
  failed.forEach(function (f) { if (map[f.key]) out.push(map[f.key]); });
  if (failed.length) out.push('入力は自動保存されています。二重登録を避けるため、社内用タブと #17 を確認してから再送してください。');
  return out;
}

function errMsg_(e) {
  return String((e && e.message) || e || '不明なエラー');
}

/* 計算段階で止まったときの返り値（画面は入力JSONを保存して立て直せる） */
function failure_(title, err, payload, steps) {
  var msg = title + '：' + errMsg_(err);
  Logger.log(msg + (err && err.stack ? ('\n' + err.stack) : ''));
  return {
    ok: false, partial: true, message: msg, files: [], steps: steps || emptySteps_(),
    recovery: {
      slackText: '', payload: payload || {},
      failed: [{ key: 'all', label: '全体', message: errMsg_(err) }],
      guidance: [msg, '入力は自動保存されています。通信が戻ったら、もう一度作成してください。']
    }
  };
}

/* buildComment_ が万一こわれても、Slack投稿とリカバリを止めないための最小文面 */
function fallbackComment_(p, est, files, steps, err) {
  var L = [];
  L.push('👤 ' + (personName_(p.customer) || 'お客様名 未入力') + ' 様' + (p.caseNo ? '｜' + p.caseNo : ''));
  if (p.staff) L.push('担当：' + p.staff);
  L.push('✍️ 投稿者：' + (String(p.poster || '').trim() || '—'));
  L.push('・総必要資金：' + (est && est.totals ? fmtMan_(est.totals.grand) + '万円' : '—'));
  L.push('⚠️ 文面の自動組み立てに失敗したため、簡易文面で投稿しています（' + errMsg_(err) + '）。');
  L.push('📎 ' + (files.length ? files.map(function (f) { return f.name; }).join(' ／ ')
    : (outputModeOf_(p) === 'internal' ? '社内用のみ（銀行提出用は作成なし）' : '銀行提出用ファイルは未作成（再実行してください）')));
  return L.join('\n');
}

/* ============================================================ 正規化・検証
 */
function normalize_(p) {
  var out = {};
  Object.keys(p).forEach(function (k) { out[k] = p[k]; });
  out.company = out.company || '株式会社Martial Arts';
  out.income = CalcCore.numOrNull(out.income);
  out.commBuy = CalcCore.numOrNull(out.commBuy);
  out.commCustomerCb = CalcCore.numOrNull(out.commCustomerCb);
  out.commExpense = CalcCore.numOrNull(out.commExpense);
  out.sellPrice = CalcCore.numOrNull(out.sellPrice);
  out.depositAmount = CalcCore.numOrNull(out.depositAmount);
  out.settleAmount = CalcCore.numOrNull(out.settleAmount);
  out.shibosaiPaid = CalcCore.numOrNull(out.shibosaiPaid);   /* v11.11：既払私募債歩合（万円） */
  out.marketBase = CalcCore.numOrNull(out.marketBase);       /* v11.11：ブツ上げ相場基準額（万円） */
  out.patterns = (out.patterns || [1, 2, 3].map(function (n) { return { no: n, loans: [] }; }));
  out.purchaseMethod = out.purchaseMethod || 'ローン併用';
  out.customer = personName_(out.customer);   // 「様」の二重付けを防ぐ
  /* 投稿者（入力した人）。v11.9 より前の送信履歴には無いので、無ければ空文字（後方互換） */
  out.poster = String(out.poster === null || out.poster === undefined ? '' : out.poster).trim();
  /* 決済状況（v11.10）。「決済完了」／「未決済」／空（メモから自動判定）。過去データは空でOK */
  out.settleStatus = String(out.settleStatus === null || out.settleStatus === undefined ? '' : out.settleStatus).trim();
  out.outputMode = outputModeOf_(out); /* v11.11 01物件価格＝BC間販売価格・不動産取得税を数値に */ var _price = CalcCore.round1(CalcCore.num(out.building) + CalcCore.num(out.land)); var _pnl = CalcCore.num(out.commBuy) > 0 || CalcCore.num(out.commExpense) > 0 || CalcCore.num(out.acquisitionTax) > 0; out.sellPrice = _pnl ? (_price > 0 ? _price : CalcCore.numOrNull(out.sellPrice)) : null; out.acquisitionTax = CalcCore.numOrNull(out.acquisitionTax);
  return out;
}

/* お客様名の末尾の「様」を落とす（原本シートのJ5に「様」があるため、二重にしない） */
function personName_(v) {
  var s = String(v || '');
  while (s.length) {
    var ch = s.charAt(s.length - 1);
    if (ch === '様' || ch === ' ' || ch === '\u3000' || ch === '\t') { s = s.slice(0, -1); continue; }
    break;
  }
  return s;
}

/* 出力モードで検証範囲を変える：片方の必須項目でもう片方を止めない
 *   bank     … 購入価格・借入行（金融機関名・期間・金利）は必須。社内必須は見ない
 *   internal … お客様名だけ必須。購入価格・借入行は不要。社内必須（仕入れ・立替）は見る
 *   both     … 両方
 */
function validatePayload_(p, mode) {
  mode = OUTPUT_MODES.indexOf(mode) >= 0 ? mode : outputModeOf_(p);
  var e = [];
  if (!p.customer) e.push('お客様名が未入力です');
  if (mode !== 'internal') {
    if (CalcCore.num(p.building) + CalcCore.num(p.land) <= 0) e.push('購入価格（建物＋土地）が未入力です');
    var pats = p.patterns || [];
    /* 現金物件（キャッシュ購入）は借入がないので、金融機関名・期間・金利で止めない */
    if (!isCashPurchase_(p)) pats.forEach(function (pt) {
      (pt.loans || []).forEach(function (l) {
        if (CalcCore.num(l.amount) <= 0) e.push('パターン' + pt.no + '：借入額が未入力です');
        if (!l.bank) e.push('パターン' + pt.no + '：金融機関名が未入力です');
        if (!(CalcCore.num(l.years) > 0)) e.push('パターン' + pt.no + '：期間が未入力です');
        if (!(CalcCore.num(l.rate1) > 0)) e.push('パターン' + pt.no + '：金利が未入力です');
      });
      if (pt.no === 1 && (pt.loans || []).length > 3) e.push('パターン1は3本までです');
      if (pt.no !== 1 && (pt.loans || []).length > 1) e.push('パターン' + pt.no + 'は1本までです');
    });
  }
  if (mode !== 'bank') {
    if (p.dealType === '自社買取（仕入れ）') {
      if (!p.buyDate) e.push('仕入れ：買い付け時期が未入力です');
      if (!CalcCore.num(p.commBuy)) e.push('仕入れ：仕入れ値が未入力です');
      if (!p.depositDate) e.push('仕入れ：手付金の予定日が未入力です');
      if (!p.settleDate) e.push('仕入れ：残代金・決済の予定日が未入力です');
      if (!p.fundDeadline) e.push('仕入れ：資金確認の期限が未入力です');
      if (!p.fundMethod) e.push('仕入れ：資金調達方法が未入力です');
      if (p.depositDate && p.settleDate && p.depositDate > p.settleDate) e.push('手付金の予定日が決済日より後です');
    }
    /* 社内専用：会社立替（金額必須） */
    if (p.evidenceAdvance === 'あり') {
      if (!CalcCore.num(p.evidenceAdvanceAmount)) e.push('エビデンス立替：立替金額が未入力です');
      if (p.evidenceAdvanceFrom && p.evidenceAdvanceTo && p.evidenceAdvanceFrom > p.evidenceAdvanceTo) {
        e.push('エビデンス立替：開始日が終了日より後です');
      }
    }
    if (p.depositAdvance === 'あり' && !CalcCore.num(p.depositAdvanceAmount)) {
      e.push('手付金立替：立替金額が未入力です');
    }
  }
  return e;
}

/* ============================================================ 計算（共通コア）
 */
function buildEstimate_(p) {
  var lines = costLinesOf_(p);
  var t = CalcCore.totals({
    building: p.building, land: p.land, costLines: lines,
    optionWork: p.optionWork, omatome: p.omatome
  });
  var patterns = isCashPurchase_(p)
    ? [CalcCore.cashPattern(t.grand)]
    : (p.patterns || []).map(function (pt) {
        var r = CalcCore.patternTotals(pt.loans || [], t.grand);
        r.no = pt.no;
        return r;
      });
  var _birth = eraToDate_(p);
  var _today = p.createdDate ? new Date(String(p.createdDate) + 'T00:00:00') : new Date();
  if (isNaN(_today.getTime())) _today = new Date();
  var age = _birth ? CalcCore.ageAt(_birth, _today) : null;
  return { totals: t, patterns: patterns, costLines: lines, age: age,
           maxYears: CalcCore.maxLoanYears(age), cash: isCashPurchase_(p) };
}

function costLinesOf_(p) {
  return COST_ROWS.map(function (row) {
    var v;
    if (row.key === 'brokerage' && (p.brokerage === '' || p.brokerage === null || p.brokerage === undefined)) {
      v = CalcCore.brokerageFee(CalcCore.num(p.building) + CalcCore.num(p.land));
    } else {
      v = CalcCore.num(p[row.key]);
    }
    return { key: row.key, label: row.label, value: v, cell: row.cell };
  });
}

function eraToDate_(p) {
  var base = { '昭和': 1925, '平成': 1988, '令和': 2018 }[p.birthEra];
  if (!base) return null;
  var y = CalcCore.num(p.birthYear), m = CalcCore.num(p.birthMonth), d = CalcCore.num(p.birthDay);
  if (!y || !m || !d || m < 1 || m > 12 || d < 1 || d > 31) return null;
  var year = y >= 1000 ? y : base + y;
  var date = new Date(year, m - 1, d);
  if (isNaN(date.getTime()) || date.getFullYear() !== year || date.getMonth() !== m - 1) return null;
  return date;
}

/* ============================================================ ① 銀行提出用Excel／PDF
 * 原本フォーム（FM）を1回複製し、入力セルだけを書く。数式46本には触らない。
 * 同じPDFをお客様への概算提示にも使う（別系統は作らない）。
 */
function createBankFiles_(p, est) {
  var r = buildSheetFiles_(p, est, '銀行用_資金計画書', true);
  var out = {};
  if (r.pdf) out.pdf = r.pdf;
  if (r.xlsx) out.xlsx = r.xlsx;
  return out;
}

/* 値で上書きしてよい数式セル（Google変換で壊れるものだけ） */
var FORCE_VALUE_CELLS = { 'AG1': 1, 'AB5': 1, 'AC7': 1 };

function buildSheetFiles_(p, est, kind, withXlsx) {
  if (!CONFIG.BANK_TEMPLATE_ID) throw new Error('BANK_TEMPLATE_ID が未設定では ①②を作成できません');
  var name = fileName_(p, kind);
  var copy = DriveApp.getFileById(CONFIG.BANK_TEMPLATE_ID).makeCopy(name, folder_());
  var id = copy.getId();
  try {
    var ss = SpreadsheetApp.openById(id);
    try { if (ss.getSpreadsheetTimeZone() !== CONFIG.TZ) ss.setSpreadsheetTimeZone(CONFIG.TZ); } catch (eTz) { Logger.log('TZ: ' + eTz); }
    var ws = ss.getSheetByName(CONFIG.BANK_SHEET_NAME) || ss.getSheets()[0];
    var formulas = ws.getRange('A1:AM57').getFormulas();
    var cells = bankCells_(p, est);
    Object.keys(cells).forEach(function (ref) {
      var a = refToRowCol_(ref);
      var f = formulas[a.row - 1][a.col - 1];
      if (f && String(f).charAt(0) === '=' && !FORCE_VALUE_CELLS[ref]) return; // 数式は壊さない
      ws.getRange(ref).setValue(cells[ref]);
    });
    /* 参考表（AQ〜BL）に加えて、右端の黒い区切り列（AO・AP）も隠す（PDF右端の黒い帯の原因） */
    try { ws.hideColumns(40, 25); } catch (eHide) { Logger.log('参考表・区切り列の非表示に失敗: ' + eHide); }
    SpreadsheetApp.flush();

    var check = ws.getRange('AB35').getValue();
    if (Math.abs(Number(check) - est.totals.grand) > 0.05) {
      throw new Error('検算が合いません（AB35=' + check + ' / 期待 ' + est.totals.grand + '）');
    }

    var out = {};
    out.pdf = saveToFolder_(exportPdf_(id, ws.getSheetId(), name), name + '.pdf');
    if (withXlsx) out.xlsx = saveToFolder_(exportXlsx_(id, name), name + '.xlsx');
    return out;
  } finally {
    copy.setTrashed(true); // 複製は残さない（成果物だけ保存）
  }
}

function refToRowCol_(ref) {
  var m = ref.match(/^([A-Z]+)(\d+)$/);
  if (!m) throw new Error('セル番地が不正です: ' + ref);
  var col = 0, s = m[1];
  for (var i = 0; i < s.length; i++) col = col * 26 + (s.charCodeAt(i) - 64);
  return { row: Number(m[2]), col: col, a1: ref };
}

function bankCells_(p, est) {
  var c = {};
  c['J1'] = p.propertyType || '';
  c['AC2'] = p.company || '株式会社Martial Arts';
  if (p.propertyName) c['AC3'] = p.propertyName;
  c['AG1'] = p.createdDate ? new Date(p.createdDate) : new Date();
  c['A5'] = personName_(p.customer) || '';   // J5の「様」と二重にならないよう正規化
  if (p.birthEra && CalcCore.num(p.birthYear) && CalcCore.num(p.birthMonth) && CalcCore.num(p.birthDay)) {
    c['P5'] = p.birthEra; c['R5'] = CalcCore.num(p.birthYear); c['U5'] = CalcCore.num(p.birthMonth); c['X5'] = CalcCore.num(p.birthDay);
  }
  c['AB5'] = (est.age !== null && est.age !== undefined) ? est.age : '';
  c['AC7'] = (est.maxYears !== null && est.maxYears !== undefined) ? est.maxYears : '';
  if (p.income !== null) c['AH5'] = p.income;
  c['G10'] = CalcCore.num(p.building);
  c['S10'] = CalcCore.num(p.land);
  est.costLines.forEach(function (line) { c[line.cell] = line.value; });
  c['D14'] = lineValue_(est, 'stamp') ? '〇' : '';
  c['U20'] = lineValue_(est, 'fee1') ? '〇' : '';
  c['D25'] = lineValue_(est, 'brokerage') ? '〇' : '';
  c['O32'] = CalcCore.num(p.optionWork);
  c['AF32'] = CalcCore.num(p.omatome);
  est.patterns.forEach(function (pt) {
    var top = LOAN_ROWS[pt.no];
    if (!top) return;
    /* 現金物件：借入0・自己資金＝総必要資金（R45=AB35−0）、月々0円 */
    if (pt.cash) {
      for (var k = 0; k < 3; k++) {
        var rc = top + k;
        c['C' + rc] = k === 0 ? '現金購入（借入なし）' : '';
        c['J' + rc] = 0; c['O' + rc] = ''; c['S' + rc] = 0; c['V' + rc] = 0; c['Z' + rc] = 0;
      }
      return;
    }
    for (var i = 0; i < 3; i++) {
      var r = top + i, row = pt.rows[i];
      c['C' + r] = row ? row.bank : '';
      c['J' + r] = row ? row.amount : 0;
      c['O' + r] = row ? row.rateType : (pt.no === 2 ? '全期間固定' : '変動金利');
      c['S' + r] = row ? row.years : 0;
      c['V' + r] = row ? row.rate1 : 0;
      c['Z' + r] = row ? row.rate2 : 0;
      if (pt.no !== 1 && i === 0) break;
    }
  });
  return c;
}

var LOAN_ROWS = { 1: 42, 2: 49, 3: 54 };

function lineValue_(est, key) {
  for (var i = 0; i < est.costLines.length; i++) if (est.costLines[i].key === key) return est.costLines[i].value;
  return 0;
}

/* ============================================================ ③ 社内シート（追記）
 */
/* 歩合計算の入力（front の model() と同じキー。v11.11 の新ルール入力を渡す） */
function commissionOf_(p, est) {
  return CalcCore.commission({
    sell: p.sellPrice, priceTotal: est.totals.price, buy: p.commBuy, expense: p.commExpense,
    regFee: p.companyRegFee, packFee: p.packFee, isPack: CalcCore.isPackPurchase(p.purchaseMethod), tax: p.acquisitionTax,
    cb: p.commCustomerCb, kind: p.commKind, target: p.commTarget, buyOwner: p.buyOwner,
    owner: p.commOwner, with1: p.commWith1, with2: p.commWith2, ops: p.commOps, settleDate: p.settleDate,
    opsSeat: p.commOpsSeat, salesSeat: p.commSalesSeat, salesSection: p.commSalesSection, master: p.commMaster,
    shibosaiPaid: p.shibosaiPaid, shibosaiPayee: p.shibosaiPayee,
    marketBase: p.marketBase,
    reformContractDate: p.reformContractDate, reformWithinYear: p.reformWithinYear
  });
}

/* 新ルールの8枠配分を社内シートの1行用に（未配置・長谷川参考→0・差引を明記） */
function allocSheetText_(c) {
  return (c.allocations || []).map(function (a) {
    if (a.blank) return a.role + ':未配置:0';
    if (a.hasegawa) return a.role + ':' + a.name + ':参考' + CalcCore.fmtMan(a.amount) + '→支給0';
    return a.role + ':' + a.name + ':' + CalcCore.fmtMan(a.payout) + (a.deduct > 0 ? '（差引' + CalcCore.fmtMan(a.deduct) + '）' : '');
  }).join(' / ');
}

function writeInternalBlock_(p, est, files, steps, meta) {
  var ss = SpreadsheetApp.openById(CONFIG.SPREADSHEET_ID);
  var sheet = ss.getSheetByName(CONFIG.INTERNAL_SHEET);
  if (!sheet) sheet = ss.insertSheet(CONFIG.INTERNAL_SHEET);
  var rows = internalRows_(p, est, files, steps, meta);
  var start = sheet.getLastRow() + 2;
  var need = start + rows.length - 1 - sheet.getMaxRows();
  if (need > 0) sheet.insertRowsAfter(sheet.getMaxRows(), need);
  sheet.getRange(start, 1, rows.length, 5).setValues(rows);
  /* B列は金額・案件No・日付が混在する。日付書式が残ったセルに 2400 を書くと 1906/07/27 と表示されるため、
     書き込んだブロックのB列を文字列（@）に固定する（値そのものは変えない）。 */
  sheet.getRange(start, 2, rows.length, 1).setNumberFormat('@');
  SpreadsheetApp.flush();
  return { start: start, rows: rows.length, sheetName: sheet.getName() };
}

/* 編集時の社内用タブ更新：前回書いた同じブロックを書き換える（行は増やさない） */
function updateInternalBlock_(at, rows) {
  var ss = SpreadsheetApp.openById(CONFIG.SPREADSHEET_ID);
  var sheet = ss.getSheetByName(CONFIG.INTERNAL_SHEET);
  if (!sheet) throw new Error('「' + CONFIG.INTERNAL_SHEET + '」タブが見つかりません');
  var start = Number(at && at.start) || 0;
  if (!start) throw new Error('社内用タブの前回の位置が分かりません');
  var need = start + rows.length - 1 - sheet.getMaxRows();
  if (need > 0) sheet.insertRowsAfter(sheet.getMaxRows(), need);
  sheet.getRange(start, 1, rows.length, 5).setValues(rows);
  sheet.getRange(start, 2, rows.length, 1).setNumberFormat('@');
  SpreadsheetApp.flush();
  return { start: start, rows: rows.length, sheetName: sheet.getName() };
}

/* ②で書いた「処理結果」行を、③（Slack）の成否確定後に最終結果へ書き換える */
function updateInternalResult_(at, steps) {
  var ss = SpreadsheetApp.openById(CONFIG.SPREADSHEET_ID);
  var sheet = ss.getSheetByName(CONFIG.INTERNAL_SHEET);
  if (!sheet) throw new Error('「' + CONFIG.INTERNAL_SHEET + '」タブが見つかりません');
  var row = at.start + at.rows - 1;
  sheet.getRange(row, 2, 1, 1).setValues([[stepSummary_(steps)]]);
  SpreadsheetApp.flush();
}

/* ============================================================ ③-2 1枚のシート「案件一覧」（日付・お客様ごとに1行自動追加）
 */
var SUMMARY_HEADERS = [
  '送信日', 'お客様名', '案件No', '物件名・所在地', '物件種別', '購入方法',
  '販売価格(万円)', '仕入れ価格(万円)', '総必要資金(万円)', '想定粗利(万円)', '歩合原資(万円)',
  '現金精算・パックメモ', '銀行用PDF', '編集リンク', 'editId'
];

function summarySheet_() {
  var ss = SpreadsheetApp.openById(CONFIG.SPREADSHEET_ID);
  var sh = ss.getSheetByName(CONFIG.SUMMARY_SHEET);
  if (!sh) sh = ss.insertSheet(CONFIG.SUMMARY_SHEET);
  if (sh.getLastRow() === 0) {
    sh.getRange(1, 1, 1, SUMMARY_HEADERS.length).setValues([SUMMARY_HEADERS]).setFontWeight('bold');
    sh.setFrozenRows(1);
  }
  return sh;
}

function normKeyText_(s, dropSama) {
  var t = String(s || '').replace(/[\s\u3000]+/g, '');
  if (dropSama) t = t.replace(/様$/g, '');
  return t;
}

function upsertSummaryRow_(p, est, files, sub) {
  var sh = summarySheet_();
  var editId = (sub && sub.editId) ? String(sub.editId) : '';
  var dateStr = Utilities.formatDate(new Date(), CONFIG.TZ, 'yyyy/MM/dd');
  var c = commissionOf_(p, est);
  var memoParts = [];
  if (p.packPartner) memoParts.push('パック:' + p.packPartner + (p.packFee ? '(' + p.packFee + '万)' : ''));
  if (CalcCore.num(p.cashTaxProrated) > 0) memoParts.push('固都税:' + p.cashTaxProrated + '万');
  if (CalcCore.num(p.cashMgmtProrated) > 0) memoParts.push('管積:' + p.cashMgmtProrated + '万');
  if (CalcCore.num(p.cashShibosaiOffset) > 0) memoParts.push('私募債振替:' + p.cashShibosaiOffset + '万');
  if (p.cashSettleMemo) memoParts.push(p.cashSettleMemo);
  var pdfUrl = '';
  if (files && files.length) {
    for (var fi = 0; fi < files.length; fi++) {
      if (files[fi] && files[fi].pdfUrl) { pdfUrl = files[fi].pdfUrl; break; }
    }
  } else if (files && files.pdfUrl) {
    pdfUrl = files.pdfUrl;
  }
  var editUrl = (sub && sub.editUrl) ? sub.editUrl : '';
  var rowVals = [
    dateStr,
    p.customer || '',
    p.caseNo || '',
    p.propertyName || '',
    p.propertyCategory || '居住用',
    p.purchaseMethod || '',
    CalcCore.num(est.totals.price),
    CalcCore.num(p.commBuy),
    CalcCore.num(est.totals.total),
    CalcCore.num(c.gross),
    CalcCore.num(c.pool),
    memoParts.join('｜'),
    pdfUrl,
    editUrl,
    editId
  ];
  var targetRow = 0;
  var dupRows = [];
  if (sh.getLastRow() >= 2) {
    var all = sh.getRange(2, 1, sh.getLastRow() - 1, SUMMARY_HEADERS.length).getValues();
    var cKey = normKeyText_(p.customer, true);
    var propKey = normKeyText_(p.propertyName, false);
    for (var i = 0; i < all.length; i++) {
      var rEditId = String(all[i][SUMMARY_HEADERS.length - 1] || '');
      var rDate = all[i][0] instanceof Date
        ? Utilities.formatDate(all[i][0], CONFIG.TZ, 'yyyy/MM/dd')
        : String(all[i][0] || '').trim();
      var sameEdit = editId && rEditId === editId;
      var sameDayCustomerProp = cKey && propKey && rDate === dateStr
        && normKeyText_(all[i][1], true) === cKey
        && normKeyText_(all[i][3], false) === propKey;
      if (sameEdit || sameDayCustomerProp) {
        if (targetRow === 0) targetRow = i + 2;
        else dupRows.push(i + 2);
      }
    }
  }
  if (targetRow > 0) {
    sh.getRange(targetRow, 1, 1, SUMMARY_HEADERS.length).setValues([rowVals]);
    for (var d = dupRows.length - 1; d >= 0; d--) {
      sh.deleteRow(dupRows[d]);
    }
  } else {
    sh.appendRow(rowVals);
  }
  SpreadsheetApp.flush();
}

function internalRows_(p, est, files, steps, meta) {
  var c = commissionOf_(p, est);
  var o = CalcCore.outlay({
    buy: p.commBuy,
    evidence: p.evidenceAdvance === 'あり', evidenceAmount: p.evidenceAdvanceAmount,
    deposit: p.depositAdvance === 'あり', depositAmount: p.depositAdvanceAmount
  });
  var stamp = Utilities.formatDate(new Date(), CONFIG.TZ, 'yyyy/MM/dd HH:mm');
  var revision = Number((meta && meta.revision) || 0);
  var reformOn = CalcCore.num(p.reformLoanAmount) > 0;
  var rows = [
    ['【社内用】' + stamp + ' ' + (p.customer || '') + ' 様 ' + (p.caseNo || '') +
      (revision ? '（修正' + revision + '回目・#17の投稿を更新）' : ''), '', '', '', ''],
    ['案件No.', p.caseNo || '', '', '', ''],
    ['取引形態', p.dealType || '', '', '', ''],
    ['投稿者（入力者）', String(p.poster || ''), '', '', ''],
    ['AB間 仕入れ価格（万円）', CalcCore.num(p.commBuy), '', '', ''],
    ['AB間 買付日', p.buyDate || '', '', '', ''],
    ['AB間 物件のケツ（決済期限）', p.abDeadline || '', '', '', ''],
    ['購入方法（お客様）', p.purchaseMethod || 'ローン併用', '', '', ''],
    ['パック提携先・提携銀行', p.packPartner || '', p.packBank || '', '', ''],
    ['パック紹介料（税込・万円）／入金予定日', CalcCore.num(p.packFee), p.packPayDate || '', p.packMemo || '', ''],
    ['現金精算（固都税・管積・私募債振替・万円）', CalcCore.num(p.cashTaxProrated), CalcCore.num(p.cashMgmtProrated), CalcCore.num(p.cashShibosaiOffset), p.cashRentMemo || ''],
    ['現金精算メモ／公課証明書年税額（土地固・土地都・建物固・建物都）', p.cashSettleMemo || '', CalcCore.num(p.taxLandKotei), CalcCore.num(p.taxLandToshi), CalcCore.num(p.taxBldgKotei) + CalcCore.num(p.taxBldgToshi)],
    ['必要書類確認（公課・重調・権利証・残債）', p.docKouka ? '済' : '', p.docJucho ? '済' : '', p.docKenrisho ? '済' : '', p.docZandaka ? '済' : ''],
    ['BC間 販売価格（万円）', c.sell, '', '', ''],
    ['リフォーム・諸経費（諸々込み・万円）', c.expense, '', '', ''], ['当社負担 登記費用（万円）', CalcCore.num(p.companyRegFee), '', '', ''], ['不動産取得税（万円）', c.tax, '', '', ''],
    ['リフォームローン（万円）', CalcCore.num(p.reformLoanAmount), reformOn ? reformOrgLabel_(p) : '', p.reformLoanLenderDetail || '', p.reformLoanTiming || ''],
    ['リフォーム 工事の箇所', p.reformScope || '', '', '', ''],
    ['エビデンス立替', p.evidenceAdvance === 'あり' ? 'あり' : 'なし', o.evidence, (p.evidenceAdvanceFrom || '') + '〜' + (p.evidenceAdvanceTo || ''), p.evidenceAdvanceMethod || ''],
    ['エビデンス立替 備考', p.evidenceAdvanceMemo || '', '', '', ''],
    ['手付金立替', p.depositAdvance === 'あり' ? 'あり' : 'なし', o.deposit, p.depositAdvanceTiming || '', p.depositAdvanceMemo || ''],
    ['会社の総必要手出し資金（万円）', o.total, '仕入 ' + o.buy + '＋エビデンス ' + o.evidence + '＋手付立替 ' + o.deposit, '', ''],
    ['お客様のキャッシュバック（万円）', c.cbFixed ? c.cb : '未定', '', '', ''],
    ['手付金 予定日／金額', p.depositDate || '', CalcCore.num(p.depositAmount), '', ''],
    ['残代金・決済 予定日／金額', p.settleDate || '', CalcCore.num(p.settleAmount), '', ''],
    ['資金確認の期限', p.fundDeadline || '', '', '', ''],
    ['資金調達方法', p.fundMethod || '', '', '', ''],
    ['調達先・メモ', p.fundMemo || '', '', '', ''],
    ['歩合対象', p.commTarget || '', '', '', ''],
    ['案件区分', c.label + '（' + c.rate + '%）' + (c.rule === 'new' && p.commKind === 'reform' ? (c.reformTerm === 'within' ? '・1年以内' : c.reformTerm === 'over' ? '・1年超' : '・未判定18%') : ''), '', '', ''],
    ['売価（万円）', c.sell, '', '', ''],
    ['リフォーム等諸経費（万円）', c.expense, '', '', ''],
    ['想定粗利（万円）', c.gross, '', '', ''],
    ['利益目標（650万円・リフォーム諸々込み）', c.profit.label, c.profit.status, '', ''],
    [c.rule === 'new' ? '歩合原資（万円・上限なし）' : '歩合原資（万円・上限110）', c.pool,
      c.rule === 'new' ? (c.capped ? '上限適用' : '上限なし（新ルール）') : (c.capped ? '上限適用' : ''), '', ''],
    [c.rule === 'new' ? 'ブツ上げ（相場基準額×10%・別枠）' : 'ブツ上げ（10%）',
      c.rule === 'new' ? (c.butsuage ? c.butsuage.amount : '') : (c.splitBuy === null ? '' : c.splitBuy),
      c.rule === 'new'
        ? (c.butsuage ? ('基準 ' + c.butsuage.base + '万円 / ' + (c.butsuage.owner || '未入力') + (c.butsuage.reason ? ' / ' + c.butsuage.reason : ''))
                      : '')
        : (p.buyOwner || ''),
      c.rule === 'new' && c.butsuage ? ('支給 ' + c.butsuage.payout + (c.butsuage.deduct > 0 ? '（差引' + c.butsuage.deduct + '）' : '') + (c.butsuage.companyReturn > 0 ? ' / 会社戻し ' + c.butsuage.companyReturn : '')) : '', ''],
    ['販売（12%）', c.splitSell === null ? '' : c.splitSell, '', '', ''],
    ['配分（役割/名前/万円）', c.rule === 'new' ? allocSheetText_(c) : c.roles.map(function (r) { return r.join(':'); }).join(' / '), '', '', ''],
    ['CB・歩合の確定期限', p.commFixDeadline || '', '', '', ''],
    ['支給時期', '月末締め・当月末払い（' + (c.payMonth || '決済月') + '）', '', '', ''],
    ['承認', (meta && meta.approvalText) || '社長 事前承認待ち（#17送信時点）', '', '', ''],
    ['成果物', files.length ? files.map(function (f) { return f.name; }).join(' / ')
      : (outputModeOf_(p) === 'internal' ? '（社内用だけ・銀行提出用は作成なし）' : '（銀行提出用の生成に失敗・未作成）'), '', '', ''],
    ['処理結果', steps ? stepSummary_(steps) : '', '', '', '']
  ];
  if (c.rule === 'new') {
    var extra = [];
    extra.push(['歩合ルール', c.ruleLabel, '上限撤廃・8枠配分', '', '']);
    if (p.commKind === 'reform') {
      extra.push(['リフォーム1年ライン', c.rate + '%',
        c.reformTerm === 'within' ? '物件決済日から1年以内' : c.reformTerm === 'over' ? '1年超' : '契約日・物件決済日未確定→18%',
        p.reformContractDate || '', p.settleDate || '']);
    }
    if (c.shibosaiPaid > 0) {
      extra.push(['既払私募債歩合 差引', c.shibosaiPaid, '差引 ' + c.shibosaiDeducted + '（' + (c.shibosaiPayee || '未入力') + '）',
        c.shibosaiUncovered > 0 ? '引けない分 ' + c.shibosaiUncovered + '（他メンバーから引かない）' : '', '']);
    }
    extra.push(['会社戻し額（万円）', c.companyReturn, '未配置枠' + (c.hasegawaCount ? '・長谷川枠' : ''), '', '']);
    if (c.hasegawaCount) extra.push(['長谷川枠（参考→支給）', '参考 ' + c.hasegawaRef + '万円', '支給 0円（会社戻し・再配分なし）', '', '']);
    extra.push(['注記', c.note, '', '', '']);
    var idxCB = -1;
    for (var ri = 0; ri < rows.length; ri++) if (rows[ri][0] === 'CB・歩合の確定期限') { idxCB = ri; break; }
    if (idxCB >= 0) rows.splice.apply(rows, [idxCB, 0].concat(extra)); else rows = rows.concat(extra);
  }
  return rows;
}

/* '銀行提出用Excel／PDF:完了 / 社内シート:失敗(...) / Slack #17:完了' */
function stepSummary_(steps) {
  return STEP_KEYS.map(function (k) {
    var s = steps[k];
    if (s.skipped) return s.label + ':スキップ（' + (s.reason === 'bank_only' ? '銀行用だけ' : '社内用だけ') + '）';
    if (s.ok) return s.label + ':完了';
    /* まだ実行していない工程（社内シートを書く時点の Slack など）は「失敗」ではなく未実行 */
    if (!s.message) return s.label + ':未実行';
    return s.label + ':失敗（' + s.message + '）';
  }).join(' / ');
}

/* ============================================================ #17 投稿カード（v11.9）
 * 目的：スマホの Slack で一目で分かる形にする。
 *   ①「👤 お客様名 様」「担当：〇〇｜同行：〇〇」を最上部に大きく出す
 *   ②「✍️ 投稿者：〇〇」を明記する（フォームで選んだ入力者）
 *   ③ 0円・未入力の行は出さない（仲介・リフォームの「総必要資金 0万円」「買付 —→ケツ —」等）
 *   ④ 長いURLは <URL|ラベル> の短いリンクにする
 * 同じ材料（slackCard_）から、テキスト（通知・フォールバック＝line.t）と
 * Block Kit（見た目＝line.m）を作る。片方だけ直して食い違うのを防ぐため。
 */

/* Slack mrkdwn の太字。閉じ * の直後に文字（｜や（））が来ると太字にならず * が残るため、必ず空白を後ろに置く */
function b_(s) { return '*' + String(s) + '* '; }

/* 入力値を Slack 表示用に整える（* _ ` ~ < > は表示が壊れる・意図しないリンクになるので落とす） */
function sl_(v) {
  return String(v === null || v === undefined ? '' : v).replace(/[*_`~<>]/g, '').replace(/\s+/g, ' ').trim();
}

function clip_(s, n) {
  var t = String(s === null || s === undefined ? '' : s);
  return t.length > n ? t.slice(0, n - 1) + '…' : t;
}

/* 同行者：歩合の同行①・②から。空欄・「ー」・担当と同じ人（省略形を含む）は出さない */
function companionsOf_(p, staff) {
  var me = sl_(staff || '');
  var out = [];
  [p && p.commWith1, p && p.commWith2].forEach(function (v) {
    String(v || '').split(/[、,，\/／・\s]+/).forEach(function (n) {
      n = sl_(n);
      if (!n || n === 'ー' || n === '-' || n === '—' || n === 'なし') return;
      if (me && (n === me || me.indexOf(n) === 0 || n.indexOf(me) === 0)) return;
      if (out.indexOf(n) < 0) out.push(n);
    });
  });
  return out;
}

/* 取引形態は短く（スマホの1行に収める）。中身は 次アクション・リフォームローン で分かる */
function dealShort_(v) {
  var s = String(v || '');
  if (!s) return '';
  if (s.indexOf('自社買取') === 0) return '自社買取';
  if (s.indexOf('連携') === 0) return '仲介・提携';
  return s;
}

/* 1行＝{t: 素の文（テキスト投稿・通知）, m: mrkdwn（Block Kit・プレビュー）} */
function cardLine_(t, m) { return { t: t, m: m || t }; }

/* リンクは rich_text の link 要素で出す。
 * mrkdwn の <URL|ラベル> は URL に & が入ると Slack の iOS アプリで開けないことがあるため
 * （編集URLは ?v=…&p=form&edit=… と & を含む）。 */
function linkBlock_(links) {
  var els = [];
  (links || []).forEach(function (l, i) {
    if (!l || !l.url) return;
    if (els.length) els.push({ type: 'text', text: '　' });
    els.push({ type: 'link', url: String(l.url), text: String(l.label || l.url) });
  });
  if (!els.length) return null;
  return { type: 'rich_text', elements: [{ type: 'rich_text_section', elements: els }] };
}

/* 融資の1行目（金融機関＋融資金額）。スマホで一目で分かるよう、補足より先に必ず出す。
 *   融資あり       … 水戸信用金庫 2,070万円（補足：1.275%・35年・変動金利｜自己資金 …｜月々 …）
 *   現金購入       … なし（現金購入）
 *   金融機関名だけ … 水戸信用金庫 勝田支店（金額未入力）
 *   どちらも未入力 … 未入力
 */
function financingOf_(p, est) {
  var N = CalcCore.num;
  if (isCashPurchase_(p)) return { head: '融資：なし（現金購入）', short: 'なし（現金）', line: '', detail: '' };
  var pats = (est.patterns || []).filter(function (pt) { return pt && pt.rows && pt.rows.length; });
  if (pats.length) {
    var pt1 = pats[0], r1 = pt1.rows[0] || {};
    var banks = [];
    pt1.rows.forEach(function (r) {
      var nm = sl_(r.bank);
      if (nm && banks.indexOf(nm) < 0) banks.push(nm);
    });
    var bankTxt = banks.length ? banks.join('・') : '金融機関未定';
    var head = '融資：' + bankTxt + ' ' + fmtMan_(pt1.borrowTotal) + '万円';
    var d = [], terms = [];
    if (Number(r1.rate1) > 0) terms.push(Number(r1.rate1).toFixed(3) + '%');
    if (Number(r1.years) > 0) terms.push(Math.round(Number(r1.years)) + '年');
    if (sl_(r1.rateType)) terms.push(sl_(r1.rateType));
    if (pt1.rows.length > 1) terms.push(pt1.rows.length + '本');
    if (terms.length) d.push(terms.join('・'));
    if (pt1.ownFunds !== null && pt1.ownFunds !== undefined) d.push('自己資金 ' + fmtMan_(pt1.ownFunds) + '万円');
    if (N(pt1.monthly1) > 0) d.push('月々 ' + groupNum_(Math.round(N(pt1.monthly1))) + '円');
    if (pats.length > 1) d.push('全' + pats.length + 'パターンはPDF');
    /* short … 要点表に入れるのは金額だけ（スマホの2列表は1行11字ほどしか入らない）
     * line … 詳細行（金融機関｜条件｜自己資金｜月々） */
    return { head: head, short: fmtMan_(pt1.borrowTotal) + '万円', line: bankTxt + (d.length ? '｜' + d.join('｜') : ''),
             detail: d.join('｜'), banks: bankTxt };
  }
  /* 借入額が入っていない（仲介・社内用の入力途中など）。金融機関名だけ入っていれば名店は出す */
  var names = [];
  (p.patterns || []).forEach(function (pt) {
    ((pt && pt.loans) || []).forEach(function (l) {
      var nm = sl_(l && l.bank);
      if (nm && names.indexOf(nm) < 0) names.push(nm);
    });
  });
  if (names.length) return { head: '融資：' + names.join('・') + '（金額未入力）', short: '金額未入力', line: names.join('・') + '（金額未入力）', detail: '' };
  return { head: '融資：未入力', short: '未入力', line: '', detail: '' };
}

/* リフォームローンの区分（銀行／信販）。
 * v11.9.1 で reformLoanCategory を追加したが、それ以前の送信履歴には無い。
 * 区分が空のときは借入先の社名から推定して補う（アプラス・オリコ・ジャックス等＝信販、〇〇銀行＝銀行）。
 */
function reformCatOf_(cat, lender, detail) {
  var c = sl_(cat);
  if (c) {
    if (c.indexOf('信販') === 0) return '信販';
    if (c.indexOf('銀行') === 0) return '銀行';
  }
  var nm = sl_(lender) + ' ' + sl_(detail);
  if (/アプラス|オリコ|ジャックス|信販|クレジット|エポス|セディナ|ポケットカード/.test(nm)) return '信販';
  if (/銀行|信用金庫|信金|信用組合|ろうきん|労金|農協|JA|フラット/.test(nm)) return '銀行';
  return '';
}

/* 旧データは reformLoanLender に区分そのもの（「銀行」「その他」）が入っている。
 * その場合は社名として出さず、詳細（〇〇銀行 △△支店）を社名として使う。 */
function reformIsCatWord_(v) {
  var s = sl_(v);
  return s === '銀行' || s === '信販' || s === '信販会社' || s === 'その他';
}
function reformOrgOf_(lender, detail) {
  var l = sl_(lender);
  if (l && !reformIsCatWord_(l)) return l;
  return sl_(detail);
}

/* 「区分・社名」（例：信販・アプラス／銀行・みずほ銀行）。カード1行目に出す。 */
function reformOrgLabel_(p) {
  p = p || {};
  var cat = reformCatOf_(p.reformLoanCategory, p.reformLoanLender, p.reformLoanLenderDetail);
  var org = reformOrgOf_(p.reformLoanLender, p.reformLoanLenderDetail);
  if (cat) return cat + '・' + (org || '借入先未入力');
  return org || '借入先未入力';
}

/* 借入先の詳細が社名と同じ情報だけ（「アプラス リフォームローン」等）のときは二重に出さない */
function reformSameInfo_(lender, detail) {
  var a = String(lender || '').replace(/[\s\u3000]/g, '');
  var b = String(detail || '').replace(/[\s\u3000]/g, '');
  if (!b || b === a) return true;
  if (b.indexOf(a) !== 0) return false;
  var rest = b.slice(a.length).replace(/^[・\-ー／\/(（]/, '').replace(/[）)]$/, '');
  return /^(リフォーム)?ローン$|^信販$|^リフォーム$/.test(rest);
}

/* 補足行：工事の箇所・実行（工程）。入力がある方だけを出す。 */
function reformDetailOf_(p) {
  p = p || {};
  var d = [];
  var scope = sl_(p.reformScope), timing = sl_(p.reformLoanTiming);
  var lender = sl_(p.reformLoanLender), detail = sl_(p.reformLoanLenderDetail);
  if (scope) d.push('工事：' + scope);
  if (timing) d.push('実行：' + timing);
  if (lender && detail && !reformSameInfo_(lender, detail)) d.push(detail);
  return d.join('｜');
}

/* リフォームローン：組む案件なのか・どの区分（銀行／信販）のどこから・いくらか・工事の箇所と工程を必ず出す。
 *   あり … リフォームローン：あり（信販・アプラス 350万円）＋補足（工事：外壁・水回り｜実行：物件決済時）
 *   なし … リフォームローン：なし
 */
function reformOf_(p) {
  var amt = CalcCore.num(p && p.reformLoanAmount);
  if (amt <= 0) return { head: 'リフォームローン：なし', detail: '', amount: 0, org: '' };
  return { head: 'リフォームローン：あり（' + reformOrgLabel_(p) + ' ' + fmtMan_(amt) + '万円）',
           detail: reformDetailOf_(p), amount: amt, org: reformOrgLabel_(p) };
}

/* 自社立替（会社の手出し）があるか・いくらか。
 * 「あり（金額）」だけでなく、「なし（0万円）」「なし（仲介）」「なし（リフォーム）」も必ず出し、
 * 仲介・リフォームで行を省いていたときのような「立替があるのか無いのか分からない」を無くす。
 */
function advanceOf_(p, o) {
  var total = CalcCore.num(o && o.total);
  if (total > 0) {
    var note = '';
    if (CalcCore.num(o.evidence) > 0 || CalcCore.num(o.deposit) > 0) {
      note = '（仕入 ' + fmtMan_(o.buy) + '＋エビ ' + fmtMan_(o.evidence) + '＋手付 ' + fmtMan_(o.deposit) + '）';
    }
    return '自社立替：あり（' + fmtMan_(total) + '万円）' + note;
  }
  var deal = String((p && p.dealType) || '');
  if (deal.indexOf('自社買取') === 0) return '自社立替：なし（0万円）';
  var why = '';
  if (p && p.commKind === 'reform') why = 'リフォーム';
  else if (deal.indexOf('連携') === 0) why = '仲介';
  else if (deal) why = sl_(dealShort_(deal));
  return why ? '自社立替：なし（' + why + '）' : '自社立替：なし';
}

/* ============================================================ v11.10 決済前／決済後（色分け）
 * 本人の指示（2026-12-11）「投稿の決済前と決済後の色変えて」。
 *   Slack の attachments[].color（左側の縦帯）で、
 *     決済前（未決済）＝オレンジ #F59E0B ／ 決済完了＝緑 #10B981
 *   カード自体も同じ色の帯で囲む（blocks を attachments の中に入れると帯が出る）。
 * 判定の順番：①フォームの「決済状況」（payload.settleStatus）
 *             ②調達先・メモの文言（決済所有権移転完了済み／決済完了 など）
 * 日付だけで「決済済み」とは判定しない（決済日を過ぎても未決済のことがあるため）。
 * 逆に、決済日を過ぎて未決済のものは「◯日超過」と出して気づけるようにする。
 */
var SETTLE_COLORS = { before: '#F59E0B', done: '#10B981' };
var SETTLE_DONE_WORDS = /決済完了|決済済み?|決済済|所有権移転(完了|済)|残代金決済済/;

function settleStateOf_(p) {
  p = p || {};
  var raw = sl_(p.settleStatus);
  var memo = [p.fundMemo, p.fundMethod].map(function (v) { return sl_(v); })
    .join(' ').replace(/\s+/g, ' ').trim();
  var done = false, by = '';
  if (raw) {
    if (/未決済|決済前|未了/.test(raw)) { done = false; by = 'form'; }
    else if (SETTLE_DONE_WORDS.test(raw) || /完了|済/.test(raw)) { done = true; by = 'form'; }
  }
  if (!by && memo) {
    if (/未決済|決済前/.test(memo)) { done = false; by = 'memo'; }
    else if (SETTLE_DONE_WORDS.test(memo)) { done = true; by = 'memo'; }
  }
  var amount = CalcCore.num(p.settleAmount);
  var dateTxt = p.settleDate ? md_(p.settleDate) : '';
  var days = '', late = false;
  if (dateTxt && dateTxt !== '—') {
    try {
      var ymd = String(Utilities.formatDate(new Date(), CONFIG.TZ, 'yyyy/MM/dd')).slice(0, 10).replace(/\//g, '-');
      var today = new Date(ymd + 'T00:00:00+09:00');
      var t = new Date(String(p.settleDate).slice(0, 10) + 'T00:00:00+09:00');
      if (!isNaN(t.getTime()) && !isNaN(today.getTime())) {
        var diff = Math.round((t.getTime() - today.getTime()) / 86400000);
        if (!isFinite(diff)) days = '';
        else if (diff === 0) days = '今日';
        else if (diff > 0) days = 'あと' + diff + '日';
        else { days = Math.abs(diff) + '日超過'; late = !done; }
      }
    } catch (eDays) { days = ''; }
  }
  var amountTxt = amount > 0 ? fmtMan_(amount) + '万円' : '';
  var value;
  if (done) {
    value = (dateTxt ? dateTxt + ' ' : '') + '完了' + (amountTxt ? '（' + amountTxt + '）' : '');
  } else if (dateTxt && dateTxt !== '—') {
    /* 2列の表なので1行に収める（金額は下の 📅 行に「決済 ◯◯万」として出す） */
    value = dateTxt + 'まで' + (days ? '（' + days + '）' : '');
  } else {
    value = '決済日未定';
  }
  return {
    done: done, by: by, color: done ? SETTLE_COLORS.done : SETTLE_COLORS.before,
    badge: done ? '🟢 決済完了' : '🟠 決済前', label: done ? '決済完了' : '決済前',
    value: value, date: dateTxt, days: days, late: late, amount: amount
  };
}

/* #17 カードの材料（v11.10：要点4つ＋詳細行）。
 * 並び（上から）：①お客様名 ②担当・同行・投稿者 ③物件・案件No・取引形態
 *                ④要点（決済状態／総必要資金／融資／想定粗利）⑤詳細（1項目1行）
 *                ⑥リンク ⑦受付日時・次アクション
 * 金額の出どころは v11.9 と同じ（歩合＝粗利からCB先引き22%・上限110万円。CBの計算は変えない）。
 */
function slackCard_(p, est, files, steps, sub) {
  var c = commissionOf_(p, est);
  var o = CalcCore.outlay({
    buy: p.commBuy,
    evidence: p.evidenceAdvance === 'あり', evidenceAmount: p.evidenceAdvanceAmount,
    deposit: p.depositAdvance === 'あり', depositAmount: p.depositAdvanceAmount
  });
  var mode = outputModeOf_(p);
  var N = CalcCore.num;
  var name = sl_(personName_(p.customer));
  var staff = sl_(personName_(p.staff));
  if (!staff) staff = sl_(personName_(p.commOwner));
  var comps = companionsOf_(p, staff);
  var poster = sl_(personName_(p.poster));
  var revised = !!(sub && sub.isEdit && Number(sub.revision) > 0);

  var card = { header: '', roles: '', meta: '', state: null, fields: [], lines: [],
               approval: [], links: [], next: '', warn: [], mode: mode, textLine: '',
               dateLine: dateLineOf_(p, revised) };

  /* ① 見出し（お客様名を一番大きく） */
  card.header = '👤 ' + (name ? name + ' 様' : 'お客様名 未入力');

  /* ② 担当・同行・投稿者を1行に（3行を使わない） */
  var rb = [];
  if (staff) rb.push('担当 ' + b_(staff));
  if (comps.length) rb.push('同行 ' + b_(comps.join('・')));
  rb.push('投稿 ' + b_(poster || '—'));
  /* 閉じ * の直後に「｜」が来ると Slack は太字にしないため、各要素の後ろに空白を置く */
  card.roles = rb.join('｜').replace(/\s+$/, '');

  /* ③ 物件・案件No・取引形態 */
  var mb = [];
  if (p.caseNo) mb.push(sl_(p.caseNo));
  if (p.propertyName) mb.push(sl_(p.propertyName));
  if (p.dealType) mb.push(sl_(dealShort_(p.dealType)));
  card.meta = '📄 ' + (mb.length ? mb.join('｜') : '資金計画書') + (revised ? '（修正' + sub.revision + '回目）' : '');

  /* ④ 要点（2列×2行の表）。スマホで一目で追える4つに絞る */
  var st = settleStateOf_(p);
  card.state = st;
  card.fields.push({ label: st.badge, value: st.value });
  if (N(est.totals.grand) > 0) {
    card.fields.push({ label: '💰 総必要資金', value: fmtMan_(est.totals.grand) + '万円' });
  }
  var fin = financingOf_(p, est);
  card.fields.push({ label: '🏦 融資', value: fin.short });
  var hasPnl = N(p.commBuy) > 0 || N(p.sellPrice) > 0 || N(p.commExpense) > 0 || N(p.acquisitionTax) > 0;
  if (mode !== 'bank' && hasPnl) {
    card.fields.push({ label: '💼 想定粗利', value: fmtMan_(c.gross) + '万円' + (Number(c.gross) < 0 ? '（赤字）' : '') });
  }

  /* ⑤ 詳細（1項目1行。0円・未入力の行は出さない） */
  if (N(est.totals.price) > 0) {
    var priceT = '🏠 物件 ' + fmtMan_(est.totals.price) + '万';
    if (sl_(p.propertyType)) priceT += '（' + sl_(p.propertyType) + '／' + sl_(p.purchaseMethod || 'ローン併用') + '）';
    if (N(est.totals.costs) > 0) priceT += '＋諸費用 ' + fmtMan_(est.totals.costs) + '万';
    card.lines.push(priceT);
  }
  /* パック（他社提携銀行）・現金精算・必要書類（12/17追加のフォーム改修とプレビュー文面を一致させる） */
  if (CalcCore.isPackPurchase(p.purchaseMethod) || p.packPartner || N(p.packFee) > 0) {
    var pk = [];
    if (p.packPartner) pk.push(sl_(p.packPartner));
    if (p.packBank) pk.push('提携:' + sl_(p.packBank));
    if (N(p.packFee) > 0) pk.push('紹介料 ' + fmtMan_(p.packFee) + '万円(税込)');
    if (p.packPayDate) pk.push('入金 ' + md_(p.packPayDate));
    if (p.packMemo) pk.push(sl_(p.packMemo));
    if (pk.length) card.lines.push('🤝 パック ' + pk.join('｜'));
  }
  if (CalcCore.isCashPurchase(p.purchaseMethod) || N(p.cashTaxProrated) > 0 || N(p.cashMgmtProrated) > 0 || N(p.cashShibosaiOffset) > 0 || p.cashRentMemo || p.cashSettleMemo) {
    var cs = [];
    if (N(p.cashTaxProrated) > 0) cs.push('固都税 ' + fmtMan_(p.cashTaxProrated) + '万');
    if (N(p.cashMgmtProrated) > 0) cs.push('管積 ' + fmtMan_(p.cashMgmtProrated) + '万');
    if (N(p.cashShibosaiOffset) > 0) cs.push('私募債振替 ' + fmtMan_(p.cashShibosaiOffset) + '万');
    if (p.cashRentMemo) cs.push('家賃:' + sl_(p.cashRentMemo));
    if (p.cashSettleMemo) cs.push(sl_(p.cashSettleMemo));
    var docs = [];
    if (p.docKouka) docs.push('公課証明');
    if (p.docJucho) docs.push('重調');
    if (p.docKenrisho) docs.push('権利証実印');
    if (p.docZandaka) docs.push('残債証明');
    if (docs.length) cs.push('書類済:' + docs.join('・'));
    if (cs.length) card.lines.push('💴 現金精算 ' + cs.join('｜'));
  }
  if (fin.line) card.lines.push('🏦 ' + fin.line);
  var rf = reformOf_(p);
  card.lines.push('🔧 ' + (rf.amount > 0 ? 'リフォームローン ' + fmtMan_(rf.amount) + '万円（' + rf.org + '）' : 'リフォームローン なし')
    + (rf.detail ? '｜' + rf.detail : ''));
  if (mode !== 'bank') {
    card.lines.push('🏗️ ' + advanceOf_(p, o));
    var dC = [];
    if (p.depositDate) dC.push('手付 ' + md_(p.depositDate) + (N(p.depositAmount) > 0 ? ' ' + fmtMan_(p.depositAmount) + '万' : ''));
    if (N(p.settleAmount) > 0) dC.push('決済 ' + fmtMan_(p.settleAmount) + '万');
    if (p.fundDeadline) dC.push('資金確認 ' + md_(p.fundDeadline));
    if (p.buyDate) dC.push('買付 ' + md_(p.buyDate));
    if (p.abDeadline) dC.push('ケツ ' + md_(p.abDeadline));
    if (dC.length) card.lines.push('📅 ' + dC.join('｜'));
    if (p.fundMethod || p.fundMemo) {
      card.lines.push('💬 調達 ' + sl_(p.fundMethod) + (p.fundMemo ? '（' + sl_(p.fundMemo) + '）' : ''));
    }
    if (hasPnl) {
      if (c.rule === 'new') {
        (c.summaryLines || []).forEach(function (ln) {
          card.lines.push(ln.indexOf('※') === 0 ? '　' + ln : '💼 ' + ln);
        });
      } else {
        var pl = [];
        pl.push((c.deficit || c.excluded) ? '歩合原資 0円（対象外）' : '歩合原資 ' + fmtMan_(c.pool) + '万円');
        if (N(c.regFee) > 0) pl.push('当社登記費用 ' + fmtMan_(c.regFee) + '万円');
        if (N(c.tax) > 0) pl.push('不動産取得税 ' + fmtMan_(c.tax) + '万円');
        pl.push('CB ' + (c.cbFixed ? fmtMan_(c.cb) + '万円' : '未定'));
        if (!(c.deficit || c.excluded) && c.roles && c.roles.length && N(c.pool) > 0) {
          pl.push('配分 ' + c.roles.map(function (r) { return r[0] + ' ' + fmtMan_(r[2]); }).join('／') + '万');
        }
        card.lines.push('💼 ' + pl.join('｜'));
      }
    }
  }

  /* ⑥ 社長承認（社内用・仕入れ） */
  if (mode !== 'bank' && (hasPnl || p.dealType === '自社買取（仕入れ）')) {
    if (sub && sub.approvalText) {
      var apt = String(sub.approvalText);
      var apMark = (apt.indexOf('社長却下') === 0 || apt.indexOf('社長差し戻し') === 0) ? '❌ ' : '✅ ';
      card.approval.push(apMark + apt);
    } else {
      var apLine = '⏳ 社長 事前承認待ち';
      var ab = [];
      if (p.commFixDeadline) ab.push('確定 ' + md_(p.commFixDeadline));
      if (c.payMonth) ab.push('支給 ' + c.payMonth);
      if (ab.length) apLine += '（' + ab.join('・') + '）';
      card.approval.push(apLine);
    }
  }

  /* ⑦ リンク（生URLを並べず、短いラベルにする） */
  var pdf = null, xls = null;
  (files || []).forEach(function (f) {
    var n = String((f && f.name) || '');
    if (!pdf && /\.pdf$/i.test(n)) pdf = f;
    if (!xls && /\.xlsx$/i.test(n)) xls = f;
  });
  if (sub && sub.editUrl) card.links.push({ url: sub.editUrl, label: '✏️ 編集フォームを開く' });
  if (pdf && pdf.url) card.links.push({ url: pdf.url, label: '📄 銀行用PDFを開く' });
  if (xls && xls.url) card.links.push({ url: xls.url, label: '📊 銀行用Excelを開く' });

  /* ⑧ 次・注意 */
  card.next = p.dealType === '自社買取（仕入れ）'
    ? '▶ 次：長谷川社長 事前承認 → #23 振込依頼' + (p.depositDate ? '（手付 ' + md_(p.depositDate) + '）' : '')
    : '▶ 次：お客様へ提示 → 進展時は #03 商談報告・#04 案件相談';
  var failed = steps ? failedSteps_(steps).filter(function (f) { return f.key !== 'slack'; }) : [];
  if (failed.length) card.warn.push('⚠️ 未完了：' + failed.map(function (f) { return f.label; }).join('／'));
  if (mode !== 'internal' && !(files && files.length)) {
    card.warn.push('📎 銀行提出用ファイルは未作成（再実行してください）');
  }
  if (mode === 'bank') card.warn.push('📎 銀行提出用のみ作成（社内記録・Slack投稿なし）');

  /* ⑨ 通知・一覧に出る1行（attachments を使うと本文は投稿の上に1行だけ出る） */
  card.textLine = st.badge + '｜' + (p.caseNo ? sl_(p.caseNo) + ' ' : '') + (name ? name + ' 様' : 'お客様名 未入力') +
    '｜' + st.value + '｜資金計画 ' + stamp_() + (revised ? ' 修正' + sub.revision + '回目' : '');
  return card;
}

/* テキスト（Slack の通知・blocks が使えないときの本文）。* は使わない。
 * attachments の fallback と、投稿に失敗したときの手動投稿用（recovery.slackText）に使う。 */
function buildComment_(p, est, files, steps, sub) {
  var v = slackCard_(p, est, files, steps, sub);
  var L = [];
  if (v.dateLine) L.push(v.dateLine);
  L.push(v.header);
  if (v.roles) L.push(v.roles.replace(/\*/g, ''));
  L.push(v.meta);
  L.push('');
  if (v.state) L.push(v.state.badge + ' ' + v.state.value);
  if (v.fields.length) {
    v.fields.forEach(function (f) {
      if (v.state && f.label === v.state.badge) return;
      L.push(f.label + ' ' + f.value);
    });
  }
  if (v.lines.length) { L.push(''); v.lines.forEach(function (x) { L.push(x); }); }
  if (v.approval.length) { L.push(''); v.approval.forEach(function (x) { L.push(x); }); }
  if (v.links.length) {
    L.push('');
    L.push('🔗 ' + v.links.map(function (l) { return '<' + l.url + '|' + l.label + '>'; }).join('　'));
  }
  if (v.warn.length) { L.push(''); v.warn.forEach(function (w) { L.push(w); }); }
  L.push(v.next);
  return L.join('\n');
}

/* Block Kit（見た目）。header は plain_text のみ・150字まで。section は 3,000字まで。 */
function buildBlocks_(p, est, files, steps, sub) {
  var v = slackCard_(p, est, files, steps, sub);
  var blocks = [];
  function push(b) { blocks.push(b); }
  function section(text) {
    if (!text) return;
    push({ type: 'section', text: { type: 'mrkdwn', text: clip_(text, 2900) } });
  }
  function context(text) {
    if (!text) return;
    push({ type: 'context', elements: [{ type: 'mrkdwn', text: clip_(text, 2900) }] });
  }
  push({ type: 'header', text: { type: 'plain_text', text: clip_(v.header, 150), emoji: true } });
  if (v.roles) section(v.roles);
  context(v.meta);
  if (v.fields.length) {
    push({ type: 'section', fields: v.fields.map(function (f) {
      return { type: 'mrkdwn', text: clip_('*' + f.label + '*\n' + f.value, 1990) };
    }) });
  }
  if (v.lines.length) section(v.lines.join('\n'));
  if (v.approval.length) section(v.approval.join('\n'));
  if (v.links.length) push(linkBlock_(v.links));
  if (v.warn.length) context(v.warn.join('　'));
  if (v.dateLine) context(v.dateLine);
  context(v.next);
  return blocks;
}

/* 投稿まるごと（本文1行＋色つきカード）。chat.postMessage / chat.update にそのまま渡す。
 * color は決済前＝オレンジ／決済完了＝緑（attachments[].color）。
 * blocks は attachments の中に入れる（Slack で縦帯を出す唯一の方法）。 */
function buildMessage_(p, est, files, steps, sub) {
  var v = null, blocks = [], fallback = '', errBlocks = '';
  try { v = slackCard_(p, est, files, steps, sub); } catch (eCard) { v = null; }
  try { blocks = buildBlocks_(p, est, files, steps, sub); }
  catch (errB) { blocks = []; errBlocks = errMsg_(errB); Logger.log('blocks failed: ' + errBlocks); }
  try { fallback = buildComment_(p, est, files, steps, sub); } catch (errC) { fallback = ''; }
  var text = (v && v.textLine) ? v.textLine : fallback.split('\n')[0];
  var attachments = [];
  if (blocks.length && v && v.state) {
    attachments = [{ color: v.state.color, fallback: clip_(fallback, 2900), blocks: blocks }];
  }
  /* 色つきにするときは attachments だけを送る（blocks と attachments を両方送ると
   * 環境によってカードが2回出るため。blocks は attachments が作れないときの控え）。 */
  return { text: text, blocks: attachments.length ? [] : blocks, attachments: attachments,
           fallback: fallback, card: v, error: errBlocks, allBlocks: blocks };
}

/* '2026-12-05' → '12/05'（未入力は '—'） */
function md_(v) {
  var s = String(v || '');
  var m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
  if (!m) return '—';
  return ('0' + Number(m[2])).slice(-2) + '/' + ('0' + Number(m[3])).slice(-2);
}

function groupNum_(n) {
  var s = String(n).split('.');
  s[0] = s[0].replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  return s.join('.');
}

function fmtMan_(v) {
  var n = CalcCore.round1(CalcCore.num(v));
  return groupNum_(n === Math.floor(n) ? String(Math.round(n)) : n.toFixed(1));
}

/* 金額（万円）は入っていないときだけ「—」にする（0円と未入力を区別） */
function manOrDash_(v) {
  if (v === '' || v === null || v === undefined) return '—';
  return fmtMan_(v) + '万円';
}

/* ============================================================ Slack
 */
function prop_(name) {
  return PropertiesService.getScriptProperties().getProperty(name);
}

function slackApi_(method, payloadObj) {
  var token = prop_('SLACK_BOT_TOKEN');
  if (!token) return { ok: false, error: 'SLACK_BOT_TOKEN が未設定です' };
  var res = UrlFetchApp.fetch('https://slack.com/api/' + method, {
    method: 'post',
    contentType: 'application/json; charset=utf-8',
    headers: { Authorization: 'Bearer ' + token },
    payload: JSON.stringify(payloadObj || {}),
    muteHttpExceptions: true
  });
  var d = {};
  try { d = JSON.parse(res.getContentText() || '{}'); } catch (e) { d = {}; }
  if (!d.ok) d.httpStatus = res.getResponseCode();
  return d;
}

function firstTs_(body) {
  try {
    var f = (body.files || [])[0] || {};
    var sh = f.shares || {};
    var pub = sh.public || sh.private || {};
    for (var k in pub) { if (pub[k] && pub[k][0] && pub[k][0].ts) return pub[k][0].ts; }
  } catch (e) {}
  return '';
}

function postToChannel_(text, files, blocks, attachments) {
  var token = prop_('SLACK_BOT_TOKEN');
  if (!token) throw new Error('SLACK_BOT_TOKEN が未設定です（メニュー「🔑 Slackトークンを登録」）');

  /* Block Kit（見た目）で投稿する場合。
   * files.completeUploadExternal は initial_comment（テキスト）しか受け付けず、
   * Block Kit のメッセージにファイルを直接添付できない。そこで生成物は同じ投稿のスレッドへ添付し、
   * 本文には「📄 銀行用PDFを開く」のリンクを出す（スレッドを開かなくても1タップで開ける）。
   * v11.10：カードは attachments[{color, blocks}] で出す（左側の縦帯が決済前＝オレンジ／決済完了＝緑）。
   *   この場合の text は投稿の上に1行だけ出るので、buildMessage_ の `🟠 決済前｜No.406 ◯◯ 様｜…` を渡す。 */
  if ((blocks && blocks.length) || (attachments && attachments.length)) {
    var payload = {
      channel: CONFIG.SLACK_CHANNEL_ID, text: text,
      unfurl_links: false, unfurl_media: false
    };
    if (blocks && blocks.length) payload.blocks = blocks;
    if (attachments && attachments.length) payload.attachments = attachments;
    var d = slackApi_('chat.postMessage', payload);
    if (!d.ok) throw new Error('Slack投稿に失敗: ' + d.error);
    var ts0 = d.ts || '';
    var note = '';
    if (files && files.length) {
      if (!ts0) {
        note = 'ファイルを添付できませんでした（投稿の ts が取れません。再実行してください）';
      } else {
        try {
          postFilesToThread_(files, CONFIG.SLACK_CHANNEL_ID, ts0, '📄 銀行提出用 Excel／PDF');
        } catch (errThread) {
          Logger.log('thread attach failed: ' + errMsg_(errThread));
          /* 添付が消えないよう、チャンネルへファイル単体で投稿する（本文は上のカード） */
          try {
            attachFilesToChannel_(files, '📄 銀行提出用 Excel／PDF（上の投稿のファイル）');
            note = 'ファイルはスレッドに添付できなかったため、チャンネルに単体で投稿しました（' + errMsg_(errThread) + '）';
          } catch (errCh) {
            note = 'ファイルの添付に失敗しました（' + errMsg_(errThread) + '／' + errMsg_(errCh) + '）';
          }
        }
      }
    }
    return { ok: true, ts: ts0, fileNote: note };
  }

  if (!files || !files.length) {
    var d0 = slackApi_('chat.postMessage', { channel: CONFIG.SLACK_CHANNEL_ID, text: text, unfurl_links: false });
    if (!d0.ok) throw new Error('Slack投稿に失敗: ' + d0.error);
    return { ok: true, ts: d0.ts || '' };
  }

  var metas = uploadFilesToSlack_(files);

  var doneRes = UrlFetchApp.fetch('https://slack.com/api/files.completeUploadExternal', {
    method: 'post',
    contentType: 'application/json; charset=utf-8',
    headers: { Authorization: 'Bearer ' + token },
    payload: JSON.stringify({ files: metas, channel_id: CONFIG.SLACK_CHANNEL_ID, initial_comment: text }),
    muteHttpExceptions: true
  });
  var done = {};
  try { done = JSON.parse(doneRes.getContentText() || '{}'); } catch (e2) { done = {}; }
  if (!done.ok) throw new Error('completeUploadExternal: ' + (done.error || ('HTTP ' + doneRes.getResponseCode())));
  /* 実運用では completeUploadExternal の応答に shares（ts）が含まれないことがある。
   * その場合だけ #17 の履歴から、いま投稿したファイルの ID でメッセージを特定して ts を拾う。
   * （ts が空だと編集時に chat.update できず、同じ投稿を更新できない）
   * 本文一致で拾うと、投稿直後で履歴にまだ出ていない時に別の投稿を掴む恐れがあるため、
   * 必ず今回アップロードした file_id が付いたメッセージだけを対象にする。 */
  var ts = firstTs_(done) || latestPostedTs_(metas.map(function (m) { return m.id; }));
  return { ok: true, ts: ts };
}

/* ファイルだけをチャンネルへ投稿する（Block Kit の投稿にスレッド添付できなかったときの保険） */
function attachFilesToChannel_(files, note) {
  var token = prop_('SLACK_BOT_TOKEN');
  if (!token) throw new Error('SLACK_BOT_TOKEN が未設定です');
  var metas = uploadFilesToSlack_(files);
  var res = UrlFetchApp.fetch('https://slack.com/api/files.completeUploadExternal', {
    method: 'post',
    contentType: 'application/json; charset=utf-8',
    headers: { Authorization: 'Bearer ' + token },
    payload: JSON.stringify({ files: metas, channel_id: CONFIG.SLACK_CHANNEL_ID, initial_comment: note || '' }),
    muteHttpExceptions: true
  });
  var done = {};
  try { done = JSON.parse(res.getContentText() || '{}'); } catch (e) { done = {}; }
  if (!done.ok) throw new Error('completeUploadExternal(channel): ' + (done.error || ('HTTP ' + res.getResponseCode())));
  return { ok: true, ts: firstTs_(done) };
}

/* 直前に投稿したメッセージの ts を、アップロードした file_id から特定する（最大4回・約1.2秒間隔） */
function latestPostedTs_(fileIds) {
  var ids = {};
  (fileIds || []).forEach(function (id) { if (id) ids[String(id)] = true; });
  if (!Object.keys(ids).length) return '';
  for (var attempt = 0; attempt < 4; attempt++) {
    var d = slackApi_('conversations.history', { channel: CONFIG.SLACK_CHANNEL_ID, limit: 10 });
    if (d && d.ok) {
      var msgs = d.messages || [];
      for (var i = 0; i < msgs.length; i++) {
        var fs = (msgs[i] || {}).files || [];
        for (var j = 0; j < fs.length; j++) {
          if (fs[j] && ids[String(fs[j].id)]) return msgs[i].ts || '';
        }
      }
    }
    if (attempt < 3) {
      try { Utilities.sleep(1200); } catch (eSleep) {}
    }
  }
  return '';
}

/* Slackへのファイルアップロード（files.getUploadURLExternal → 本体PUT） */
function uploadFilesToSlack_(files) {
  var token = prop_('SLACK_BOT_TOKEN');
  if (!token) throw new Error('SLACK_BOT_TOKEN が未設定です（メニュー「🔑 Slackトークンを登録」）');
  var metas = [];
  (files || []).forEach(function (f) {
    var bytes = DriveApp.getFileById(f.id).getBlob().getBytes();
    var res = UrlFetchApp.fetch('https://slack.com/api/files.getUploadURLExternal', {
      method: 'post',
      contentType: 'application/x-www-form-urlencoded',
      headers: { Authorization: 'Bearer ' + token },
      payload: 'filename=' + encodeURIComponent(f.name) + '&length=' + bytes.length,
      muteHttpExceptions: true
    });
    var init = {};
    try { init = JSON.parse(res.getContentText() || '{}'); } catch (e) { init = {}; }
    if (!init.ok) throw new Error('getUploadURLExternal: ' + (init.error || 'failed'));
    UrlFetchApp.fetch(init.upload_url, {
      method: 'post', contentType: 'application/octet-stream', payload: bytes, muteHttpExceptions: true
    });
    metas.push({ id: init.file_id, title: f.name });
  });
  return metas;
}

/* 編集後の再送信：元の投稿の本文を最新内容へ書き換える（新しい投稿は増やさない） */
function updateChannelMessage_(channel, ts, text, blocks, attachments) {
  if (!channel || !ts) throw new Error('更新する投稿（channel/ts）がありません');
  var body = { channel: channel, ts: ts, text: text, unfurl_links: false, unfurl_media: false };
  if (blocks && blocks.length) body.blocks = blocks;
  if (attachments && attachments.length) body.attachments = attachments;
  var d = slackApi_('chat.update', body);
  if (!d.ok) throw new Error('Slack更新に失敗: ' + (d.error || 'unknown'));
  return d;
}

/* 編集で作り直したExcel／PDFは、元の投稿のスレッドに添付する */
function postFilesToThread_(files, channel, threadTs, note) {
  if (!files || !files.length) return { ok: true, ts: '' };
  var token = prop_('SLACK_BOT_TOKEN');
  if (!token) throw new Error('SLACK_BOT_TOKEN が未設定です（メニュー「🔑 Slackトークンを登録」）');
  var metas = uploadFilesToSlack_(files);
  var ch = channel || CONFIG.SLACK_CHANNEL_ID;
  var res = UrlFetchApp.fetch('https://slack.com/api/files.completeUploadExternal', {
    method: 'post',
    contentType: 'application/json; charset=utf-8',
    headers: { Authorization: 'Bearer ' + token },
    payload: JSON.stringify({ files: metas, channel_id: ch, thread_ts: threadTs, initial_comment: note || '' }),
    muteHttpExceptions: true
  });
  var done = {};
  try { done = JSON.parse(res.getContentText() || '{}'); } catch (e) { done = {}; }
  if (!done.ok) throw new Error('completeUploadExternal(thread): ' + (done.error || ('HTTP ' + res.getResponseCode())));
  return { ok: true, ts: firstTs_(done) };
}

/** 指定チャンネルのメッセージをBot権限で削除（投稿者がBotのものだけ消せる） */
function deleteSlackMessages_(tsList, channel) {
  var ch = channel || CONFIG.SLACK_CHANNEL_ID;
  var out = [];
  (tsList || []).forEach(function (ts) {
    var d = slackApi_('chat.delete', { channel: ch, ts: ts });
    out.push(ch + ' ' + ts + ' : ' + (d.ok ? '削除' : ('失敗: ' + (d.error || 'unknown'))));
  });
  return out.join(' / ');
}

/* ============================================================ v11.10 入れ替え（1案件＝最新1本）
 * 同じ editId の投稿が #17 に複数残ると「どれが最新か」が分からなくなる。
 *  ・chat.update した投稿（keepTs）以外で、本文・blocks・attachments にこの editId を含む投稿を探し、
 *    返信が付いていないもの（reply_count === 0）だけ削除する。
 *  ・返信（社長承認カード・人のコメント・ファイル）が付いている投稿は消さない
 *    （Slack は親を消すと返信も消えるため）。
 */
function cleanupDuplicatePosts_(editId, keepTs, channel) {
  var ch = channel || CONFIG.SLACK_CHANNEL_ID;
  var out = { ok: true, deleted: [], kept: [], scanned: 0, error: '' };
  var id = String(editId || '');
  if (!id) return out;
  var d = slackApi_('conversations.history', { channel: ch, limit: 200 });
  if (!d.ok) { out.ok = false; out.error = d.error || 'history_failed'; return out; }
  var key = 'edit=' + id;
  var del = [];
  (d.messages || []).forEach(function (m) {
    if (!m || !m.ts || String(m.ts) === String(keepTs)) return;
    out.scanned++;
    var hay = String(m.text || '');
    if (hay.indexOf(key) < 0 && m.blocks) { try { hay += JSON.stringify(m.blocks); } catch (e1) {} }
    if (hay.indexOf(key) < 0 && m.attachments) { try { hay += JSON.stringify(m.attachments); } catch (e2) {} }
    if (hay.indexOf(key) < 0) return;
    if (Number(m.reply_count || 0) > 0) { out.kept.push(m.ts); return; }
    del.push(m.ts);
  });
  del.forEach(function (ts) {
    var r = slackApi_('chat.delete', { channel: ch, ts: ts });
    if (r.ok) out.deleted.push(ts); else { out.kept.push(ts); out.error = r.error || ''; }
  });
  return out;
}

/* ============================================================ v11.10 既存カードの差し替え
 * すでに #17 に並んでいる投稿を、新デザイン（色分け・要点表）へ chat.update で差し替える。
 * スレッド（ファイル・社長承認カード・人のコメント）はそのまま残る（chat.update は本文だけを変える）。
 * エディタから引数なしで実行できるよう、既定の対象は下の REBUILD_EDIT_IDS（2026-12-11 の直近2件）。
 * 引数に editId の配列を渡せばその案件だけ差し替える。
 */
var REBUILD_EDIT_IDS = [
  'ee211548508945088bcac1e9761f8a67',  /* No.406 石川 英 様（12/10 19:30 投稿） */
  '0a2e856e99914ff9990101f06be41616'   /* No.388 岡 潤佑 様（12/10 19:17 更新・決済完了） */
];

function rebuildRecentCards(editIds) {
  var ids = editIds;
  if (typeof ids === 'string') ids = ids.split(/[,、\s]+/).filter(function (x) { return !!x; });
  if (!ids || !ids.length) ids = REBUILD_EDIT_IDS;
  var out = [];
  (ids || []).forEach(function (id) {
    var f = null;
    try { f = historyFind_(id); } catch (e) { f = null; }
    if (!f) { out.push(id + ' : 送信履歴に無し'); return; }
    var r = f.record;
    if (!r.ts) { out.push(id + ' : Slack ts が空'); return; }
    var res = refreshParentCard_(r, approvalText_(id));
    out.push(id + ' : ' + (res.ok ? ('更新OK ts=' + res.ts) : ('更新できず（' + (res.reason || '') + '）')));
  });
  var s = out.join(' / ');
  Logger.log(s);
  return s;
}

function ensureBotInChannel_(channel) {
  var ch = String(channel || CONFIG.SLACK_CHANNEL_ID).trim();
  var info = slackApi_('conversations.info', { channel: ch });
  if (info.ok && info.channel && info.channel.is_member) return 'Botは既に ' + ch + ' のメンバーです';
  var join = slackApi_('conversations.join', { channel: ch });
  if (join.ok) return 'Botが ' + ch + ' に参加しました';
  return 'Bot参加に失敗: ' + (join.error || info.error || 'unknown');
}

/* ============================================================ ボタン投稿（#17 最下部）
 */
function webAppUrl_() {
  return workspaceUrl_(prop_('WEBAPP_URL') || ScriptApp.getService().getUrl() || '');
}

/* Google Workspace ドメイン配下では、WebアプリのURLが
 *   https://script.google.com/macros/s/<deployId>/exec
 * の形だと「ページが見つかりません／ファイルを開くことができません」になる。
 * 社内ドメイン形式（/a/macros/<domain>/s/<deployId>/exec）に正規化する。 */
function workspaceUrl_(url) {
  var u = String(url || '');
  if (!u) return '';
  if (u.indexOf('/a/macros/') >= 0) return u;
  var marker = '/macros/s/';
  var p = u.indexOf(marker);
  if (p < 0) return u;
  var rest = u.slice(p + marker.length);
  var id = rest.split('/')[0].split('?')[0];
  if (!id) return u;
  /* ドメインは CONFIG 固定（Session を使うと権限スコープが増え、再承認が必要になるため使わない） */
  var domain = String(CONFIG.WEBAPP_DOMAIN || '');
  if (!domain || domain === 'gmail.com' || domain === 'googlemail.com') return u;
  return 'https://script.google.com/a/macros/' + domain + '/s/' + id + '/exec';
}

function postFormButtonCore_() {
  var token = prop_('SLACK_BOT_TOKEN');
  if (!token) return { ok: false, message: 'SLACK_BOT_TOKEN が未設定です' };
  var base = webAppUrl_();
  if (!base) return { ok: false, message: 'WEBAPP_URL が未設定です（Webアプリのデプロイ後に設定）' };
  var url = base + (base.indexOf('?') >= 0 ? '&' : '?') + 'p=form';
  var blocks = [
    { type: 'header', text: { type: 'plain_text', text: '📝 資金計画書（概算）', emoji: true } },
    { type: 'section',
      text: { type: 'mrkdwn',
        text: '📝 *資金計画書をつくる（物件仕入れ時は入力必須）*\nスマホから入力すると、①銀行提出用Excel／PDF がこのチャンネルに届き、②社内用の事前資金確認・歩合は同じ投稿にまとまります。' },
      accessory: {
        type: 'button', style: 'primary', action_id: 'open_shikin_form', url: url,
        text: { type: 'plain_text', text: '📝 資金計画書をつくる', emoji: true } } },
    { type: 'context', elements: [{ type: 'mrkdwn',
      text: '入力は「01 物件・お客様」「02 諸費用」「03 資金計画」＋仕入れ時は「04 事前資金確認」。銀行提出用に社内項目は出ません。' }] }
  ];
  var res = UrlFetchApp.fetch('https://slack.com/api/chat.postMessage', {
    method: 'post',
    contentType: 'application/json; charset=utf-8',
    headers: { Authorization: 'Bearer ' + token },
    payload: JSON.stringify({
      channel: CONFIG.SLACK_CHANNEL_ID,
      text: '📝 資金計画書をつくる（物件仕入れ時は入力必須）\n' + url,
      blocks: blocks,
      unfurl_links: false,
      unfurl_media: false
    }),
    muteHttpExceptions: true
  });
  var d = {};
  try { d = JSON.parse(res.getContentText() || '{}'); } catch (e) { d = {}; }
  if (!d.ok) return { ok: false, message: String(d.error || ('HTTP ' + res.getResponseCode())) };
  return { ok: true, message: CONFIG.CHANNEL_LABEL + ' にボタンを投稿しました', ts: d.ts || '', url: url };
}

/* ============================================================ ボタンを #17 の最下部に保つ
 * #17 は資金計画書の投稿が積み上がる。ボタンが上に埋もれると押されないため、
 *   ① 送信のたびに古いボタンを消して一番下へ出し直す
 *   ② 10分おきのトリガー（ensureButtonAtBottom）で、誰かの投稿で下にずれても戻す
 * を両方入れる。失敗しても送信・投稿は止めない。
 */
function isButtonMessage_(m) {
  if (!m) return false;
  if (String(m.text || '').indexOf('資金計画書をつくる') >= 0) return true;
  var blocks = m.blocks || [];
  for (var i = 0; i < blocks.length; i++) {
    var acc = blocks[i] && blocks[i].accessory;
    if (acc && acc.action_id === 'open_shikin_form') return true;
  }
  return false;
}

/* チャンネルの直近メッセージからボタン投稿の ts を集める */
function findButtonMessages_(limit) {
  var d = slackApi_('conversations.history', { channel: CONFIG.SLACK_CHANNEL_ID, limit: limit || 200 });
  if (!d.ok) throw new Error('conversations.history: ' + (d.error || 'unknown'));
  var out = [];
  (d.messages || []).forEach(function (m) { if (isButtonMessage_(m)) out.push(m.ts); });
  return out;
}

/* 最新がボタンでなければ、古いボタンを削除して一番下に投稿し直す */
function repostButtonAtBottom_() {
  var ch = CONFIG.SLACK_CHANNEL_ID;
  var d = slackApi_('conversations.history', { channel: ch, limit: 200 });
  if (!d.ok) return { ok: false, moved: false, message: '#17 の履歴を取得できません（' + (d.error || 'unknown') + '）' };
  var msgs = d.messages || [];
  if (msgs.length && isButtonMessage_(msgs[0])) {
    return { ok: true, moved: false, message: '最新の投稿がボタンなのでそのままです' };
  }
  var old = msgs.filter(isButtonMessage_).map(function (m) { return m.ts; });
  var deleted = old.length ? deleteSlackMessages_(old, ch) : '';
  var posted = postFormButtonCore_();
  return { ok: !!posted.ok, moved: true, deleted: deleted, ts: posted.ts || '',
           message: (posted.ok ? 'ボタンを一番下に投稿し直しました' : ('ボタン投稿に失敗: ' + posted.message)) +
             (old.length ? '（古いボタン ' + old.length + '件を削除）' : '') };
}

/* 10分おきの時間主導トリガー用：最新がボタンでなければ一番下へ戻す（普段は何もしない） */
function ensureButtonAtBottom() {
  var ch = CONFIG.SLACK_CHANNEL_ID;
  var d = slackApi_('conversations.history', { channel: ch, limit: 30 });
  if (!d.ok) {
    var fail = { ok: false, moved: false, message: '#17 の履歴を取得できません（' + (d.error || 'unknown') + '）' };
    Logger.log('ensureButtonAtBottom: ' + fail.message);
    return fail;
  }
  var msgs = d.messages || [];
  if (msgs.length && isButtonMessage_(msgs[0])) return { ok: true, moved: false, message: '最下部はボタンです' };
  var r = repostButtonAtBottom_();
  Logger.log('ensureButtonAtBottom: ' + JSON.stringify(r));
  return r;
}

/* 10分おきのトリガーを1回だけ作る（本番反映の承認後に実行する） */
function installButtonTrigger() {
  var exists = ScriptApp.getProjectTriggers().some(function (t) {
    return t.getHandlerFunction() === 'ensureButtonAtBottom';
  });
  if (exists) return { ok: true, message: '10分おきのトリガーは既にあります' };
  ScriptApp.newTrigger('ensureButtonAtBottom').timeBased().everyMinutes(10).create();
  return { ok: true, message: 'ensureButtonAtBottom の10分おきトリガーを作成しました' };
}

/* ============================================================ Drive／PDF ユーティリティ
 */
function folder_() {
  var it = DriveApp.getFoldersByName(CONFIG.DRIVE_FOLDER);
  return it.hasNext() ? it.next() : DriveApp.createFolder(CONFIG.DRIVE_FOLDER);
}

function ss_() {
  return SpreadsheetApp.openById(CONFIG.SPREADSHEET_ID);
}

function fileName_(p, kind) {
  var d = p.createdDate ? String(p.createdDate).replace(/-/g, '') : Utilities.formatDate(new Date(), CONFIG.TZ, 'yyyyMMdd');
  return d + '_' + (p.caseNo ? p.caseNo + '_' : '') + (p.customer || '案件') + '_' + kind;
}

function exportPdf_(spreadsheetId, sheetId, name) {
  /* A4縦1ページ。印刷範囲は原本の _Print_Area（A1:AM57）で、参考表AQ〜BLと区切り列AO・APは複製時に非表示。 */
  var url = 'https://docs.google.com/spreadsheets/d/' + spreadsheetId + '/export?format=pdf'
    + '&size=A4&portrait=true&scale=4&range=A1%3AAM57&gridlines=false&printtitle=false&sheetnames=false&pagenum=false'
    + '&gid=' + sheetId;
  var res = UrlFetchApp.fetch(url, {
    headers: { Authorization: 'Bearer ' + ScriptApp.getOAuthToken() },
    muteHttpExceptions: true
  });
  if (res.getResponseCode() !== 200) throw new Error('PDF書き出しに失敗: ' + res.getResponseCode());
  return res.getBlob().setName(name + '.pdf');
}

function exportXlsx_(spreadsheetId, name) {
  var url = 'https://docs.google.com/spreadsheets/d/' + spreadsheetId + '/export?format=xlsx';
  var res = UrlFetchApp.fetch(url, {
    headers: { Authorization: 'Bearer ' + ScriptApp.getOAuthToken() },
    muteHttpExceptions: true
  });
  if (res.getResponseCode() !== 200) throw new Error('Excel書き出しに失敗: ' + res.getResponseCode());
  return res.getBlob().setName(name + '.xlsx');
}

function saveToFolder_(blob, name) {
  var f = folder_().createFile(blob.setName(name));
  return { id: f.getId(), name: name, url: f.getUrl() };
}

/* ============================================================ メニュー・設定・診断
 */
function onOpen() {
  SpreadsheetApp.getUi()
    .createMenu('📊 資金計画書')
    .addItem('📝 入力フォームを開く（スマホ用）', 'openFormPage')
    .addItem('🔗 Slackに「資金計画書をつくる」ボタンを投稿', 'postFormButtonToSlack')
    .addSeparator()
    .addItem('✅ 設定チェック', 'checkSetupAlert')
    .addItem('🔑 Slackトークンを登録', 'setSlackToken')
    .addToUi();
}

function openFormPage() {
  var url = webAppUrl_() + (webAppUrl_().indexOf('?') >= 0 ? '&' : '?') + 'p=form';
  SpreadsheetApp.getUi().alert('入力フォーム', url +
    '\n\nスマホに送る場合はこのURLをSlackのボタンからどうぞ。', SpreadsheetApp.getUi().ButtonSet.OK);
}

function postFormButtonToSlack() {
  var r = postFormButtonCore_();
  SpreadsheetApp.getUi().alert(r.ok ? '投稿しました' : ('投稿できませんでした: ' + r.message),
    r.message + (r.ts ? '\n\nメッセージ ts: ' + r.ts : ''), SpreadsheetApp.getUi().ButtonSet.OK);
}

function checkSetupAlert() {
  SpreadsheetApp.getUi().alert('設定チェック', setupCheck(), SpreadsheetApp.getUi().ButtonSet.OK);
}

function setSlackToken() {
  var ui = SpreadsheetApp.getUi();
  var r = ui.prompt('Slack Bot Token', 'SLACK_BOT_TOKEN（xoxb-…）を貼り付けてください', ui.ButtonSet.OK_CANCEL);
  if (r.getSelectedButton() !== ui.Button.OK) return;
  var t = String(r.getResponseText() || '').trim();
  if (!/^xoxb-/.test(t)) { ui.alert('xoxb- で始まるトークンを入れてください'); return; }
  PropertiesService.getScriptProperties().setProperty('SLACK_BOT_TOKEN', t);
  ui.alert('登録しました（' + t.length + '文字）');
}

function setupCheck() {
  var out = [];
  var ss = ss_();
  out.push('シート: ' + ss.getName());
  out.push('「' + CONFIG.INTERNAL_SHEET + '」タブ: ' + (ss.getSheetByName(CONFIG.INTERNAL_SHEET) ? 'あり' : 'なし（初回送信時に自動作成）'));
  out.push('「' + CONFIG.APPROVAL_SHEET + '」タブ: ' + (ss.getSheetByName(CONFIG.APPROVAL_SHEET) ? 'あり' : 'なし（初回の承認カード投稿時に自動作成）'));
  if (CONFIG.BANK_TEMPLATE_ID) {
    var t = null;
    try { t = DriveApp.getFileById(CONFIG.BANK_TEMPLATE_ID); } catch (e) { t = null; }
    out.push('銀行テンプレート: ' + (t ? ('あり（' + t.getName() + '）') : 'IDはあるが開けません'));
  } else {
    out.push('銀行テンプレート: 未設定');
  }
  out.push('SLACK_BOT_TOKEN: ' + (prop_('SLACK_BOT_TOKEN') ? 'あり' : 'なし'));
  out.push('SLACK_SIGNING_SECRET: ' + (prop_('SLACK_SIGNING_SECRET') ? 'あり' : 'なし（未設定のときは署名検証をスキップ）'));
  out.push('社長（承認できる人）: ' + CONFIG.CHIEF_NAME + '（' + CONFIG.CHIEF_SLACK_ID + '）');
  out.push('WEBAPP_URL: ' + (webAppUrl_() || '未設定'));
  out.push('チャンネル: ' + CONFIG.CHANNEL_LABEL + '（' + CONFIG.SLACK_CHANNEL_ID + '）');
  var s = out.join('\n');
  Logger.log(s);
  return s;
}

/** エディタ／外部から1関数で呼ぶ窓口（結果はJSON文字列） */
function adminRun(action, arg) {
  var out;
  try {
    if (action === 'check') {
      out = { ok: true, message: setupCheck() };
    } else if (action === 'postButton') {
      out = postFormButtonCore_();
    } else if (action === 'deleteMsgs') {
      out = { ok: true, message: deleteSlackMessages_(JSON.parse(arg || '[]')) };
    } else if (action === 'joinChannel') {
      out = { ok: true, message: ensureBotInChannel_() };
    } else if (action === 'setWebAppUrl') {
      var u = String(arg || '').trim();
      if (!/\/exec$/.test(u)) { out = { ok: false, message: '/exec で終わるURLを指定してください' }; }
      else { PropertiesService.getScriptProperties().setProperty('WEBAPP_URL', u); out = { ok: true, message: 'WEBAPP_URL を設定しました', url: u }; }
    } else if (action === 'ensureButton') {
      out = ensureButtonAtBottom();
    } else if (action === 'installButtonTrigger') {
      out = installButtonTrigger();
    } else if (action === 'formUrl') {
      out = { ok: true, message: '入力フォームのURL', url: formUrl_(String(arg || '').trim()) };
    } else if (action === 'setTokenFromDrive') {
      var txt = DriveApp.getFileById(String(arg)).getBlob().getDataAsString().trim();
      if (!/^xoxb-/.test(txt)) { out = { ok: false, message: 'トークンの形式が違います' }; }
      else {
        PropertiesService.getScriptProperties().setProperty('SLACK_BOT_TOKEN', txt);
        out = { ok: true, message: 'SLACK_BOT_TOKEN を設定しました（' + txt.length + '文字）' };
      }
    } else {
      out = { ok: false, message: '不明な操作です: ' + action };
    }
  } catch (e) {
    Logger.log('adminRun error: ' + e);
    out = { ok: false, message: String(e.message || e) };
  }
  return JSON.stringify(out);
}

/* ============================================================ 社長承認ボタン（#17 スレッド）
 * 資金計画書を #17 に投稿したら、その投稿のスレッドに社長（U09ESD7T79V）へのメンション付き承認カードを出す。
 * 押した瞬間に chat.update でカードを「承認済み」へ、スレッドに1行、社長承認シートに状態を記録する。
 * ・ボタンは section + accessory（actions ブロックは環境によって約20秒で自動削除されるため使わない）
 * ・送信モードが「銀行用だけ」のときは出さない（社内用の承認のため）
 * ============================================================ */
var APPROVAL_HEADERS = ['提出ID', '顧客No', 'お客様名', '物件', '総必要資金(万円)', '想定粗利(万円)',
  '歩合原資(万円)', 'CB(万円)', '状態', '操作者', '操作日時', 'メッセージts', 'メモ'];

function approvalSheet_() {
  var ss = ss_();
  var sh = ss.getSheetByName(CONFIG.APPROVAL_SHEET);
  if (!sh) sh = ss.insertSheet(CONFIG.APPROVAL_SHEET);
  if (sh.getLastRow() === 0) {
    sh.getRange(1, 1, 1, APPROVAL_HEADERS.length).setValues([APPROVAL_HEADERS]).setFontWeight('bold');
    sh.setFrozenRows(1);
  } else if (!sh.getRange(1, APPROVAL_HEADERS.length).getValue()) {
    /* 2026-12-09 追加の13列目（メモ）。既存シートにも見出しだけ足す（既存の値は触らない） */
    sh.getRange(1, APPROVAL_HEADERS.length).setValue(APPROVAL_HEADERS[APPROVAL_HEADERS.length - 1]);
  }
  return sh;
}

/* 提出ID（＋カードts）で1行を探す。cardTs を省略すると同じ提出IDの最新行。 */
function approvalFind_(editId, cardTs) {
  var id = String(editId || '');
  if (!id) return null;
  var sh = approvalSheet_();
  var last = sh.getLastRow();
  if (last < 2) return null;
  var vals = sh.getRange(2, 1, last - 1, APPROVAL_HEADERS.length).getValues();
  var ts = String(cardTs || '');
  for (var i = vals.length - 1; i >= 0; i--) {
    if (String(vals[i][0] || '') !== id) continue;
    if (ts && String(vals[i][11] || '') !== ts) continue;
    return { row: i + 2, values: vals[i], state: String(vals[i][8] || '') };
  }
  return null;
}

/* 同じ提出ID・同じカードtsの行があれば更新、無ければ追記（二重の行を作らない）
 * カード投稿時のシート書込が失敗していた場合に備え、ts が空の同じ提出の行も拾って更新する。 */
function approvalUpsert_(rec) {
  var sh = approvalSheet_();
  var found = approvalFind_(rec[0], rec[11]);
  if (!found) {
    var loose = approvalFind_(rec[0], '');
    if (loose && !String(loose.values[11] || '')) found = loose;
  }
  if (found) {
    /* メッセージts（L列）は Slack の 16桁（1796814155.220989）を数値にされると精度が落ちる。
     * 行を書く前に L 列だけ「テキスト」にしておく（既存の値は変えない）。 */
    try { sh.getRange(found.row, 12).setNumberFormat('@'); } catch (eFmt) {}
    sh.getRange(found.row, 1, 1, rec.length).setValues([rec]);
    SpreadsheetApp.flush();
    return { ok: true, row: found.row, updated: true };
  }
  var at = sh.getLastRow() + 1;
  try { sh.getRange(at, 12).setNumberFormat('@'); } catch (eFmt2) {}
  sh.getRange(at, 1, 1, rec.length).setValues([rec]);
  SpreadsheetApp.flush();
  return { ok: true, row: at, updated: false };
}

/* カード・シートに載せる要約（顧客No・名前・物件・総必要資金・粗利・歩合原資・CB・決済日） */
function approvalSummary_(p, est) {
  var c = commissionOf_(p, est);
  var price = CalcCore.num(p.building) + CalcCore.num(p.land);
  return {
    caseNo: String(p.caseNo || ''),
    customer: personName_(p.customer),
    property: p.propertyName || (price ? ((p.propertyType ? p.propertyType + ' ' : '') + fmtMan_(price) + '万円') : '—'),
    grand: CalcCore.round1(est.totals.grand),
    gross: CalcCore.round1(c.gross),
    pool: CalcCore.round1(c.pool),
    cb: c.cbFixed ? CalcCore.round1(c.cb) : '',
    settle: String(p.settleDate || ''),
    rule: c.rule
  };
}

function approvalRow_(p, est, sub, cardTs) {
  var s = approvalSummary_(p, est);
  return [String((sub && sub.editId) || ''), s.caseNo, s.customer, s.property,
    s.grand, s.gross, s.pool, s.cb, '承認待ち', '', '', String(cardTs || ''), ''];
}

function approvalFallbackText_(p, est, sub) {
  var s = approvalSummary_(p, est);
  return '<@' + CONFIG.CHIEF_SLACK_ID + '> 社長、資金計画書の承認をお願いします（' +
    (s.caseNo ? s.caseNo + ' ' : '') + (s.customer ? s.customer + ' 様' : '—') + '）';
}

/* 承認ページのURL（2026-12-09 追加・#23 振込依頼と同じ「URLボタン→確認画面→POSTで実行」方式）
 *  GET で開いただけでは承認しない（Slack のリンクプレビュー展開・ボットの自動アクセスで誤承認しないため）。
 *  画面の「✅ この内容で社長承認する」「❌ 差し戻す」を押したときだけ settleApproval_ を POST する。
 */
function approvalUrl_(editId, act) {
  var base = webAppUrl_();
  if (!base) return '';
  var u = base + (base.indexOf('?') >= 0 ? '&' : '?') + 'p=approve';
  var id = String(editId || '');
  if (id) u += '&edit=' + encodeURIComponent(id);
  u += '&act=' + (String(act || '') === 'reject' ? 'reject' : 'approve');
  return u;
}

/* 承認カード・承認済みカードで共通の要約行（案件行・金額行・CB／決済行） */
function approvalSummaryLines_(s, sub) {
  s = s || {};
  return [
    b_((s.caseNo ? s.caseNo + ' ' : '') + (s.customer ? s.customer + ' 様' : '—')) +
      '｜' + (s.property || '—') + (sub && sub.isEdit ? '（修正' + sub.revision + '回目）' : ''),
    '💰 ' + b_('総必要資金 ' + fmtMan_(s.grand) + '万円') + '｜' +
      b_('想定粗利 ' + fmtMan_(s.gross) + '万円') + '｜歩合原資 ' + fmtMan_(s.pool) + '万円' +
      (s.rule === 'new' ? '（上限なし）' : ''),
    '🏷 CB ' + (s.cb === '' ? '未定' : fmtMan_(s.cb) + '万円') + '｜📅 決済 ' + md_(s.settle)
  ];
}

/* 承認カードの blocks（section + accessory の2ボタン。actions ブロックは使わない）
 * 2026-12-09：Slack Interactive（GAS の 302・署名ヘッダ制限で届かない）から、
 *   #23 と同じ URL ボタン（GitHub Pages の確認画面 → GAS API）へ変更した。
 *   旧 action_id（shikin_approve／shikin_reject）の受信処理は後方互換のため残している。
 */
function buildApprovalBlocks_(p, est, sub, threadTs) {
  var s = approvalSummary_(p, est);
  var editId = String((sub && sub.editId) || '');
  var lines = approvalSummaryLines_(s, sub);
  var head = '<@' + CONFIG.CHIEF_SLACK_ID + '> 社長、この資金計画書の承認をお願いします。\n' + lines[0];
  var money = lines[1] + '\n' + lines[2];
  var ctx = 'ボタンは確認画面が開きます（押しただけでは承認されません）｜社内用の承認です（お客様・銀行には出ません）';
  if (sub && sub.editUrl) ctx += '｜<' + sub.editUrl + '|内容を編集>';
  return [
    { type: 'section', text: { type: 'mrkdwn', text: head } },
    { type: 'section', text: { type: 'mrkdwn', text: money } },
    { type: 'section', text: { type: 'mrkdwn', text: '*✅ 承認する*' },
      accessory: { type: 'button', style: 'primary', action_id: 'shikin_approve_url',
        text: { type: 'plain_text', text: '✅ 承認する', emoji: true },
        url: approvalUrl_(editId, 'approve') } },
    { type: 'section', text: { type: 'mrkdwn', text: '*❌ 差し戻す*' },
      accessory: { type: 'button', style: 'danger', action_id: 'shikin_reject_url',
        text: { type: 'plain_text', text: '❌ 差し戻す', emoji: true },
        url: approvalUrl_(editId, 'reject') } },
    { type: 'context', elements: [{ type: 'mrkdwn', text: ctx }] }
  ];
}

/* 承認カードを案件投稿のスレッドに出す（失敗しても throw しない） */
function postApprovalCard_(channel, threadTs, p, est, sub) {
  try {
    var ch = channel || CONFIG.SLACK_CHANNEL_ID;
    if (!threadTs) throw new Error('スレッドの ts がありません');
    var d = slackApi_('chat.postMessage', {
      channel: ch, thread_ts: threadTs,
      text: approvalFallbackText_(p, est, sub),
      blocks: buildApprovalBlocks_(p, est, sub, threadTs),
      unfurl_links: false, unfurl_media: false
    });
    if (!d.ok) throw new Error('Slack承認カード投稿に失敗: ' + (d.error || 'unknown'));
    var cardTs = d.ts || '';
    var note = '';
    try {
      approvalUpsert_(approvalRow_(p, est, sub, cardTs));
    } catch (errSheet) {
      note = '／社長承認シートに記録できません（' + errMsg_(errSheet) + '）';
      Logger.log('approval sheet failed: ' + errMsg_(errSheet));
    }
    return { key: 'approval', label: '社長承認カード', ok: true, ts: cardTs, channel: ch,
      message: '社長への承認カードを投稿しました（ts: ' + cardTs + '）' + note };
  } catch (err) {
    Logger.log('approval card failed: ' + errMsg_(err));
    return { key: 'approval', label: '社長承認カード', ok: false, ts: '', message: errMsg_(err) };
  }
}

/* 承認済み／却下済みなら社内シート・#17本文の「事前承認待ち」を差し替えるための文言 */
function approvalText_(editId) {
  if (!editId) return '';
  try {
    var found = approvalFind_(editId, '');
    if (!found) return '';
    var st = found.state;
    if (st !== '承認' && st !== '却下') return '';
    var at = String(found.values[10] || '');
    var op = String(found.values[9] || CONFIG.CHIEF_NAME);
    return st === '承認' ? ('社長承認済み（' + at + ' ' + op + '）') : ('社長差し戻し（' + at + ' ' + op + '）');
  } catch (e) { return ''; }
}

/* ============================================================ URL方式の社長承認（確認画面 → GAS API）
 * 2026-12-09 追加。Slack の URL ボタンから GitHub Pages の確認画面を開き、
 * 画面のボタン（POST）でだけ承認・差し戻しを実行する。
 *   GET だけ（プレビュー展開・自動アクセス）では何も変えない。
 *   実行時は ①承認カード差し替え ②スレッドに1行 ③親カードの承認行 ④社長承認シート を一気通貫で行う。
 * ============================================================ */

/* 確認画面に出す1件分の情報（送信履歴＋計算＋承認状態）。無ければ null。 */
function approvalView_(editId) {
  var id = String(editId || '');
  if (!id) return null;
  var f = null;
  try { f = historyFind_(id); } catch (eHist) { f = null; }
  if (!f) return null;
  var r = f.record;
  var p = r.payload || {};
  var s = null;
  try { s = approvalSummary_(p, buildEstimate_(normalize_(p))); } catch (eEst) { s = null; }
  var staff = '';
  var comps = [];
  try {
    staff = personName_(p.staff) || personName_(p.commOwner);
    comps = companionsOf_(p, staff);
  } catch (eCom) { comps = []; }
  var row = null;
  try { row = approvalFind_(id, ''); } catch (eRow) { row = null; }
  var st = row ? String(row.values[8] || '') : '';
  return {
    editId: id,
    caseNo: s ? s.caseNo : String(r.caseNo || ''),
    customer: personName_(p.customer) || String(r.customer || ''),
    property: s ? s.property : '',
    grand: s ? s.grand : '',
    gross: s ? s.gross : '',
    pool: s ? s.pool : '',
    rule: s ? s.rule : '',
    cb: s ? s.cb : '',
    settle: String(p.settleDate || ''),
    staff: staff,
    companion: comps.join('・'),
    poster: personName_(p.poster),
    mode: outputModeOf_(p),
    status: (st === '承認' || st === '却下') ? st : '承認待ち',
    statusAt: row ? String(row.values[10] || '') : '',
    statusBy: row ? String(row.values[9] || '') : '',
    note: row ? String(row.values[12] || '') : '',
    editUrl: formUrl_(id),
    cardTs: row ? String(row.values[11] || '') : '',
    threadTs: String(r.ts || ''),
    revision: Number(r.revision || 0)
  };
}

/* 承認済み／差し戻し済みのカード（ボタンを外した形）。確認画面からの実行と旧ボタン受信で共用する。 */
function approvalSettledBlocks_(view, head) {
  var lines = [String(head || '')];
  if (view) {
    var s = { caseNo: view.caseNo, customer: view.customer, property: view.property,
              grand: view.grand, gross: view.gross, pool: view.pool, cb: view.cb, settle: view.settle,
              rule: view.rule };
    approvalSummaryLines_(s, { isEdit: Number(view.revision) > 0, revision: view.revision })
      .forEach(function (x) { lines.push(x); });
  }
  return [{ type: 'section', text: { type: 'mrkdwn', text: lines.join('\n') } }];
}

/* 親カード（#17 の案件投稿）の「⏳ 社長 事前承認待ち」行を差し替える。
 * Slack からメッセージを読み戻す権限（channels:history）が無いため、送信履歴の内容から
 * 同じカードを組み立て直して chat.update する（ts は変わらない）。
 * 「銀行用だけ」の送信には承認行が無いので何もしない。 */
function refreshParentCard_(record, approvalText) {
  if (!record || !record.ts) return { ok: false, skipped: true, reason: 'no_parent_ts' };
  var p = record.payload || {};
  if (outputModeOf_(p) === 'bank') return { ok: false, skipped: true, reason: 'bank_only' };
  try {
    var d = normalize_(p);
    var est = buildEstimate_(d);
    var files = record.files || [];
    var sub = { editId: record.editId, editUrl: formUrl_(record.editId),
                isEdit: Number(record.revision) > 0, revision: Number(record.revision) || 0,
                approvalText: String(approvalText || '') };
    var probe = slackCard_(d, est, files, null, {});
    if (!probe.approval || !probe.approval.length) {
      return { ok: false, skipped: true, reason: 'no_approval_row' };
    }
    var msg = buildMessage_(d, est, files, null, sub);
    var body = {
      channel: String(record.channel || CONFIG.SLACK_CHANNEL_ID),
      ts: String(record.ts), text: msg.text, unfurl_links: false, unfurl_media: false
    };
    if (msg.blocks.length) body.blocks = msg.blocks;
    if (msg.attachments.length) body.attachments = msg.attachments;
    var res = slackApi_('chat.update', body);
    if (!res.ok) {
      Logger.log('parent card update failed: ' + (res.error || 'unknown'));
      return { ok: false, reason: String(res.error || 'slack_error') };
    }
    return { ok: true, ts: String(record.ts) };
  } catch (err) {
    Logger.log('parent card update error: ' + errMsg_(err));
    return { ok: false, reason: errMsg_(err) };
  }
}

/* 確認画面からの承認・差し戻し（doPost action: settleApproval）。
 * args = { editId, act: 'approve'|'reject', note }。GET では呼ばない。
 * 同時押し（別タブ・二度押し）で二重に書かないようスクリプトロックで直列化する。
 * LockService が無い環境（テスト）ではロックなしで動く。 */
function settleApproval_(args) {
  var lock = null;
  try { lock = LockService.getScriptLock(); if (lock) lock.waitLock(10000); } catch (eLock) { lock = null; }
  try {
    return settleApprovalCore_(args);
  } finally {
    if (lock) { try { lock.releaseLock(); } catch (eRel) {} }
  }
}

function settleApprovalCore_(args) {
  var a = args || {};
  var editId = String(a.editId || '');
  var act = String(a.act || '').toLowerCase();
  if (!editId || (act !== 'approve' && act !== 'reject')) {
    return { ok: false, code: 'bad_request', message: 'editId と act（approve／reject）が必要です' };
  }
  var note = String(a.note || '').replace(/\s+/g, ' ').trim().slice(0, 200);
  var approved = act === 'approve';

  var f = null;
  try { f = historyFind_(editId); } catch (eHist) { f = null; }
  if (!f) {
    return { ok: false, code: 'not_found', message: 'この資金計画書は見つかりません（削除された可能性があります）' };
  }
  var record = f.record;

  /* ② 二重押し防止：すでに決まっていれば状態を変えない */
  var row = null;
  try { row = approvalFind_(editId, ''); } catch (eFind) { row = null; }
  if (row && (row.state === '承認' || row.state === '却下')) {
    return { ok: true, already: true, state: row.state, at: String(row.values[10] || ''),
             operator: String(row.values[9] || ''), view: approvalView_(editId) };
  }

  var operator = CONFIG.CHIEF_NAME;
  var at = stamp_();
  var state = approved ? '承認' : '却下';
  var view = approvalView_(editId);
  var channel = String(record.channel || CONFIG.SLACK_CHANNEL_ID);
  var cardTs = row ? String(row.values[11] || '') : '';
  var parentTs = String(record.ts || '');
  var head = (approved ? '✅ 社長承認済み' : '❌ 社長差し戻し') + '（' + at + ' ' + operator + '）' +
    (!approved && note ? '\n理由：' + note : '');
  var result = { ok: true, state: state, at: at, operator: operator, steps: {} };

  /* ① 承認カード（スレッド内）を差し替え（ボタンを外す） */
  if (cardTs) {
    try {
      var upd = slackApi_('chat.update', { channel: channel, ts: cardTs, text: head,
        blocks: approvalSettledBlocks_(view, head) });
      if (!upd.ok) Logger.log('approval card update failed: ' + (upd.error || 'unknown'));
      result.steps.card = { ok: !!upd.ok, reason: String(upd.error || '') };
    } catch (errUpd) {
      Logger.log('approval card update error: ' + errMsg_(errUpd));
      result.steps.card = { ok: false, reason: errMsg_(errUpd) };
    }
  } else {
    result.steps.card = { ok: false, skipped: true, reason: 'no_card_ts' };
  }

  /* ② スレッドに1行の記録 */
  if (parentTs) {
    try {
      var line = (approved ? '✅ 社長承認' : '❌ 社長差し戻し') + '（' + hhmm_(at) + ' ' + operator + '）' +
        (!approved && note ? '｜' + note : '');
      var rec = slackApi_('chat.postMessage', { channel: channel, thread_ts: parentTs, text: line,
        unfurl_links: false, unfurl_media: false });
      if (!rec.ok) Logger.log('thread record failed: ' + (rec.error || 'unknown'));
      result.steps.thread = { ok: !!rec.ok, ts: String(rec.ts || ''), reason: String(rec.error || '') };
    } catch (errRec) {
      Logger.log('thread record error: ' + errMsg_(errRec));
      result.steps.thread = { ok: false, reason: errMsg_(errRec) };
    }
  } else {
    result.steps.thread = { ok: false, skipped: true, reason: 'no_thread_ts' };
  }

  /* ③ 親カードの「⏳ 社長 事前承認待ち」を差し替え（該当行がある場合だけ） */
  result.steps.parent = refreshParentCard_(record,
    approved ? ('社長承認済み（' + at + ' ' + operator + '）') : ('社長差し戻し（' + at + ' ' + operator + '）'));

  /* ④ 社長承認シートを更新（行が無ければ作る＝カード投稿時の書込が失敗していた場合） */
  try {
    var outRow;
    if (row) {
      outRow = row.values.slice();
    } else {
      try {
        outRow = approvalRow_(normalize_(record.payload || {}), buildEstimate_(normalize_(record.payload || {})), { editId: editId }, cardTs);
      } catch (eRowNew) {
        outRow = ['', '', '', '', '', '', '', '', '', '', '', cardTs, ''];
      }
    }
    while (outRow.length < APPROVAL_HEADERS.length) outRow.push('');
    outRow[0] = String(outRow[0] || editId);
    outRow[8] = state; outRow[9] = operator; outRow[10] = at; outRow[11] = cardTs;
    outRow[12] = note;
    approvalUpsert_(outRow);
    result.steps.sheet = { ok: true };
  } catch (errSheet) {
    Logger.log('approval sheet update failed: ' + errMsg_(errSheet));
    result.steps.sheet = { ok: false, reason: errMsg_(errSheet) };
  }

  result.view = approvalView_(editId);
  result.message = approved ? '✅ 社長承認済みになりました' : '❌ 差し戻しました';
  return result;
}

/* ============================================================ Slack interactivity（ボタン受信）
 * doPost は text/plain の JSON API と、Slack の application/x-www-form-urlencoded（payload=…）の
 * 両方を受ける。既存 API を壊さないよう、ここでは「フォーム本文で payload がある」時だけ拾う。
 */
function slackRequestOf_(e) {
  if (!e || !e.postData) return null;
  var contents = String(e.postData.contents || '');
  var type = String(e.postData.type || '').toLowerCase();
  var param = (e.parameter && e.parameter.payload) ? String(e.parameter.payload) : '';
  var looksForm = type.indexOf('application/x-www-form-urlencoded') >= 0 || contents.indexOf('payload=') === 0;
  if (!looksForm) return null;
  var raw = param;
  if (!raw && contents.indexOf('payload=') === 0) {
    try {
      raw = decodeURIComponent(contents.slice(8).split('&')[0].replace(/\+/g, ' '));
    } catch (eDec) { raw = ''; }
  }
  if (!raw) return null;
  return { rawPayload: raw };
}

function headerOf_(headers, name) {
  if (!headers) return '';
  var want = String(name).toLowerCase();
  for (var k in headers) {
    if (String(k).toLowerCase() === want) return String(headers[k] || '');
  }
  return '';
}

function bytesToHex_(bytes) {
  var s = '';
  for (var i = 0; i < (bytes || []).length; i++) {
    var b = bytes[i];
    if (b < 0) b += 256;
    s += ('0' + b.toString(16)).slice(-2);
  }
  return s;
}

function hmacSha256Hex_(text, secret) {
  return bytesToHex_(Utilities.computeHmacSha256Signature(String(text), String(secret)));
}

function sigEquals_(a, b) {
  a = String(a || ''); b = String(b || '');
  if (a.length !== b.length || !a.length) return false;
  var diff = 0;
  for (var i = 0; i < a.length; i++) diff |= (a.charCodeAt(i) ^ b.charCodeAt(i));
  return diff === 0;
}

/* 署名検証: SLACK_SIGNING_SECRET 未設定ならスキップ（ログに残す）。5分より古いものは拒否。 */
function verifySlackSignature_(e, rawBody) {
  var secret = prop_('SLACK_SIGNING_SECRET');
  if (!secret) {
    Logger.log('SLACK_SIGNING_SECRET が未設定のため Slack 署名検証をスキップしました（本番前に設定してください）');
    return { ok: true, skipped: true };
  }
  var ts = headerOf_(e && e.headers, 'X-Slack-Request-Timestamp');
  var sig = headerOf_(e && e.headers, 'X-Slack-Signature');
  if (!ts || !sig) return { ok: false, reason: 'missing_signature' };
  var now = Math.floor(new Date().getTime() / 1000);
  if (Math.abs(now - Number(ts)) > 300) return { ok: false, reason: 'stale_request' };
  var expect = 'v0=' + hmacSha256Hex_('v0:' + ts + ':' + String(rawBody || ''), secret);
  if (!sigEquals_(expect, sig)) return { ok: false, reason: 'bad_signature' };
  return { ok: true, skipped: false };
}

function isChief_(userId) { return String(userId || '') === String(CONFIG.CHIEF_SLACK_ID); }

function slackPostEphemeral_(channel, user, text) {
  if (!channel || !user) return { ok: false, error: 'no_target' };
  var d = slackApi_('chat.postEphemeral', { channel: channel, user: user, text: text });
  if (!d.ok) Logger.log('chat.postEphemeral failed: ' + (d.error || 'unknown'));
  return d;
}

/* doPost から呼ばれる入口。署名 NG は何も変えずに返す。Slack には必ず 200（JSON）を返す。 */
function handleSlackInteraction_(req, e) {
  try {
    var rawBody = (e && e.postData && typeof e.postData.contents === 'string' && e.postData.contents)
      ? String(e.postData.contents)
      : ('payload=' + encodeURIComponent(req && req.rawPayload ? req.rawPayload : ''));
    var sig = verifySlackSignature_(e, rawBody);
    if (!sig.ok) {
      Logger.log('Slack署名NG（' + sig.reason + '）のため何も変更していません');
      return { ok: false, reason: sig.reason };
    }
    var payload = null;
    try { payload = JSON.parse(req && req.rawPayload ? req.rawPayload : '{}'); } catch (eParse) { payload = null; }
    if (!payload || typeof payload !== 'object') return { ok: false, reason: 'bad_payload' };
    if (payload.type !== 'block_actions') return { ok: true, skipped: true };
    return handleSlackAction_(payload, (payload.actions || [])[0] || {});
  } catch (err) {
    Logger.log('slack interaction failed: ' + errMsg_(err));
    return { ok: false, reason: 'error', message: errMsg_(err) };
  }
}

function hhmm_(stamp) {
  var s = String(stamp || '');
  return s.length >= 16 ? s.slice(11, 16) : s;
}

/* 承認・却下の処理本体。押した人が社長でなければ何も変えない（ephemeral のみ）。 */
function handleSlackAction_(payload, action) {
  var ch = String((payload.channel && payload.channel.id) ||
    (payload.container && payload.container.channel_id) || '');
  var msgTs = String((payload.message && payload.message.ts) ||
    (payload.container && payload.container.message_ts) || '');
  var userId = String((payload.user && payload.user.id) || '');
  var vals = {};
  try { vals = JSON.parse(String(action.value || '{}')); } catch (eVal) { vals = {}; }
  var threadTs = String(vals.threadTs || msgTs);

  if (!isChief_(userId)) {
    slackPostEphemeral_(ch, userId, '社長のみ操作できます（この承認は長谷川社長専用です）');
    return { ok: false, reason: 'not_chief' };
  }
  if (action.action_id !== 'shikin_approve' && action.action_id !== 'shikin_reject') {
    return { ok: true, skipped: true, reason: 'unknown_action' };
  }
  var approved = action.action_id === 'shikin_approve';
  var state = approved ? '承認' : '却下';
  var operator = CONFIG.CHIEF_NAME;
  var at = stamp_();

  /* 二重押し：すでに決まっていれば状態を変えない */
  var found = null;
  try { found = approvalFind_(vals.editId, msgTs); } catch (eFind) { found = null; }
  /* カード投稿時のシート書込が失敗していた場合、ts が空の同じ提出の行を拾って更新する */
  if (!found) {
    try {
      var loose = approvalFind_(vals.editId, '');
      if (loose && !String(loose.values[11] || '')) found = loose;
    } catch (eLoose) {}
  }
  if (found && (found.state === '承認' || found.state === '却下')) {
    var prevAt = String(found.values[10] || '');
    var prevOp = String(found.values[9] || operator);
    slackPostEphemeral_(ch, userId, 'すでに' + found.state + '済みです' +
      (prevAt ? ('（' + hhmm_(prevAt) + ' ' + prevOp + '）') : ''));
    return { ok: true, already: true, state: found.state };
  }

  /* ① カードを差し替え（ボタンは外す） */
  var head = (approved ? '✅ 社長承認済み' : '❌ 却下') + '（' + at + ' ' + operator + '）';
  try {
    var upd = slackApi_('chat.update', {
      channel: ch, ts: msgTs,
      text: head,
      blocks: settledApprovalBlocks_(payload, head)
    });
    if (!upd.ok) Logger.log('chat.update failed: ' + (upd.error || 'unknown'));
  } catch (errUpd) {
    Logger.log('chat.update error: ' + errMsg_(errUpd));
  }

  /* ② スレッドに1行の記録 */
  try {
    var rec = slackApi_('chat.postMessage', {
      channel: ch, thread_ts: threadTs,
      text: (approved ? '✅ 社長承認' : '❌ 却下') + '（' + hhmm_(at) + ' ' + operator + '）',
      unfurl_links: false, unfurl_media: false
    });
    if (!rec.ok) Logger.log('thread record failed: ' + (rec.error || 'unknown'));
  } catch (errRec) {
    Logger.log('thread record error: ' + errMsg_(errRec));
  }

  /* ③ 社長承認シートを更新（行が無ければ作る） */
  try {
    var row = found ? found.values.slice() : ['', vals.caseNo || '', '', '', '', '', '', '', '', '', '', msgTs];
    row[0] = String(row[0] || vals.editId || '');
    row[8] = state; row[9] = operator; row[10] = at; row[11] = msgTs;
    approvalUpsert_(row);
  } catch (errSheet) {
    Logger.log('approval sheet update failed: ' + errMsg_(errSheet));
  }

  return { ok: true, state: state, at: at, operator: operator };
}

/* 承認済みカード（ボタンを外した形）。元メッセージの要約行を引き継ぐ。 */
function settledApprovalBlocks_(payload, head) {
  var lines = [String(head || '')];
  try {
    var orig = (payload.message && payload.message.blocks) || [];
    var taken = 0;
    for (var i = 0; i < orig.length && taken < 2; i++) {
      var t = orig[i] && orig[i].text && orig[i].text.text;
      if (!t) continue;
      var s = String(t).replace(/<@[A-Z0-9]+>\s*/g, '').replace(/社長、この資金計画書の承認をお願いします。\s*/, '');
      if (s) { lines.push(s); taken++; }
    }
  } catch (eB) {}
  return [{ type: 'section', text: { type: 'mrkdwn', text: lines.join('\n') } }];
}

