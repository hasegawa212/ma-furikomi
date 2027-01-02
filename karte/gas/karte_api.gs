/* ==========================================================================
 * 顧客エビデンス 1分入力フォーム API  v1.0（2027-01-02）
 *
 *   画面: GitHub Pages  hasegawa212.github.io/ma-furikomi/karte/
 *   対象: ⭐️顧客エビデンス管理｜預金・保険積立の聞き取り
 *         （1fjJbREAQGY5Uhq9RyoecpsrJIwD0u7q9SXeZooJPQLc）
 *         タブ「顧客エビデンス管理」 6行目ヘッダー・7行目〜データ
 *
 *   送られてくる POST（Content-Type: text/plain の JSON）
 *     { action:'ping' }
 *     { action:'search', q:'山田' }            → 顧客の候補（No./お名前/販売タイプ/担当者）
 *     { action:'get', row:123 }                 → 1件の現在値（更新用の初期値）
 *     { action:'submit', mode:'new'|'update', row, no, values:{...}, key }
 *
 *   書き込み先はスクリプトプロパティ KARTE_MODE で切り替える
 *     'live' … 本番タブ「顧客エビデンス管理」に書く
 *     未設定・その他 … テストタブ「カルテ入力テスト」にだけ書く（既定＝テスト）
 *   合言葉 KARTE_KEY は「設定した時だけ」必須になる（未設定ならゲートなし）。
 * ========================================================================== */

var KARTE_VERSION = 'v1.0';
var KARTE_SPREADSHEET_ID = '1fjJbREAQGY5Uhq9RyoecpsrJIwD0u7q9SXeZooJPQLc';
var KARTE_SHEET_PROD = '顧客エビデンス管理';
var KARTE_SHEET_TEST = 'カルテ入力テスト';
var KARTE_HEADER_ROW = 6;       /* 見出し行 */
var KARTE_FIRST_ROW = 7;        /* データ開始行 */
var KARTE_TZ = 'Asia/Tokyo';

/* 列（1始まり） */
var COL = {
  no: 2, name: 3, type: 4, staff: 5, companion: 6,
  deposit: 7, insurance: 8, otherAsset: 9,
  confirm: 12, contact: 13, reachable: 14, ngReason: 15,
  lastContact: 16, memo: 17, phone: 18, address: 19, docUrl: 20,
  updatedAt: 23, updatedBy: 24,
  ownership: 35
};

var TYPES = ['A', 'B', 'C', '投資'];
var CONFIRM_VALUES = ['未確認', '確認中', '確認できていない'];
var CONTACT_VALUES = ['未確認', '連絡取れた', '連絡取れていない', '未連絡'];
var REACHABLE_VALUES = ['未確認', '連絡可', '連絡NG', '確認不可'];

/* フォームから書ける項目（更新では「送られてきた（空でない）値」だけを書く） */
var FIELDS = [
  { key: 'name',       col: COL.name,        label: 'お客様名',            max: 40,   required: true },
  { key: 'type',       col: COL.type,        label: '販売タイプ',           max: 10,   required: true, oneOf: TYPES },
  { key: 'staff',      col: COL.staff,       label: '担当者',              max: 40,   required: true },
  { key: 'companion',  col: COL.companion,   label: '同行者',              max: 60 },
  { key: 'phone',      col: COL.phone,       label: '電話番号',            max: 30,   phone: true },
  { key: 'address',    col: COL.address,     label: '住所',               max: 200 },
  { key: 'deposit',    col: COL.deposit,     label: '預金額',              money: true },
  { key: 'insurance',  col: COL.insurance,   label: '保険積立額',           money: true },
  { key: 'otherAsset', col: COL.otherAsset,  label: 'その他金融資産額',      money: true },
  { key: 'confirm',    col: COL.confirm,     label: '確認状況',            max: 20, oneOf: CONFIRM_VALUES },
  { key: 'contact',    col: COL.contact,     label: '連絡状況',            max: 20, oneOf: CONTACT_VALUES },
  { key: 'reachable',  col: COL.reachable,   label: '連絡可否',            max: 20, oneOf: REACHABLE_VALUES },
  { key: 'ngReason',   col: COL.ngReason,    label: '連絡NG・確認不可の理由', max: 100 },
  { key: 'memo',       col: COL.memo,        label: '聞き取り・対応メモ',     max: 2000 },
  { key: 'ownership',  col: COL.ownership,   label: '物件所有',            max: 200 },
  { key: 'docUrl',     col: COL.docUrl,      label: 'エビデンス資料・URL',    max: 500, url: true },
  { key: 'lastContact', col: COL.lastContact, label: '最終連絡日',           date: true }
];

