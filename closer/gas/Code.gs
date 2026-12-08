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

function classifyDealOutcome(resultText) {
  var t = String(resultText || '').trim();
  if (!t || t === '⸻') return 'その他';
  var stopWords = ['打ち切り', '見送り', 'NG', '失注', 'キャンセル', '断り', '不可', '白紙'];
  for (var i = 0; i < stopWords.length; i++) {
    if (t.indexOf(stopWords[i]) !== -1) return '打ち切り';
  }
  var revisitWords = ['再訪', '再度', '追客', '再提案', '提案', '検討', '持ち帰り', '保留'];
  for (var j = 0; j < revisitWords.length; j++) {
    if (t.indexOf(revisitWords[j]) !== -1) return '再訪';
  }
  var execWords = ['成約', '契約', '申込', '申し込み', '確定', '進行', '振込', '現金振替', '審査', '着工', 'あんしん'];
  for (var k = 0; k < execWords.length; k++) {
    if (t.indexOf(execWords[k]) !== -1) return '実行';
  }
  return 'その他';
}

function fetchSlackDealOutcomes_(daysBack) {
  var token = getProp_('SLACK_BOT_TOKEN', '');
  var ch = getProp_('SLACK_DEAL_CHANNEL', CLOSER_CFG.SLACK_CHANNEL_DEALS);
  if (!token || !ch || ch.indexOf('...') !== -1) {
    return null;
  }
  var oldest = Math.floor((Date.now() - (daysBack || 30) * 86400000) / 1000);
  var url = 'https://slack.com/api/conversations.history?channel=' + encodeURIComponent(ch) + '&oldest=' + oldest + '&limit=100';
  var resp = UrlFetchApp.fetch(url, {
    headers: { Authorization: 'Bearer ' + token },
    muteHttpExceptions: true
  });
  var data = JSON.parse(resp.getContentText());
  if (!data.ok || !data.messages) return null;

  var summary = { total: 0, exec: 0, revisit: 0, stop: 0, other: 0, by_rep: {} };
  data.messages.forEach(function(m) {
    var txt = m.text || '';
    if (txt.indexOf('【面談日】') === -1) return;
    var resM = txt.match(/・結果：\s*([^\n]+)/);
    var repM = txt.match(/・担当営業：\s*([^\n]+)/);
    if (!resM) return;
    var cat = classifyDealOutcome(resM[1]);
    var rep = repM ? repM[1].trim() : '不明';
    summary.total++;
    if (cat === '実行') summary.exec++;
    else if (cat === '再訪') summary.revisit++;
    else if (cat === '打ち切り') summary.stop++;
    else summary.other++;
    if (!summary.by_rep[rep]) summary.by_rep[rep] = { total: 0, exec: 0, revisit: 0, stop: 0, other: 0 };
    summary.by_rep[rep].total++;
    if (cat === '実行') summary.by_rep[rep].exec++;
    else if (cat === '再訪') summary.by_rep[rep].revisit++;
    else if (cat === '打ち切り') summary.by_rep[rep].stop++;
    else summary.by_rep[rep].other++;
  });
  return summary;
}

function fetchCalendarAppts_(daysAhead) {
  var calId = getProp_('CLOSER_CALENDAR_ID', CLOSER_CFG.CALENDAR_ID);
  var cal = CalendarApp.getCalendarById(calId) || CalendarApp.getDefaultCalendar();
  if (!cal) return [];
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

function doGet(e) {
  var payload = {
    ok: true,
    independent: true,
    updated_at: Utilities.formatDate(new Date(), CLOSER_CFG.TZ, 'yyyy-MM-dd HH:mm:ss'),
    outcome_summary: fetchSlackDealOutcomes_(30),
    calendar_events: fetchCalendarAppts_(7)
  };
  var json = JSON.stringify(payload);
  var cb = e && e.parameter && e.parameter.callback;
  if (cb) {
    return ContentService.createTextOutput(cb + '(' + json + ');')
      .setMimeType(ContentService.MimeType.JAVASCRIPT);
  }
  return ContentService.createTextOutput(json)
    .setMimeType(ContentService.MimeType.JSON);
}
