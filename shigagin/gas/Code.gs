/**
 * 滋賀銀 仮審査申込フォーム（社内用）／ Slack連動バックエンド
 * ============================================================================
 * フロント: https://hasegawa212.github.io/ma-furikomi/shigagin/
 * 送信先  : Slack #21_住宅ローン審査報告（チャンネルID: C0AT4FQ4SQP）
 *
 * ■ スクリプトプロパティ（このプロジェクト専用）
 *   SLACK_BOT_TOKEN      … xoxb-...（推奨。チャンネルを指定して投稿できる）
 *   SLACK_WEBHOOK_URL    … Incoming Webhook（#21 用に作成したもののみ。チャンネル固定）
 *   LOG_SPREADSHEET_ID   … 設定した場合だけ受付ログをスプレッドシートへ1行追記
 *   FORM_KEY             … 任意。設定すると送信時に合言葉（payload.key）が必要になる
 *
 * ■ 公開
 *   ウェブアプリとして「全員」アクセス可でデプロイする（フロントは静的HTMLのため）。
 *   秘密情報はこのスクリプトプロパティだけに置き、HTML/JSには絶対に埋め込まない。
 * ============================================================================
 */

var APP_ID_ = 'shigagin-form';
var VERSION_ = '1.1.0';
var CHANNEL_ID_ = 'C0AT4FQ4SQP';
var CHANNEL_NAME_ = '#21_住宅ローン審査報告';
var REFORM_CHANNEL_ID_ = 'C0ARWPK5S0M';
var REFORM_CHANNEL_NAME_ = '#01_自社リフォーム案件';
var TARGET_CHANNELS_ = [
  { id: CHANNEL_ID_, name: CHANNEL_NAME_, webhookProp: 'SLACK_WEBHOOK_URL' },
  { id: REFORM_CHANNEL_ID_, name: REFORM_CHANNEL_NAME_, webhookProp: 'SLACK_WEBHOOK_URL_REFORM' }
];
var MAX_BLOCKS_ = 50;        // Slack の blocks 上限
var SECTION_CHARS_ = 2900;   // section text の上限3000に対する安全値
var TEXT_CHARS_ = 39000;     // text の上限40000に対する安全値

var PRODUCTS_ = {
  collateral: '不動産担保型',
  free: 'フリーローン',
  home: 'リフォームローン'
};

/* ============================================================
 * HTTP エンドポイント
 * ============================================================ */

function doGet(e) {
  return jsonOut_({
    ok: true,
    service: APP_ID_,
    version: VERSION_,
    channel: CHANNEL_NAME_,
    channelId: CHANNEL_ID_,
    channels: TARGET_CHANNELS_.map(function (c) { return c.name; }),
    channelIds: TARGET_CHANNELS_.map(function (c) { return c.id; }),
    time: nowIso_()
  });
}

function doPost(e) {
  var payload;
  try {
    payload = parsePayload_(e);
  } catch (err) {
    return jsonOut_({ ok: false, code: 'bad_request', message: '送信データを読み取れませんでした（' + err + '）' });
  }

  var v = validatePayload_(payload);
  if (!v.ok) {
    return jsonOut_({ ok: false, code: 'invalid_payload', message: v.message, errors: v.errors });
  }

  var keyErr = checkKey_(payload);
  if (keyErr) {
    return jsonOut_({ ok: false, code: 'key_required', message: keyErr });
  }

  var msg;
  try {
    msg = buildMessage_(payload);
  } catch (err2) {
    return jsonOut_({ ok: false, code: 'format_error', message: 'Slack投稿文の作成に失敗しました（' + err2 + '）' });
  }

  var sent;
  try {
    sent = postToSlack_(msg);
  } catch (err3) {
    return jsonOut_({
      ok: false,
      code: 'slack_error',
      message: 'Slackへの送信に失敗しました（' + (err3 && err3.message ? err3.message : err3) + '）'
    });
  }

  try {
    logToSheet_(payload, sent);
  } catch (err4) {
    // ログ失敗は送信成功を妨げない
    Logger.log('受付ログ追記に失敗: ' + err4);
  }

  var okNames = (sent.results || []).filter(function (r) { return r.ok; }).map(function (r) { return r.name; });
  var ngNames = (sent.results || []).filter(function (r) { return !r.ok; }).map(function (r) { return r.name + '（' + r.error + '）'; });
  var summaryMsg = okNames.join(' / ') + ' へ送信しました';
  if (ngNames.length) summaryMsg += '（※失敗: ' + ngNames.join('、') + '）';

  return jsonOut_({
    ok: true,
    service: APP_ID_,
    channel: okNames.join(', ') || CHANNEL_NAME_,
    channelId: sent.channel || CHANNEL_ID_,
    channels: sent.results || [],
    ts: sent.ts || '',
    itemCount: msg.itemCount,
    via: sent.via,
    time: nowIso_(),
    message: summaryMsg
  });
}

