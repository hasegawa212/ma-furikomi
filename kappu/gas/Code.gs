/**
 * 自社割賦 Webフォーム バックエンド（GAS）
 * - 対象シート：『自社割賦 支払額の計算シート』（1JTjYLUwA7oYuL1TCsyr9csK0jaVCCDO-Orn1gZTjCZs）
 * - doGet : ヘルスチェック（JSON）
 * - doPost: 入力検証 → 『一覧』タブ（A:O）へ1行追記 → 任意で Slack #01_自社リフォーム案件 へ通知
 * - runAllTests : 送信を行わない単体テスト
 */

const KAPPU_VERSION_ = '1.0.0';
const KAPPU_SHEET_ID_ = '1JTjYLUwA7oYuL1TCsyr9csK0jaVCCDO-Orn1gZTjCZs';
const KAPPU_LIST_SHEET_ = '一覧';
const KAPPU_REFORM_CHANNEL_ID_ = 'C0ARWPK5S0M';

function doGet() {
  return jsonOut_({
    ok: true,
    service: 'ma-kappu',
    version: KAPPU_VERSION_,
    sheet: KAPPU_LIST_SHEET_,
    time: Utilities.formatDate(new Date(), 'Asia/Tokyo', "yyyy-MM-dd'T'HH:mm:ss")
  });
}

function doPost(e) {
  try {
    const raw = (e && e.postData && e.postData.contents) ? e.postData.contents : '{}';
    const data = JSON.parse(raw);
    const v = validateKappu_(data);
    if (!v.ok) return jsonOut_({ ok: false, message: v.error });

    const ss = SpreadsheetApp.openById(KAPPU_SHEET_ID_);
    const sheet = ss.getSheetByName(KAPPU_LIST_SHEET_);
    if (!sheet) return jsonOut_({ ok: false, message: '「一覧」シートが見つかりません。' });

    const nowStr = Utilities.formatDate(new Date(), 'Asia/Tokyo', 'yyyy/MM/dd HH:mm');
    const row = buildListRow_(data, nowStr);
    sheet.appendRow(row);

    const slackRes = notifySlackIfConfigured_(data, nowStr);
    const suffix = slackRes.sent ? '（Slack通知済）' : '';
    return jsonOut_({
      ok: true,
      message: '「一覧」タブへ保存しました' + suffix,
      contractNo: data.contractNo || '',
      slack: slackRes
    });
  } catch (err) {
    return jsonOut_({ ok: false, message: 'サーバーエラー: ' + err.message });
  }
}

function rateCap_(principal) {
  if (principal >= 1000000) return 15.0;
  if (principal >= 100000) return 18.0;
  return 20.0;
}

function validateKappu_(d) {
  if (!d || d.app !== 'ma-kappu') return { ok: false, error: 'app が不正です。' };
  if (!String(d.customer || '').trim()) return { ok: false, error: 'お客様名は必須です。' };
  if (!String(d.staff || '').trim()) return { ok: false, error: '担当者は必須です。' };
  const price = Number(d.price || 0);
  const down = Number(d.down || 0);
  const principal = Number(d.principal || (price - down));
  const ratePct = Number(d.ratePct || 0);
  if (price <= 0) return { ok: false, error: '現金販売価格は1円以上で入力してください。' };
  if (down < 0 || down > price) return { ok: false, error: '頭金が不正です。' };
  if (ratePct > rateCap_(principal)) {
    return { ok: false, error: '手数料率が利息制限法の上限（' + rateCap_(principal) + '%）を超えています。' };
  }
  return { ok: true };
}

function buildListRow_(d, nowStr) {
  // 一覧!A1:O1 = 作成日時, 契約番号, お客様名, 契約締結日, 工事名・工事内容, 現金販売価格, 頭金, 手数料率, 支払回数, 毎月の支払額, 支払総額, 担当者, タブ名, タブのリンク, 作成した人
  return [
    nowStr,
    String(d.contractNo || ''),
    String(d.customer || ''),
    String(d.contractDate || ''),
    String(d.workName || ''),
    Number(d.price || 0),
    Number(d.down || 0),
    Number(d.ratePct || 0) + '%',
    Number(d.count || 0) + '回',
    Number(d.monthlyPay || 0),
    Number(d.total || 0),
    String(d.staff || ''),
    '（Webフォーム入力）',
    '',
    'Webフォーム'
  ];
}

function notifySlackIfConfigured_(d, nowStr) {
  const token = PropertiesService.getScriptProperties().getProperty('SLACK_BOT_TOKEN');
  if (!token) return { sent: false, reason: 'token_not_set' };
  const text = [
    ':memo: *自社割賦 Webフォーム入力（' + nowStr + '）*',
    '・お客様：' + d.customer + (d.contractNo ? '（' + d.contractNo + '）' : ''),
    '・工事：' + (d.workName || '—'),
    '・価格：' + Number(d.price || 0).toLocaleString('ja-JP') + '円 ／ 頭金：' + Number(d.down || 0).toLocaleString('ja-JP') + '円',
    '・条件：' + (d.mode === 'twopay' ? '2回払い（無利息）' : (d.ratePct + '% ／ ' + d.count + '回 ／ 月' + Number(d.monthlyPay || 0).toLocaleString('ja-JP') + '円')),
    '・支払総額：' + Number(d.total || 0).toLocaleString('ja-JP') + '円 ／ 担当：' + d.staff
  ].join('\n');
  const res = UrlFetchApp.fetch('https://slack.com/api/chat.postMessage', {
    method: 'post',
    contentType: 'application/json; charset=utf-8',
    headers: { Authorization: 'Bearer ' + token },
    payload: JSON.stringify({ channel: KAPPU_REFORM_CHANNEL_ID_, text }),
    muteHttpExceptions: true
  });
  const body = JSON.parse(res.getContentText() || '{}');
  return { sent: Boolean(body.ok), error: body.error || '' };
}

function jsonOut_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj))
    .setMimeType(ContentService.MimeType.JSON);
}

function runAllTests() {
  const results = [];
  const check = (name, cond) => results.push({ name, pass: Boolean(cond) });
  check('validate ok', validateKappu_({ app: 'ma-kappu', customer: 'テスト', staff: '担当', price: 1500000, down: 500000, principal: 1000000, ratePct: 15 }).ok);
  check('validate cap ng', !validateKappu_({ app: 'ma-kappu', customer: 'テスト', staff: '担当', price: 1500000, down: 500000, principal: 1000000, ratePct: 16 }).ok);
  check('validate cap 18 ok', validateKappu_({ app: 'ma-kappu', customer: 'テスト', staff: '担当', price: 800000, down: 300000, principal: 500000, ratePct: 18 }).ok);
  check('validate empty customer', !validateKappu_({ app: 'ma-kappu', customer: '', staff: '担当', price: 1000000, down: 300000, principal: 700000, ratePct: 10 }).ok);
  check('validate bad app', !validateKappu_({ app: 'other', customer: 'テスト', staff: '担当', price: 1000000, down: 300000, principal: 700000, ratePct: 10 }).ok);
  const row = buildListRow_({ contractNo: 'MA-1', customer: '山田', contractDate: '2026-12-20', workName: '浴室', price: 1500000, down: 500000, ratePct: 15, count: 24, monthlyPay: 48486, total: 1663668, staff: '藪' }, '2026/12/20 10:50');
  check('row length 15', row.length === 15);
  check('row customer', row[2] === '山田');
  check('row total', row[10] === 1663668);
  const passed = results.filter(r => r.pass).length;
  Logger.log('--- ' + passed + ' / ' + results.length + ' passed ---');
  return results;
}