/* ------------------------------------------------------------------ エントリ */

function doGet(e) {
  var action = (e && e.parameter && e.parameter.action) || 'ping';
  if (action === 'ping') return karteJson_(kartePing_());
  return karteJson_({ ok: false, error: 'POST で呼び出してください' });
}

function doPost(e) {
  var body = {};
  try { body = JSON.parse((e && e.postData && e.postData.contents) || '{}'); } catch (err) { body = {}; }
  var action = String(body.action || '');
  try {
    if (action === 'ping') return karteJson_(kartePing_());
    if (!karteKeyOk_(body.key)) return karteJson_({ ok: false, error: '合言葉が違います', code: 'key_required' });
    if (action === 'search') return karteJson_({ ok: true, mode: karteMode_(), results: karteSearch_(body.q) });
    if (action === 'get') return karteJson_(karteGet_(body.row));
    if (action === 'submit') return karteJson_(karteSubmit_(body));
    return karteJson_({ ok: false, error: '不明な操作です: ' + action });
  } catch (errApi) {
    return karteJson_({ ok: false, error: String((errApi && errApi.message) || errApi) });
  }
}

/* 管理用（エディタから実行する）。本番書き込みを有効にする */
function setLive() { PropertiesService.getScriptProperties().setProperty('KARTE_MODE', 'live'); return kartePing_(); }
function setTest() { PropertiesService.getScriptProperties().setProperty('KARTE_MODE', 'test'); return kartePing_(); }

/* ------------------------------------------------------------------ 基本 */

function karteJson_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}

function karteProps_() { return PropertiesService.getScriptProperties(); }

function karteMode_() {
  var m = String(karteProps_().getProperty('KARTE_MODE') || '').trim().toLowerCase();
  return m === 'live' ? 'live' : 'test';
}

function karteKeyOk_(key) {
  var need = karteProps_().getProperty('KARTE_KEY');
  if (!need) return true;
  return String(key || '') === String(need);
}

function karteSheet_() {
  var ss = SpreadsheetApp.openById(KARTE_SPREADSHEET_ID);
  if (karteMode_() === 'live') {
    var prod = ss.getSheetByName(KARTE_SHEET_PROD);
    if (!prod) throw new Error('本番タブが見つかりません: ' + KARTE_SHEET_PROD);
    return prod;
  }
  var test = ss.getSheetByName(KARTE_SHEET_TEST);
  if (!test) test = karteInitTestSheet_(ss);
  return test;
}

function kartePing_() {
  var sh = karteSheet_();
  var info = karteSheetInfo_(sh);
  return {
    ok: true, version: KARTE_VERSION, mode: karteMode_(), sheet: sh.getName(),
    rows: info.count, lastNo: info.maxNo,
    at: Utilities.formatDate(new Date(), KARTE_TZ, 'yyyy/MM/dd HH:mm')
  };
}

/* B列（No.）が入っている最後の行と最大のNo. */
function karteSheetInfo_(sh) {
  var last = sh.getMaxRows();
  var n = last - KARTE_FIRST_ROW + 1;
  if (n < 1) return { count: 0, maxNo: 0, firstBlank: KARTE_FIRST_ROW };
  var colB = sh.getRange(KARTE_FIRST_ROW, COL.no, n, 1).getValues();
  var count = 0, maxNo = 0, firstBlank = 0;
  for (var i = 0; i < n; i++) {
    var t = String(colB[i][0]).trim();
    if (t === '') { if (!firstBlank) firstBlank = KARTE_FIRST_ROW + i; continue; }
    count++;
    var num = Number(t);
    if (isFinite(num) && num > maxNo) maxNo = num;
  }
  if (!firstBlank) firstBlank = KARTE_FIRST_ROW + n;
  return { count: count, maxNo: maxNo, firstBlank: firstBlank };
}

/* ------------------------------------------------------------------ 検索・取得 */

function karteNorm_(s) {
  return String(s === null || s === undefined ? '' : s)
    .replace(/[Ａ-Ｚａ-ｚ０-９]/g, function (ch) { return String.fromCharCode(ch.charCodeAt(0) - 0xFEE0); })
    .replace(/[\s\u3000]/g, '')
    .replace(/様$/, '')
    .toLowerCase();
}