/* ============================================================
 * 入力の取り込み・検証
 * ============================================================ */

function parsePayload_(e) {
  var raw = '';
  if (e && e.postData && e.postData.contents) raw = e.postData.contents;
  else if (e && e.parameter && e.parameter.payload) raw = e.parameter.payload;
  if (!raw) throw new Error('本文が空です');
  var p = JSON.parse(raw);
  if (!p || typeof p !== 'object') throw new Error('JSONオブジェクトではありません');
  return p;
}

function validatePayload_(p) {
  var errors = [];
  if (!p || typeof p !== 'object') {
    return { ok: false, message: '送信データが不正です', errors: ['payload is not an object'] };
  }
  if (p.app && p.app !== APP_ID_) {
    errors.push('app が ' + APP_ID_ + ' ではありません（' + p.app + '）');
  }
  if (!p.product || !PRODUCTS_[p.product]) {
    errors.push('商品（product）が不正です: ' + (p.product || '未設定'));
  }
  var staff = String(p.staff || '').trim();
  var caseName = String(p.caseName || '').trim();
  if (!staff) errors.push('担当営業（staff）が空です');
  if (!caseName) errors.push('案件名（caseName）が空です');

  if (!p.groups || !Array.isArray(p.groups) || p.groups.length === 0) {
    errors.push('入力内容（groups）が空です');
  } else {
    var count = 0;
    for (var i = 0; i < p.groups.length; i++) {
      var g = p.groups[i] || {};
      if (!g.title) errors.push('groups[' + i + '].title が空です');
      if (!g.items || !Array.isArray(g.items) || g.items.length === 0) {
        errors.push('groups[' + i + '].items が空です');
      } else {
        for (var j = 0; j < g.items.length; j++) {
          var it = g.items[j];
          if (!it || !Array.isArray(it) || it.length < 2) {
            errors.push('groups[' + i + '].items[' + j + '] の形式が不正です');
            continue;
          }
          if (String(it[0] || '').trim() === '') errors.push('groups[' + i + '].items[' + j + '] の項目名が空です');
          count++;
        }
      }
    }
    if (count === 0) errors.push('入力項目が0件です');
  }

  if (errors.length) {
    return { ok: false, message: '入力内容に不備があります: ' + errors.join(' / '), errors: errors };
  }
  return { ok: true, message: '', errors: [] };
}

function checkKey_(p) {
  var need = prop_('FORM_KEY', '');
  if (!need) return '';
  var got = String((p && p.key) || '');
  if (got !== need) return '送信には合言葉（FORM_KEY）が必要です。URLに ?key=… を付けて開き直してください。';
  return '';
}

/* ============================================================
 * Slack 投稿文の組み立て
 * ============================================================ */

