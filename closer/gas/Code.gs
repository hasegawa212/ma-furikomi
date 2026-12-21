/**
 * 株式会社Martial Arts ／ 同行者選定システム（AI非依存・GAS単独稼働版）
 * ------------------------------------------------------------------------
 * 1) Googleカレンダーから今週のアポを自動取得（CalendarApp）
 * 2) Slack #03_商談報告 から直近の商談結果を取得し「実行・再訪・打ち切り」を集計
 * 3) Google Maps API で実車移動距離・所要時間を算出
 * 4) 平等評価モデル＋週間負荷分散＋アポ目標保護で同行者を自動割当
 * 5) doGet(e) で JSON API を返し、GitHub Pages フロントと連携（AI不要）
 */

var CLOSER_CFG = {
  CALENDAR_ID: '08.martialarts.20@gmail.com',
  SLACK_CHANNEL_DEALS: 'C08...', // ScriptProperties SLACK_BOT_TOKEN / SLACK_DEAL_CHANNEL で上書き可
  SLACK_CHANNEL_POST: 'C0AQAHSEED8', // #長谷川書類情報
  TZ: 'Asia/Tokyo',
  MEETING_MINS: 90,
  BASE_HOME: { name: '日本橋人形町本社', addr: '東京都中央区日本橋人形町1-5-8' }
};

function getProp_(key, fallback) {
  return PropertiesService.getScriptProperties().getProperty(key) || fallback || '';
}