function karteSearch_(q) {
  var needle = karteNorm_(q);
  if (needle.length < 1) return [];
  var sh = karteSheet_();
  var n = sh.getMaxRows() - KARTE_FIRST_ROW + 1;
  if (n < 1) return [];
  var vals = sh.getRange(KARTE_FIRST_ROW, COL.no, n, 4).getValues(); /* B〜E */
  var out = [];
  for (var i = 0; i < n; i++) {
    var no = String(vals[i][0]).trim();
    var name = String(vals[i][1]).trim();
    if (!no || !name) continue;
    var hit = karteNorm_(name).indexOf(needle) >= 0 || no === needle || no.indexOf(needle) === 0;
    if (!hit) continue;
    out.push({ row: KARTE_FIRST_ROW + i, no: no, name: name, type: String(vals[i][2]).trim(), staff: String(vals[i][3]).trim() });
    if (out.length >= 30) break;
  }
  return out;
}

function karteGet_(row) {
  var r = parseInt(row, 10);
  var sh = karteSheet_();
  if (!(r >= KARTE_FIRST_ROW && r <= sh.getMaxRows())) return { ok: false, error: '行が範囲外です' };
  var v = sh.getRange(r, 1, 1, 36).getValues()[0];
  var no = String(v[COL.no - 1]).trim();
  if (!no) return { ok: false, error: 'その行にはデータがありません' };
  return {
    ok: true, mode: karteMode_(),
    record: {
      row: r, no: no,
      name: String(v[COL.name - 1] || '').trim(),
      type: String(v[COL.type - 1] || '').trim(),
      staff: String(v[COL.staff - 1] || '').trim(),
      companion: String(v[COL.companion - 1] || '').trim(),
      phone: String(v[COL.phone - 1] || '').trim(),
      address: String(v[COL.address - 1] || '').trim(),
      deposit: karteNumOrBlank_(v[COL.deposit - 1]),
      insurance: karteNumOrBlank_(v[COL.insurance - 1]),
      otherAsset: karteNumOrBlank_(v[COL.otherAsset - 1]),
      confirm: String(v[COL.confirm - 1] || '').trim(),
      contact: String(v[COL.contact - 1] || '').trim(),
      reachable: String(v[COL.reachable - 1] || '').trim(),
      ngReason: String(v[COL.ngReason - 1] || '').trim(),
      memo: String(v[COL.memo - 1] || '').trim(),
      ownership: String(v[COL.ownership - 1] || '').trim(),
      docUrl: String(v[COL.docUrl - 1] || '').trim(),
      lastContact: karteDateISO_(v[COL.lastContact - 1]),
      updatedAt: karteDateText_(v[COL.updatedAt - 1])
    }
  };
}

function karteNumOrBlank_(x) {
  if (x === '' || x === null || x === undefined) return '';
  if (typeof x === 'number' && isFinite(x)) return x;
  var t = String(x).replace(/[,\s円¥￥]/g, '');
  var n = Number(t);
  return isFinite(n) ? n : '';
}

function karteDateISO_(x) {
  if (x === '' || x === null || x === undefined) return '';
  if (Object.prototype.toString.call(x) === '[object Date]') return Utilities.formatDate(x, KARTE_TZ, 'yyyy-MM-dd');
  var m = String(x).match(/^(\d{4})[\/\-](\d{1,2})[\/\-](\d{1,2})/);
  if (!m) return '';
  return m[1] + '-' + ('0' + m[2]).slice(-2) + '-' + ('0' + m[3]).slice(-2);
}

function karteDateText_(x) {
  if (x === '' || x === null || x === undefined) return '';
  if (Object.prototype.toString.call(x) === '[object Date]') return Utilities.formatDate(x, KARTE_TZ, 'yyyy/MM/dd HH:mm');
  return String(x);
}

/* ------------------------------------------------------------------ 送信 */

function karteFail_(msg) { return { ok: false, error: msg }; }

function karteSubmit_(body) {
  var lock = LockService.getScriptLock();
  var got = lock.tryLock(20000);
  if (!got) return karteFail_('いま混み合っています。少し待ってからもう一度押してください。');
  try {
    return karteSubmitLocked_(body);
  } finally {
    if (got) lock.releaseLock();
  }
}