function escapeMrkdwn_(s) {
  return String(s == null ? '' : s)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function shorten_(s, max) {
  var t = String(s == null ? '' : s);
  return t.length <= max ? t : t.slice(0, max - 1) + '…';
}

function buildMessage_(p) {
  var productLabel = PRODUCTS_[p.product] || String(p.product || '不明');
  var staff = String(p.staff || '').trim();
  var caseName = String(p.caseName || '').trim();
  var memo = String(p.memo || '').trim();
  var submitted = String(p.submittedAt || nowIso_());
  var submittedJp = jpTime_(submitted);

  var headLines = [];
  headLines.push('*商品*：' + escapeMrkdwn_(productLabel));
  headLines.push('*担当営業*：' + escapeMrkdwn_(staff));
  headLines.push('*案件名*：' + escapeMrkdwn_(shorten_(caseName, 200)));
  if (memo) headLines.push('*補足メモ*：' + escapeMrkdwn_(shorten_(memo, 400)));
  headLines.push('*送信*：' + escapeMrkdwn_(submittedJp));

  var blocks = [];
  blocks.push({ type: 'header', text: { type: 'plain_text', text: shorten_('🏦 滋賀銀 仮審査申込（社内フォーム）', 148), emoji: true } });
  blocks.push({ type: 'section', text: { type: 'mrkdwn', text: headLines.join('\n') } });
  blocks.push({ type: 'divider' });

  var textLines = [];
  textLines.push('🏦 滋賀銀 仮審査申込（社内フォーム）');
  textLines.push('商品：' + productLabel);
  textLines.push('担当：' + staff + '／案件：' + caseName);
  if (memo) textLines.push('メモ：' + memo);
  textLines.push('送信：' + submittedJp);
  textLines.push('');

  var itemCount = 0;
  var groups = p.groups || [];
  var dropped = 0;
  for (var i = 0; i < groups.length; i++) {
    var g = groups[i] || {};
    var title = String(g.title || '');
    var items = g.items || [];
    if (title === '社内管理') continue; // 先頭の見出しに集約済み
    var lines = [];
    for (var j = 0; j < items.length; j++) {
      var lab = String(items[j][0] || '');
      var val = String(items[j][1] == null ? '' : items[j][1]);
      itemCount++;
      lines.push('・' + escapeMrkdwn_(lab) + '：' + escapeMrkdwn_(val));
    }
    if (!lines.length) continue;

    textLines.push('■ ' + title);
    for (var k = 0; k < lines.length; k++) textLines.push(lines[k]);
    textLines.push('');

    // section は3000文字上限 → 分割して積む
    var chunks = splitLines_(lines, SECTION_CHARS_ - title.length - 8);
    for (var c = 0; c < chunks.length; c++) {
      if (blocks.length >= MAX_BLOCKS_ - 2) { dropped++; continue; }
      blocks.push({
        type: 'section',
        text: { type: 'mrkdwn', text: shorten_('*' + escapeMrkdwn_(title) + '*\n' + chunks[c], SECTION_CHARS_) }
      });
    }
  }

  if (dropped > 0) {
    blocks.push({
      type: 'section',
      text: { type: 'mrkdwn', text: '…項目が多く、' + dropped + '件のセクションを省略しました。全項目はフォームの「全部コピー」で確認してください。' }
    });
  }
  blocks.push({ type: 'context', elements: [{ type: 'mrkdwn', text: '滋賀銀行の本番フォームへの転記をお願いします（社内用フォームからの自動投稿）' }] });

  var text = textLines.join('\n');
  if (text.length > TEXT_CHARS_) {
    text = text.slice(0, TEXT_CHARS_ - 20) + '\n…（以下省略）';
  }
  return { text: text, blocks: blocks, itemCount: itemCount, productLabel: productLabel };
}

function splitLines_(lines, limit) {
  var out = [];
  var buf = [];
  var len = 0;
  for (var i = 0; i < lines.length; i++) {
    var l = String(lines[i]);
    if (len + l.length + 1 > limit && buf.length) {
      out.push(buf.join('\n'));
      buf = [];
      len = 0;
    }
    buf.push(l);
    len += l.length + 1;
  }
  if (buf.length) out.push(buf.join('\n'));
  return out.length ? out : ['（項目なし）'];
}

/* ============================================================
 * Slack 送信（Bot Token 優先 → Incoming Webhook、#21＋#01 両方へ送信）
 * ============================================================ */

function postToSlack_(msg) {
  var token = prop_('SLACK_BOT_TOKEN', '');
  var results = [];
  var firstOk = null;

  if (token) {
    for (var i = 0; i < TARGET_CHANNELS_.length; i++) {
      var target = TARGET_CHANNELS_[i];
      try {
        var res = UrlFetchApp.fetch('https://slack.com/api/chat.postMessage', {
          method: 'post',
          contentType: 'application/json; charset=utf-8',
          headers: { Authorization: 'Bearer ' + token },
          payload: JSON.stringify({
            channel: target.id,
            text: msg.text,
            blocks: msg.blocks,
            unfurl_links: false,
            unfurl_media: false
          }),
          muteHttpExceptions: true
        });
        var body = res.getContentText();
        var obj = null;
        try { obj = JSON.parse(body); } catch (e) { obj = null; }
        if (!obj) throw new Error('HTTP ' + res.getResponseCode() + ': ' + String(body).slice(0, 120));
        if (obj.ok !== true) throw new Error(obj.error || String(body).slice(0, 120));
        var rec = { ok: true, id: target.id, name: target.name, ts: obj.ts || '', channel: obj.channel || target.id, via: 'bot' };
        results.push(rec);
        if (!firstOk) firstOk = rec;
      } catch (err) {
        results.push({ ok: false, id: target.id, name: target.name, error: err && err.message ? err.message : String(err), via: 'bot' });
      }
    }
    if (!firstOk) {
      throw new Error(results.map(function (r) { return r.name + ': ' + r.error; }).join(' / '));
    }
    return { ts: firstOk.ts, channel: firstOk.channel, via: 'bot', results: results };
  }

  var anyHook = false;
  for (var j = 0; j < TARGET_CHANNELS_.length; j++) {
    var tgt = TARGET_CHANNELS_[j];
    var hook = prop_(tgt.webhookProp, '');
    if (!hook) continue;
    anyHook = true;
    try {
      var r2 = UrlFetchApp.fetch(hook, {
        method: 'post',
        contentType: 'application/json; charset=utf-8',
        payload: JSON.stringify({ text: msg.text, blocks: msg.blocks }),
        muteHttpExceptions: true
      });
      var code = r2.getResponseCode();
      if (code < 200 || code >= 300) throw new Error('HTTP ' + code);
      var rec2 = { ok: true, id: tgt.id, name: tgt.name, ts: '', channel: tgt.id, via: 'webhook' };
      results.push(rec2);
      if (!firstOk) firstOk = rec2;
    } catch (err2) {
      results.push({ ok: false, id: tgt.id, name: tgt.name, error: err2 && err2.message ? err2.message : String(err2), via: 'webhook' });
    }
  }
  if (!anyHook) {
    throw new Error('SLACK_BOT_TOKEN も SLACK_WEBHOOK_URL も未設定です（スクリプトプロパティを確認してください）');
  }
  if (!firstOk) {
    throw new Error(results.map(function (r) { return r.name + ': ' + r.error; }).join(' / '));
  }
  return { ts: '', channel: firstOk.channel, via: 'webhook', results: results };
}

/* ============================================================
 * 受付ログ（LOG_SPREADSHEET_ID 設定時のみ）
 * ============================================================ */

function logToSheet_(payload, sent) {
  var id = prop_('LOG_SPREADSHEET_ID', '');
  if (!id) return;
  var ss = SpreadsheetApp.openById(id);
  var sh = ss.getSheetByName('受付ログ') || ss.insertSheet('受付ログ');
  if (sh.getLastRow() === 0) {
    sh.appendRow(['受信日時', '商品', '担当営業', '案件名', '補足メモ', '項目数', 'Slack ts', 'JSON']);
  }
  sh.appendRow([
    nowIso_(),
    PRODUCTS_[payload.product] || payload.product || '',
    payload.staff || '',
    payload.caseName || '',
    payload.memo || '',
    (function () {
      var n = 0;
      (payload.groups || []).forEach(function (g) { n += (g.items || []).length; });
      return n;
    })(),
    sent && sent.ts ? sent.ts : '',
    JSON.stringify(payload.groups || [])
  ]);
}

/* ============================================================
 * 小物
 * ============================================================ */

function prop_(k, d) {
  var v = PropertiesService.getScriptProperties().getProperty(k);
  return (v === null || v === '') ? (d || '') : v;
}

function nowIso_() {
  return Utilities.formatDate(new Date(), 'Asia/Tokyo', "yyyy-MM-dd'T'HH:mm:ss");
}

function jpTime_(iso) {
  var s = String(iso || '');
  var m = s.match(/^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/);
  if (!m) return s;
  return m[1] + '/' + m[2] + '/' + m[3] + ' ' + m[4] + ':' + m[5];
}

function jsonOut_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}