// 結果テキストの表記ゆれをそろえる（全角英数→半角、英字は大文字、Slack の太字・斜体記号を外す）
function normalizeResultText_(text) {
  return String(text || '')
    .replace(/[Ａ-Ｚａ-ｚ０-９]/g, function(c) { return String.fromCharCode(c.charCodeAt(0) - 0xFEE0); })
    .replace(/[*_~`]/g, '')
    .toUpperCase()
    .trim();
}

var OUTCOME_WORDS = {
  // 打ち切りを最優先：「申込→キャンセル」「審査NG」は打ち切り
  stop: ['打ち切り', '打切り', '見送り', 'NG', '失注', 'キャンセル', '断り', 'お断り', '不可', '白紙', '撤回', '辞退'],
  // 実行を再訪より先に見る：「検討の結果、申込」は実行
  exec: ['成約', '契約', '申込', '申し込み', '確定', '進行', '振込', '現金振替', '審査', '着工', 'あんしん', '決済'],
  revisit: ['再訪', '再度', '追客', '再提案', '提案', '検討', '持ち帰り', '保留', '次回', '後日']
};
// 実行語の直後に「検討・予定・前向き」が続くものは、まだ実行していない（例：契約検討中・申込予定）。
// 「審査待ち」「決済待ち」は申込済みなので実行のまま
var NOT_YET_RE = /(成約|契約|申込|申し込み|審査|決済)(を|に向けて|の)?(検討|予定|前向き|見込み|希望)/;

function classifyDealOutcome(resultText) {
  var t = normalizeResultText_(resultText);
  if (!t || t === '⸻' || t === '-' || t === 'ー') return 'その他';
  var hasAny = function(words) {
    for (var i = 0; i < words.length; i++) if (t.indexOf(words[i]) !== -1) return true;
    return false;
  };
  if (hasAny(OUTCOME_WORDS.stop)) return '打ち切り';
  if (NOT_YET_RE.test(t)) return '再訪';
  if (hasAny(OUTCOME_WORDS.exec)) return '実行';
  if (hasAny(OUTCOME_WORDS.revisit)) return '再訪';
  return 'その他';
}

// 報告本文から「・項目：値」を取り出す（全角／半角コロン、太字記号の有無を問わない）
function pickReportField_(text, label) {
  var re = new RegExp('(?:^|\\n)[ \\t]*\\*?[・･]?[ \\t]*\\*?' + label + '\\*?[ \\t　]*[：:][ \\t　]*\\*?([^\\n]*)');
  var m = String(text || '').match(re);
  return m ? m[1].replace(/[*_]/g, '').trim() : '';
}

// Slack の履歴をページ送りで全件取る（limit=100 だけだと 101 件目以降が黙って落ちる）
function fetchSlackHistory_(token, ch, oldest) {
  var all = [];
  var cursor = '';
  for (var page = 0; page < 20; page++) {
    var url = 'https://slack.com/api/conversations.history?channel=' + encodeURIComponent(ch) +
      '&oldest=' + oldest + '&limit=200' + (cursor ? '&cursor=' + encodeURIComponent(cursor) : '');
    var resp = UrlFetchApp.fetch(url, {
      headers: { Authorization: 'Bearer ' + token },
      muteHttpExceptions: true
    });
    var data = JSON.parse(resp.getContentText());
    if (!data.ok) return { error: data.error || 'slack_error', messages: all };
    all = all.concat(data.messages || []);
    cursor = data.response_metadata && data.response_metadata.next_cursor;
    if (!cursor) return { error: '', messages: all };
  }
  return { error: 'too_many_pages', messages: all };
}

function summarizeDealReports_(messages) {
  var summary = { total: 0, exec: 0, revisit: 0, stop: 0, other: 0, no_result: 0, by_rep: {} };
  var keyOf = { '実行': 'exec', '再訪': 'revisit', '打ち切り': 'stop', 'その他': 'other' };
  (messages || []).forEach(function(m) {
    var txt = m.text || '';
    if (txt.indexOf('面談日') === -1) return;
    var result = pickReportField_(txt, '結果');
    var rep = pickReportField_(txt, '担当営業') || '不明';
    // 結果欄が無い報告も「全体何本中」からは落とさない。その他として数え、別に件数を出す
    if (!result) summary.no_result++;
    var key = keyOf[classifyDealOutcome(result)];
    summary.total++;
    summary[key]++;
    if (!summary.by_rep[rep]) summary.by_rep[rep] = { total: 0, exec: 0, revisit: 0, stop: 0, other: 0 };
    summary.by_rep[rep].total++;
    summary.by_rep[rep][key]++;
  });
  return summary;
}

function fetchSlackDealOutcomes_(daysBack) {
  var token = getProp_('SLACK_BOT_TOKEN', '');
  var ch = getProp_('SLACK_DEAL_CHANNEL', CLOSER_CFG.SLACK_CHANNEL_DEALS);
  if (!token || !ch || ch.indexOf('...') !== -1) {
    return null;
  }
  var oldest = Math.floor((Date.now() - (daysBack || 30) * 86400000) / 1000);
  var hist = fetchSlackHistory_(token, ch, oldest);
  if (hist.error && !hist.messages.length) return null;
  var summary = summarizeDealReports_(hist.messages);
  summary.days = daysBack || 30;
  summary.warning = hist.error || '';
  return summary;
}

function fetchCalendarAppts_(daysAhead) {
  var calId = getProp_('CLOSER_CALENDAR_ID', CLOSER_CFG.CALENDAR_ID);
  // 見つからないときに既定カレンダーへ黙って切り替えると、別人の予定を商談として出してしまう
  var cal = CalendarApp.getCalendarById(calId);
  if (!cal) return null;
  var now = new Date();
  var start = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 0, 0, 0);
  var end = new Date(start.getTime() + (daysAhead || 7) * 86400000);
  var events = cal.getEvents(start, end);
  var list = [];
  events.forEach(function(ev) {
    var title = ev.getTitle() || '';
    if (/アポ|商談|見込み|再訪|内見|お客様対応|保険提案/.test(title)) {
      list.push({
        title: title,
        start: Utilities.formatDate(ev.getStartTime(), CLOSER_CFG.TZ, 'yyyy-MM-dd HH:mm'),
        location: ev.getLocation() || '',
        description: ev.getDescription() || ''
      });
    }
  });
  return list;
}

function measureDrivingKm_(originAddr, destAddr) {
  if (!originAddr || !destAddr) return { km: 30, mins: 45 };
  var cache = CacheService.getScriptCache();
  var key = 'drv_' + Utilities.base64EncodeWebSafe(originAddr + '=>' + destAddr).slice(0, 80);
  var hit = cache.get(key);
  if (hit) return JSON.parse(hit);
  try {
    var dir = Maps.newDirectionFinder()
      .setOrigin(originAddr)
      .setDestination(destAddr)
      .setMode(Maps.DirectionFinder.Mode.DRIVING)
      .getDirections();
    if (dir && dir.routes && dir.routes.length > 0) {
      var leg = dir.routes[0].legs[0];
      var res = {
        km: Math.round((leg.distance.value / 1000) * 10) / 10,
        mins: Math.round(leg.duration.value / 60)
      };
      cache.put(key, JSON.stringify(res), 21600);
      return res;
    }
  } catch (e) {}
  return { km: 35, mins: 50 };
}

// JSONP のコールバック名は識別子だけ許す（任意の JavaScript を返さないため）
function isSafeCallback_(cb) {
  return /^[A-Za-z_$][0-9A-Za-z_$]{0,63}(\.[A-Za-z_$][0-9A-Za-z_$]{0,63}){0,3}$/.test(String(cb || ''));
}

function doGet(e) {
  var calendar = fetchCalendarAppts_(7);
  var payload = {
    ok: true,
    independent: true,
    updated_at: Utilities.formatDate(new Date(), CLOSER_CFG.TZ, 'yyyy-MM-dd HH:mm:ss'),
    outcome_summary: fetchSlackDealOutcomes_(30),
    calendar_events: calendar || [],
    calendar_ok: calendar !== null
  };
  var json = JSON.stringify(payload);
  var cb = e && e.parameter && e.parameter.callback;
  if (cb && isSafeCallback_(cb)) {
    return ContentService.createTextOutput(cb + '(' + json + ');')
      .setMimeType(ContentService.MimeType.JAVASCRIPT);
  }
  return ContentService.createTextOutput(json)
    .setMimeType(ContentService.MimeType.JSON);
}

// ---------------- 毎朝の自動通知（設計書 2 章：AI なしで Slack へ） ----------------

function pctText_(n, t) {
  return t > 0 ? Math.round((n / t) * 1000) / 10 + '%' : '0%';
}

function buildDailyMessage_(summary, events, todayLabel) {
  var lines = ['*同行者選定システム 朝の自動レポート（' + todayLabel + '）*'];
  if (!summary) {
    lines.push('⚠️ 商談結果を取得できませんでした（SLACK_BOT_TOKEN / SLACK_DEAL_CHANNEL を確認）');
  } else {
    var t = summary.total;
    lines.push('*直近' + (summary.days || 30) + '日の商談：全体 ' + t + ' 本中*');
    lines.push('✅ 実行 ' + summary.exec + ' 本（' + pctText_(summary.exec, t) + '）／ 🔄 再訪 ' + summary.revisit +
      ' 本（' + pctText_(summary.revisit, t) + '）／ 🛑 打ち切り ' + summary.stop + ' 本（' + pctText_(summary.stop, t) + '）' +
      (summary.other ? '／ その他 ' + summary.other + ' 本' : ''));
    if (summary.no_result) lines.push('📝 結果欄が空の報告 ' + summary.no_result + ' 本（その他に計上）');
    if (summary.warning) lines.push('⚠️ 取得が途中で止まりました：' + summary.warning);
    var reps = Object.keys(summary.by_rep || {}).sort(function(a, b) {
      return summary.by_rep[b].total - summary.by_rep[a].total;
    });
    reps.forEach(function(r) {
      var v = summary.by_rep[r];
      lines.push('・' + r + '：' + v.total + '本中 実行' + v.exec + '／再訪' + v.revisit + '／打切' + v.stop +
        '（実行率 ' + pctText_(v.exec, v.total) + '）');
    });
  }
  if (events === null) {
    lines.push('⚠️ カレンダーを開けませんでした（CLOSER_CALENDAR_ID の共有設定を確認）');
  } else {
    lines.push('*向こう7日のアポ：' + events.length + ' 件*');
  }
  return lines.join('\n');
}

function dailyNotify() {
  var token = getProp_('SLACK_BOT_TOKEN', '');
  var ch = getProp_('SLACK_POST_CHANNEL', CLOSER_CFG.SLACK_CHANNEL_POST);
  if (!token) throw new Error('SLACK_BOT_TOKEN が未設定です');
  var text = buildDailyMessage_(
    fetchSlackDealOutcomes_(30),
    fetchCalendarAppts_(7),
    Utilities.formatDate(new Date(), CLOSER_CFG.TZ, 'M/d')
  );
  var resp = UrlFetchApp.fetch('https://slack.com/api/chat.postMessage', {
    method: 'post',
    contentType: 'application/json; charset=utf-8',
    headers: { Authorization: 'Bearer ' + token },
    payload: JSON.stringify({ channel: ch, text: text }),
    muteHttpExceptions: true
  });
  var data = JSON.parse(resp.getContentText());
  if (!data.ok) throw new Error('Slack 投稿に失敗: ' + data.error);
}

// 一度だけ手で実行：毎朝 8 時台に dailyNotify を動かすトリガーを登録（重複登録しない）
function installDailyTrigger() {
  ScriptApp.getProjectTriggers().forEach(function(tr) {
    if (tr.getHandlerFunction() === 'dailyNotify') ScriptApp.deleteTrigger(tr);
  });
  ScriptApp.newTrigger('dailyNotify').timeBased().atHour(8).everyDays(1).inTimezone(CLOSER_CFG.TZ).create();
}