function karteSubmitLocked_(body) {
  var sh = karteSheet_();
  var mode = (body.mode === 'update') ? 'update' : 'new';
  var v = body.values || {};
  var now = new Date();
  var stamp = Utilities.formatDate(now, KARTE_TZ, 'yyyy/MM/dd HH:mm');
  var editor = karteClean_(v.editor || body.editor || '', 40);

  /* 1) 値の検証（送られてきた値すべて） */
  var clean = {};
  var errors = [];
  for (var i = 0; i < FIELDS.length; i++) {
    var f = FIELDS[i];
    if (!Object.prototype.hasOwnProperty.call(v, f.key)) continue;
    var raw = v[f.key];
    if (raw === null || raw === undefined) continue;
    var res = karteCheckField_(f, raw);
    if (res.error) { errors.push(res.error); continue; }
    clean[f.key] = res.value;
  }
  if (errors.length) return karteFail_(errors.join(' / '));

  /* 2) モードごとの処理 */
  if (mode === 'update') return karteUpdate_(sh, body, clean, editor, stamp);
  return karteInsert_(sh, clean, editor, stamp);
}

function karteClean_(x, max) {
  var s = String(x === null || x === undefined ? '' : x).replace(/^[\s\u3000]+|[\s\u3000]+$/g, '');
  if (max && s.length > max) s = s.slice(0, max);
  return s;
}