/* ============================================================
 * GAS 単体テスト（エディタで runAllTests を実行）
 * ============================================================ */

function samplePayload_() {
  return {
    app: 'shigagin-form',
    version: VERSION_,
    product: 'home',
    productLabel: 'リフォームローン',
    productName: 'ジャストサポート（住宅関連・無担保）',
    staff: '長谷川',
    caseName: '山田太郎様／新宿区◯◯マンション リフォーム',
    memo: '事前相談済み・22日連絡希望',
    submittedAt: '2026-12-14T08:30:00+09:00',
    itemCount: 3,
    groups: [
      { title: '社内管理', items: [['担当営業', '長谷川'], ['案件名・顧客メモ', '山田太郎様／新宿区◯◯マンション リフォーム']] },
      { title: 'お申込人について', items: [['姓', '山田'], ['名', '太郎']] },
      { title: 'お申込内容', items: [['ご希望金額', '500万円'], ['お借入期間', '10年（0カ月）']] }
    ]
  };
}

function runAllTests() {
  var t = newTestRunner_();

  // --- validatePayload_ ---
  t.eq('validate: 正常ペイロードはok', validatePayload_(samplePayload_()).ok, true, '');

  var p1 = samplePayload_(); p1.staff = '';
  var v1 = validatePayload_(p1);
  t.eq('validate: 担当営業が空ならNG', v1.ok, false, '');
  t.contains('validate: 担当営業NGのメッセージ', v1.message, '担当営業');

  var p2 = samplePayload_(); p2.caseName = '   ';
  var v2 = validatePayload_(p2);
  t.eq('validate: 案件名が空白だけならNG', v2.ok, false, '');

  var p3 = samplePayload_(); p3.groups = [];
  t.eq('validate: groups空はNG', validatePayload_(p3).ok, false, '');

  var p4 = samplePayload_(); p4.product = 'unknown';
  t.eq('validate: 商品が不明ならNG', validatePayload_(p4).ok, false, '');

  var p5 = samplePayload_(); p5.groups = [{ title: 'A', items: [['のみ']] }];
  t.eq('validate: itemsの形式不正はNG', validatePayload_(p5).ok, false, '');

  var p6 = samplePayload_(); p6.app = 'other-app';
  t.eq('validate: app違いはNG', validatePayload_(p6).ok, false, '');

  // --- buildMessage_ ---
  var m = buildMessage_(samplePayload_());
  t.contains('message: 商品名', m.text, 'リフォームローン');
  t.contains('message: 担当営業', m.text, '担当：長谷川');
  t.contains('message: 案件名', m.text, '山田太郎様');
  t.contains('message: 補足メモ', m.text, '22日連絡希望');
  t.contains('message: セクション見出し', m.text, '■ お申込内容');
  t.contains('message: 項目行', m.text, '・ご希望金額：500万円');
  t.eq('message: 社内管理は本文で重複しない', m.text.indexOf('■ 社内管理') === -1, true, '');
  t.eq('message: itemCount', m.itemCount, 4, '');
  t.eq('message: blocksは上限内', m.blocks.length <= MAX_BLOCKS_, true, 'blocks=' + m.blocks.length);
  t.eq('message: 先頭はheader', m.blocks[0].type, 'header', '');
  t.eq('message: 末尾はcontext', m.blocks[m.blocks.length - 1].type, 'context', '');

  // --- エスケープ ---
  t.eq('escape: &<>を無害化', escapeMrkdwn_('A&B<C>D'), 'A&amp;B&lt;C&gt;D', '');
  var pe = samplePayload_();
  pe.groups.push({ title: 'X', items: [['メモ', '<script>&']] });
  var me = buildMessage_(pe);
  t.eq('message: 危険文字はそのまま出ない', me.text.indexOf('<script>') === -1 && me.text.indexOf('&lt;script&gt;') !== -1, true, '');

  // --- 大量項目でも壊れない ---
  var big = samplePayload_();
  var many = [];
  for (var i = 0; i < 200; i++) many.push(['項目' + i, '値' + i]);
  big.groups.push({ title: '大量', items: many });
  var mb = buildMessage_(big);
  t.eq('big: blocks上限内', mb.blocks.length <= MAX_BLOCKS_, true, 'blocks=' + mb.blocks.length);
  var over = 0;
  mb.blocks.forEach(function (b) {
    if (b.type === 'section' && b.text && b.text.text.length > SECTION_CHARS_) over++;
  });
  t.eq('big: section文字数上限内', over, 0, 'over=' + over);
  t.eq('big: text長上限内', mb.text.length <= TEXT_CHARS_, true, 'len=' + mb.text.length);

  // --- 合言葉（FORM_KEY未設定なら素通り） ---
  t.eq('key: 未設定なら通す', checkKey_(samplePayload_()), '', '');

  // --- doGet ヘルスチェック ---
  var g = JSON.parse(doGet({}).getContent());
  t.eq('doGet: ok', g.ok, true, '');
  t.eq('doGet: service', g.service, APP_ID_, '');
  t.eq('doGet: channel', g.channelId, CHANNEL_ID_, '');
  t.eq('doGet: 2 channels configured', g.channelIds && g.channelIds.length === 2, true, '');
  t.eq('doGet: reform channel included', g.channelIds && g.channelIds.indexOf(REFORM_CHANNEL_ID_) !== -1, true, '');

  var report = t.report();
  Logger.log(report);
  return t.summary();
}

function newTestRunner_() {
  var results = [];
  function rec(name, pass, detail) {
    results.push({ name: name, pass: pass, detail: detail || '' });
    if (!pass) Logger.log('NG: ' + name + (detail ? ' — ' + detail : ''));
  }
  return {
    eq: function (name, actual, expected, detail) {
      rec(name, actual === expected, 'actual=' + actual + ' expected=' + expected + (detail ? ' ' + detail : ''));
    },
    contains: function (name, hay, needle) {
      rec(name, String(hay).indexOf(needle) !== -1, 'needle=' + needle);
    },
    report: function () {
      var lines = ['=== shigagin-form テスト結果 ==='];
      results.forEach(function (r) { lines.push((r.pass ? 'PASS' : 'NG  ') + '  ' + r.name + (r.pass ? '' : '  [' + r.detail + ']')); });
      var pass = results.filter(function (r) { return r.pass; }).length;
      lines.push('--- ' + pass + ' / ' + results.length + ' passed ---');
      return lines.join('\n');
    },
    summary: function () {
      var pass = results.filter(function (r) { return r.pass; }).length;
      return { total: results.length, passed: pass, failed: results.length - pass, results: results };
    }
  };
}
