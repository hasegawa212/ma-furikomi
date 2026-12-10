/** #17 資金計画 の Slack 投稿に日付を出す（2026-12-10 追加分）
 *
 *  目的：「いつ案件相談シートがあがって、いつこの資金計画を投稿したのか」を投稿の一番上に出す。
 *  このファイルは【追加するだけ】の関数。既存コードの書き換えは README_date_line.md の3か所のみ。
 *
 *  - dlStamp_ / slackDateLine_ は、フォーム（shikin/index.html）の dlStamp / slackDateLine と
 *    同じ本文（名前だけ末尾に _ を付けたもの）。プレビューと実際の投稿を一致させるため、
 *    片方を直したらもう片方も直す（テストが本文の一致を検査する）。
 *  - 受付日時は payload.ankenAt（フォームが照会して渡す）を最優先。無ければ受付ログを自分で引く。
 *    どちらも取れないときは「未取得」と書き、日付を推測して書かない。
 */

/** 案件相談シート受付ログ（案件相談シート GAS の CONFIG.SS_ID / CONFIG.SHEET_LOG と同じ） */
var ANKEN_LOG_SS_ID = '1fjJbREAQGY5Uhq9RyoecpsrJIwD0u7q9SXeZooJPQLc';
var ANKEN_LOG_SHEET = '案件相談シート受付ログ';

/** 日時を 'YYYY/MM/DD HH:MM' にそろえる（'2026/12/4 3:56' や ISO 形式も受ける）。読めなければ ''。
 *  時刻の無い値は 'YYYY/MM/DD' のまま返す（無い時刻を 00:00 と書かない）。 */
function dlStamp_(v) {
  if (v === null || v === undefined || v === '') return '';
  var s = String(v).replace(/^\s+|\s+$/g, '');
  var m = s.match(/^(\d{4})[-\/](\d{1,2})[-\/](\d{1,2})(?:[ T]+(\d{1,2}):(\d{2}))?/);
  if (!m) return '';
  var mo = Number(m[2]), da = Number(m[3]);
  if (mo < 1 || mo > 12 || da < 1 || da > 31) return '';
  var head = m[1] + '/' + ('0' + mo).slice(-2) + '/' + ('0' + da).slice(-2);
  if (m[4] === undefined) return head;
  var hh = Number(m[4]), mi = Number(m[5]);
  if (hh > 23 || mi > 59) return '';
  return head + ' ' + ('0' + hh).slice(-2) + ':' + ('0' + mi).slice(-2);
}

/** 送信時刻（GAS は日本時間で動かす） */
function nowStamp_() {
  return Utilities.formatDate(new Date(), 'Asia/Tokyo', 'yyyy/MM/dd HH:mm');
}

/** #17 投稿の先頭に出す1行（フォームの slackDateLine と同じ本文）
 *  ankenAt … 案件相談シートの受付日時 / postAt … 今回の投稿（更新）日時
 *  isEdit … 既存の投稿を更新するとき（「投稿」ではなく「更新」と書く）
 *  ankenState … 'loading' 照会中 / 'no_case_no' No.未入力 / 'not_found' 受付ログに無し / 'error' 自動取得できず */
function slackDateLine_(ankenAt, postAt, isEdit, ankenState) {
  var a = dlStamp_(ankenAt), p = dlStamp_(postAt);
  var head;
  if (a) head = '📅 案件相談シート ' + a + ' 提出';
  else if (ankenState === 'loading') head = '📅 案件相談シート 確認中';
  else if (ankenState === 'no_case_no') head = '📅 案件相談シート 未取得（No.未入力）';
  else if (ankenState === 'not_found') head = '📅 案件相談シート 未取得（受付ログに無し）';
  else if (ankenState === 'error') head = '📅 案件相談シート 未取得（自動取得できず）';
  else head = '📅 案件相談シート 未取得';
  var w = isEdit ? '更新' : '投稿';
  var tail = p ? '🕒 資金計画 ' + p + ' ' + w : '🕒 資金計画 ' + w + '日時 未取得';
  return head + ' → ' + tail;
}

/** No.→受付日時。同じ No. が複数あるときは「最初に上がった1件」（テスト行は除く）。
 *  お客様名が一致する行を優先し、無ければ最初の非テスト行。 */
function ankenReceivedAt_(caseNo, customer) {
  var key = String(caseNo || '').replace(/[^0-9]/g, '');
  if (!key) return { ok: true, caseNo: '', receivedAt: '', reason: 'no_case_no' };
  var sh;
  try {
    sh = SpreadsheetApp.openById(ANKEN_LOG_SS_ID).getSheetByName(ANKEN_LOG_SHEET);
  } catch (e) {
    return { ok: false, caseNo: caseNo, receivedAt: '', reason: 'no_sheet', message: String(e && e.message || e) };
  }
  if (!sh) return { ok: false, caseNo: caseNo, receivedAt: '', reason: 'no_sheet' };
  var last = sh.getLastRow();
  if (last < 2) return { ok: true, caseNo: caseNo, receivedAt: '', reason: 'not_found' };
  /* A受付日時 B No. C お客様名 D 担当 E 同行 F 状態 */
  var rows = sh.getRange(2, 1, last - 1, 6).getValues();
  var want = String(customer || '').replace(/[\s　]/g, '').replace(/様$/, '');
  var hitName = null, hitAny = null;
  for (var i = 0; i < rows.length; i++) {
    if (String(rows[i][1] || '').replace(/[^0-9]/g, '') !== key) continue;
    if (String(rows[i][5] || '').indexOf('テスト') >= 0) continue;
    var nm = String(rows[i][2] || '').replace(/[\s　]/g, '').replace(/様$/, '');
    if (want && nm === want) { hitName = rows[i]; break; }
    if (!hitAny) hitAny = rows[i];
  }
  var r = hitName || hitAny;
  if (!r) return { ok: true, caseNo: caseNo, receivedAt: '', reason: 'not_found' };
  /* 受付日時セルは Date で返る（スプレッドシートの日時型）。文字列と同じ書式にそろえてから渡す。 */
  var raw = r[0];
  if (Object.prototype.toString.call(raw) === '[object Date]') {
    raw = Utilities.formatDate(raw, 'Asia/Tokyo', 'yyyy/MM/dd HH:mm');
  }
  return { ok: true, caseNo: caseNo, receivedAt: dlStamp_(raw), customer: String(r[2] || '') };
}

/** #17 の1行目を作る（payload の値 → 受付ログ → 未取得 の順） */
function dateLineOf_(p, revised) {
  p = p || {};
  var at = dlStamp_(p.ankenAt), state = 'ok';
  if (!at) {
    var r = ankenReceivedAt_(p.caseNo, p.customer);
    at = r.receivedAt || '';
    if (at) state = 'ok';
    else if (r.reason === 'not_found') state = 'not_found';
    else if (r.reason === 'no_case_no') state = 'no_case_no';
    else state = 'error';
  }
  return slackDateLine_(at, dlStamp_(p.slackPostedAt) || nowStamp_(), !!revised, state);
}

/** Web API: action 'ankenInfo'（フォームのプレビュー用・シートは読むだけ）
 *  戻り: { ok, caseNo, receivedAt: 'YYYY/MM/DD HH:MM' | '', reason } */
function ankenInfoApi_(payload) {
  var p = payload || {};
  var caseNo = p.caseNo || (p.args && p.args[0]) || '';
  var r = ankenReceivedAt_(caseNo, p.customer || '');
  r.receivedAt = r.receivedAt || '';
  return r;
}