function karteCheckField_(f, raw) {
  var label = f.label;
  if (f.money) {
    if (raw === '') return { value: '' };
    var n = Number(raw);
    if (!isFinite(n) || n < 0 || Math.floor(n) !== n) return { error: label + 'は0以上の整数（円）で入れてください' };
    if (n > 100000000000) return { error: label + 'が大きすぎます' };
    return { value: n };
  }
  if (f.date) {
    var s0 = String(raw).trim();
    if (s0 === '') return { value: '' };
    var m = s0.match(/^(\d{4})[\/\-](\d{1,2})[\/\-](\d{1,2})/);
    if (!m) return { error: label + 'は日付で入れてください' };
    return { value: m[1] + '/' + ('0' + m[2]).slice(-2) + '/' + ('0' + m[3]).slice(-2) };
  }
  var s = karteClean_(raw, f.max);
  if (f.required && s === '') return { error: label + 'を入れてください' };
  if (f.oneOf && s !== '' && f.oneOf.indexOf(s) < 0) return { error: label + 'の値が正しくありません: ' + s };
  if (f.phone) s = kartePhone_(s);
  if (f.url && s !== '' && !/^https?:\/\//i.test(s)) return { error: label + 'は http で始まるURLで入れてください' };
  return { value: s };
}

function kartePhone_(s) {
  return String(s)
    .replace(/[０-９]/g, function (ch) { return String.fromCharCode(ch.charCodeAt(0) - 0xFEE0); })
    .replace(/[\s\u3000\-‐－ー]/g, '');
}

function karteRequireCore_(clean) {
  var miss = [];
  var name = clean.name === undefined ? '' : clean.name;
  var type = clean.type === undefined ? '' : clean.type;
  var staff = clean.staff === undefined ? '' : clean.staff;
  if (!name) miss.push('お客様名');
  if (!type) miss.push('販売タイプ');
  if (!staff) miss.push('担当者');
  return miss;
}

/* 新規：B列の最初の空き行へ1行追加する */
function karteInsert_(sh, clean, editor, stamp) {
  var miss = karteRequireCore_(clean);
  if (miss.length) return karteFail_(miss.join('・') + 'を入れてください');

  var info = karteSheetInfo_(sh);
  var row = info.firstBlank;
  var no = info.maxNo + 1;
  if (row > sh.getMaxRows()) return karteFail_('空き行がありません（シートの行を増やしてください）');

  var name = clean.name;
  var companion = clean.companion === undefined ? '' : clean.companion;
  var deposit = clean.deposit === undefined ? '' : clean.deposit;
  var insurance = clean.insurance === undefined ? '' : clean.insurance;
  var otherAsset = clean.otherAsset === undefined ? '' : clean.otherAsset;
  var confirm = clean.confirm || '未確認';
  var contact = clean.contact || '未確認';
  var reachable = clean.reachable || '未確認';
  var ngReason = clean.ngReason === undefined ? '' : clean.ngReason;
  var lastContact = clean.lastContact || Utilities.formatDate(new Date(), KARTE_TZ, 'yyyy/MM/dd');
  var memo = clean.memo === undefined ? '' : clean.memo;
  var phone = clean.phone === undefined ? '' : clean.phone;
  var address = clean.address === undefined ? '' : clean.address;
  var docUrl = clean.docUrl === undefined ? '' : clean.docUrl;
  var ownership = clean.ownership === undefined ? '' : clean.ownership;

  /* B〜I（No.〜その他金融資産額）。J・Kは書かない（式の列） */
  sh.getRange(row, COL.no, 1, 8).setValues([[
    no, name, clean.type, clean.staff, companion,
    deposit === '' ? '' : deposit, insurance === '' ? '' : insurance, otherAsset === '' ? '' : otherAsset
  ]]);
  /* L〜T（確認状況〜資料URL） */
  sh.getRange(row, COL.confirm, 1, 9).setValues([[
    confirm, contact, reachable, ngReason, lastContact, memo, phone, address, docUrl
  ]]);
  /* W・X（最終更新日時・最終更新者） */
  sh.getRange(row, COL.updatedAt, 1, 2).setValues([[stamp, editor || clean.staff]]);
  /* AI（物件所有） */
  if (ownership !== '') sh.getRange(row, COL.ownership).setValue(ownership);
  /* AC列（既存行と同じ式）。見出しは書かない */
  karteSetAcFormula_(sh, row);

  return {
    ok: true, mode: karteMode_(), sheet: sh.getName(), row: row, no: no,
    updated: ['B', 'C', 'D', 'E', 'F', 'G', 'H', 'I', 'L', 'M', 'N', 'O', 'P', 'Q', 'R', 'S', 'T', 'W', 'X', 'AI'].filter(function (c) {
      if (c === 'O') return ngReason !== '';
      if (c === 'AI') return ownership !== '';
      return true;
    }),
    at: stamp
  };
}

/* 既存：送られてきた（空でない）値だけを書き、記録列を更新する */
function karteUpdate_(sh, body, clean, editor, stamp) {
  var row = parseInt(body.row, 10);
  if (!(row >= KARTE_FIRST_ROW && row <= sh.getMaxRows())) return karteFail_('更新する行が範囲外です');
  var curNo = String(sh.getRange(row, COL.no).getValue()).trim();
  if (curNo === '') return karteFail_('更新する行に No. がありません');
  if (String(body.no === undefined ? '' : body.no).trim() !== curNo) {
    return karteFail_('No.が一致しないため更新を中止しました（画面を開き直してください）');
  }

  var miss = karteRequireCore_(clean);
  if (miss.length) return karteFail_(miss.join('・') + 'を入れてください');

  var updated = [];
  for (var i = 0; i < FIELDS.length; i++) {
    var f = FIELDS[i];
    if (!Object.prototype.hasOwnProperty.call(clean, f.key)) continue;
    var val = clean[f.key];
    if (!f.required && (val === '' || val === null || val === undefined)) continue;  /* 空で既存値を消さない */
    if (f.required && (val === '' || val === null || val === undefined)) continue;   /* 検証済み＝あり */
    sh.getRange(row, f.col).setValue(val);
    updated.push(karteColLetter_(f.col));
  }

  sh.getRange(row, COL.updatedAt, 1, 2).setValues([[stamp, editor || clean.staff || 'フォーム']]);
  updated.push('W', 'X');

  return { ok: true, mode: karteMode_(), sheet: sh.getName(), row: row, no: curNo, updated: updated, at: stamp };
}

function karteColLetter_(n) {
  var s = '';
  while (n > 0) { var m = (n - 1) % 26; s = String.fromCharCode(65 + m) + s; n = Math.floor((n - 1) / 26); }
  return s;
}

function karteSetAcFormula_(sh, row) {
  sh.getRange(row, 29).setFormula('=IF(ISNUMBER(G' + row + '),G' + row + '-N(J' + row + '),"")');
}

/* テストタブを用意する（無いときだけ。見出しは 6行目・本番と同じ列） */
function karteInitTestSheet_(ss) {
  var sh = ss.insertSheet(KARTE_SHEET_TEST);
  var heads = {
    2: 'No.', 3: 'お客様名', 4: '販売タイプ', 5: '担当者', 6: '同行者',
    7: '預金額（円）', 8: '保険積立額（円）', 9: 'その他金融資産額（円）',
    12: '確認状況', 13: '連絡状況', 14: '連絡可否', 15: '連絡NG・確認不可の理由',
    16: '最終連絡日', 17: '聞き取り・対応メモ', 18: '電話番号', 19: '住所',
    20: 'エビデンス資料・URL（任意）', 23: '最終更新日時', 24: '最終更新者', 35: '物件所有（持ち家・投資物件）'
  };
  Object.keys(heads).forEach(function (k) { sh.getRange(KARTE_HEADER_ROW, Number(k)).setValue(heads[k]); });
  sh.getRange(1, 2).setValue('顧客カルテ入力フォームのテスト書き込み用（本番タブ「' + KARTE_SHEET_PROD + '」には書き込まない）');
  return sh;
}
