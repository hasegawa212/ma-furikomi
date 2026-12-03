/* ============================================================
 * 案件相談シート 進捗ボード — 純粋ロジック（DOM非依存） v1.0.18
 *
 * 依存ゼロ・UMD。QuickJS / Node / ブラウザのどれでも動く。
 * 画面（board/index.html）はここだけを信頼して描画する。
 *
 * データ源は GAS（MA_案件相談シート_API）の GET ?action=... が返す
 *   { ok:true, items:[{submittedAt,noLabel,name,staff,companion,status,
 *                      ts04,ts05,fileCount,permalink04,businessOwner}] }
 * だけ。ミニアプリ・社内API・DBには一切依存しない。
 * ============================================================ */
(function (root, factory) {
  var api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.BoardLogic = api;
}(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  /* ---- 定数 ---- */
  var PERIOD_START = '2026-08';                 // 今期：2026年8月以降をボード対象にする
  var UNASSIGNED = '未割当';
  var ACTIONS = ['getBoardData', 'board'];      // 実装済み action を順に試す
  var STALE_MESSAGE = 'GAS側を最新コードへ更新すると自動集計が表示されます。';
  var ERROR_MESSAGE = '通信できませんでした。電波状況を確認して「更新」を押すか、再読み込みしてください。';

  var OWNERS = [
    { key: 'rinda', label: '嶺田', re: /嶺田/ },
    { key: 'yabu', label: '藪', re: /[藪薮]/ },
    { key: 'hasegawa-toru', label: '長谷川徹', re: /長谷川\s*徹/ },
    { key: 'unassigned', label: UNASSIGNED, re: null }
  ];
  var OWNER_LABELS = OWNERS.map(function (o) { return o.label; }).concat([UNASSIGNED]);

  var FILTERS = [
    { key: 'all', label: 'すべて' },
    { key: 'posted', label: '投稿完了' },
    { key: 'unassigned', label: '業務担当未割当' },
    { key: 'assigned', label: '業務担当確定' },
    { key: 'test', label: 'テスト' }
  ];

  function isArray(x) { return Object.prototype.toString.call(x) === '[object Array]'; }
  function str(x) { return x === null || x === undefined ? '' : String(x).trim(); }
  function pad2(n) { return (n < 10 ? '0' : '') + n; }

  /* ---- 日付：すべて文字列で扱い、new Date に依存しない ---- */
  var MONTHS = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12 };

  function mkDate(y, mo, d, hh, mi) {
    if (!(y >= 1900 && y <= 2200) || !(mo >= 1 && mo <= 12) || !(d >= 1 && d <= 31)) return null;
    var H = (hh === undefined || hh === null || hh === '') ? 0 : +hh;
    var M = (mi === undefined || mi === null || mi === '') ? 0 : +mi;
    if (!(H >= 0 && H < 24) || !(M >= 0 && M < 60)) { H = 0; M = 0; }
    return {
      iso: y + '-' + pad2(mo) + '-' + pad2(d),
      month: y + '-' + pad2(mo),
      day: y + '-' + pad2(mo) + '-' + pad2(d),
      sortKey: y + '-' + pad2(mo) + '-' + pad2(d) + ' ' + pad2(H) + ':' + pad2(M)
    };
  }

  function parseDate(v) {
    var s = str(v);
    if (!s) return null;
    var m;
    // 2026/12/03 19:39 ・ 2026-12-03T10:00:00.000Z ・ 2026/7/5
    m = s.match(/^(\d{4})[-\/](\d{1,2})[-\/](\d{1,2})(?:[T\s]+(\d{1,2}):(\d{2}))?/);
    if (m) return mkDate(+m[1], +m[2], +m[3], m[4], m[5]);
    // 2026年12月3日(木) 19:39
    m = s.match(/^(\d{4})年\s*(\d{1,2})月\s*(\d{1,2})日(?:[^\d]*(\d{1,2}):(\d{2}))?/);
    if (m) return mkDate(+m[1], +m[2], +m[3], m[4], m[5]);
    // Thu Dec 03 2026 03:56:00 GMT+0900 (Japan Standard Time) ＝ スプレッドシートの日付セル
    m = s.match(/^(?:[A-Za-z]{2,9},?\s+)?([A-Za-z]{3})[a-z]*\.?\s+(\d{1,2}),?\s+(\d{4})(?:\s+(\d{1,2}):(\d{2}))?/);
    if (m) {
      var mo = MONTHS[m[1].toLowerCase()];
      if (mo) return mkDate(+m[3], mo, +m[2], m[4], m[5]);
    }
    return null;
  }

  function monthLabel(key) {
    var m = String(key || '').match(/^(\d{4})-(\d{2})$/);
    if (!m) return String(key || '');
    return (+m[2]) + '月';
  }
  function monthLongLabel(key) {
    var m = String(key || '').match(/^(\d{4})-(\d{2})$/);
    if (!m) return String(key || '');
    return (+m[1]) + '年' + (+m[2]) + '月';
  }
  function todayMonth(today) {
    var d = parseDate(today);
    if (d) return d.month;
    // 引数が無いときだけ端末時計（JST）に頼る
    var now = new Date(Date.now() + 9 * 3600 * 1000);
    return now.getUTCFullYear() + '-' + pad2(now.getUTCMonth() + 1);
  }
  function todayIso(today) {
    var d = parseDate(today);
    if (d) return d.iso;
    var now = new Date(Date.now() + 9 * 3600 * 1000);
    return now.getUTCFullYear() + '-' + pad2(now.getUTCMonth() + 1) + '-' + pad2(now.getUTCDate());
  }

  /* ---- 業務担当者の表示名 ---- */
  function ownerLabel(v) {
    var s = str(v);
    if (!s) return UNASSIGNED;
    for (var i = 0; i < OWNERS.length; i++) {
      if (OWNERS[i].re && OWNERS[i].re.test(s)) return OWNERS[i].label;
    }
    return s;
  }

  function isTestStatus(status) {
    return /テスト/.test(str(status));
  }

  /* ---- 1件を正規化 ---- */
  function normalizeNo(label) {
    var s = str(label);
    var m = s.match(/(\d+)/);
    return m ? parseInt(m[1], 10) : 0;
  }

  function normalizeItem(raw) {
    var r = raw || {};
    if (r.__normalized) return r;   // 二重正規化しない（日付が消えるのを防ぐ）
    var submitted = parseDate(r.submittedAt);
    var no = normalizeNo(r.noLabel);
    return {
      __normalized: true,
      no: no,
      noLabel: no ? 'No.' + no : (str(r.noLabel) || 'No.—'),
      name: str(r.name),
      staff: str(r.staff),
      companion: str(r.companion) || '単独',
      status: str(r.status),
      isTest: isTestStatus(r.status),
      owner: ownerLabel(r.businessOwner),
      ownerRaw: str(r.businessOwner),
      permalink04: str(r.permalink04),
      ts04: str(r.ts04),
      ts05: str(r.ts05),
      fileCount: Number(r.fileCount || 0) || 0,
      date: submitted ? submitted.iso : '',
      month: submitted ? submitted.month : '',
      sortKey: submitted ? submitted.sortKey : ''
    };
  }

  /* ---- GAS 応答の解釈 ---- */
  function parseResponse(text) {
    var s = str(text);
    if (!s) {
      return { state: 'error', reason: 'empty', items: [], message: '応答が空でした。' + ERROR_MESSAGE,
        detail: '' };
    }
    var first = s.charAt(0);
    if (first !== '{' && first !== '[') {
      return { state: 'stale', reason: 'non-json', items: [], message: STALE_MESSAGE,
        detail: '応答がJSONではありませんでした（GASがHTMLのエラーページを返しています）。' };
    }
    var o;
    try { o = JSON.parse(s); } catch (e) {
      return { state: 'stale', reason: 'bad-json', items: [], message: STALE_MESSAGE,
        detail: '応答をJSONとして読めませんでした。' };
    }
    if (o && isArray(o.items)) {
      return { state: 'ok', reason: '', items: o.items.map(normalizeItem),
        message: '', detail: '', version: str(o.version) };
    }
    if (o && o.ok === false) {
      return { state: 'stale', reason: 'not-ok', items: [], message: STALE_MESSAGE,
        detail: 'GASの応答：' + (str(o.message) || 'ok=false') };
    }
    // 旧版GAS：どの action でも {ok:true, service, version, time} だけを返す
    return { state: 'stale', reason: 'no-items', items: [], message: STALE_MESSAGE,
      detail: 'GASの応答に items がありません' + (str(o && o.version) ? '（v' + str(o.version) + '）' : ''),
      version: str(o && o.version) };
  }

  /* ---- 検索 ---- */
  function squash(s) { return str(s).replace(/[\s\u3000]+/g, '').toLowerCase(); }

  function matchesQuery(item, query) {
    var q = squash(query);
    if (!q) return true;
    var it = item.noLabel ? item : normalizeItem(item);
    var hay = [it.noLabel, 'No.' + it.no, String(it.no), it.name, it.staff,
      it.companion, it.owner, it.ownerRaw, it.status].join(' ');
    if (squash(hay).indexOf(q) >= 0) return true;
    // 「425」で No.425 を拾う（数字は先頭一致ではなく部分一致で十分）
    return false;
  }

  /* ---- フィルタ ---- */
  function passesFilter(item, key) {
    var k = str(key) || 'all';
    if (k === 'all') return true;
    if (k === 'posted') return /投稿完了/.test(item.status);
    if (k === 'test') return item.isTest;
    if (k === 'assigned') return item.owner !== UNASSIGNED;
    if (k === 'unassigned') return item.owner === UNASSIGNED;
    return true;
  }

  function passesOwner(item, owner) {
    var o = str(owner);
    if (!o || o === 'all') return true;
    return item.owner === o;
  }

  function sortItems(items) {
    return items.slice().sort(function (a, b) {
      if (a.sortKey !== b.sortKey) return a.sortKey < b.sortKey ? 1 : -1;
      return b.no - a.no;
    });
  }

  function filterItems(items, opts) {
    var o = opts || {};
    var out = [];
    (items || []).forEach(function (raw) {
      var it = normalizeItem(raw);
      if (!passesFilter(it, o.filter)) return;
      if (!passesOwner(it, o.owner)) return;
      if (!matchesQuery(it, o.query)) return;
      out.push(it);
    });
    return sortItems(out);
  }

  /* ---- 月別集計 ---- */
  function nextMonth(key) {
    var m = String(key).match(/^(\d{4})-(\d{2})$/);
    if (!m) return '';
    var y = +m[1], mo = +m[2];
    mo += 1;
    if (mo > 12) { mo = 1; y += 1; }
    return y + '-' + pad2(mo);
  }

  function monthlyCounts(items, periodStart, today) {
    var start = str(periodStart) || PERIOD_START;
    var end = todayMonth(today);
    var buckets = {}, out = [], cur = start, guard = 0;
    while (cur && cur <= end && guard < 240) {
      buckets[cur] = 0;
      cur = nextMonth(cur);
      guard++;
    }
    (items || []).forEach(function (it) {
      var m = it.month;
      if (m && Object.prototype.hasOwnProperty.call(buckets, m)) buckets[m] += 1;
    });
    Object.keys(buckets).sort().forEach(function (k) {
      out.push({ month: k, short: monthLabel(k), label: monthLongLabel(k), count: buckets[k] });
    });
    return out;
  }

  /* ---- まとめ ---- */
  function buildStats(items, months, today) {
    var tm = todayMonth(today);
    var byOwner = {}, assigned = 0, unassigned = 0, tests = 0;
    (items || []).forEach(function (it) {
      if (it.isTest) tests++;
      if (it.owner === UNASSIGNED) unassigned++; else assigned++;
      byOwner[it.owner] = (byOwner[it.owner] || 0) + 1;
    });
    var order = OWNER_LABELS.concat(Object.keys(byOwner).filter(function (k) {
      return OWNER_LABELS.indexOf(k) < 0;
    }).sort());
    var rows = [];
    order.forEach(function (k) {
      if (Object.prototype.hasOwnProperty.call(byOwner, k)) {
        rows.push({ label: k, count: byOwner[k] });
      }
    });
    var thisMonth = 0, lastMonth = 0;
    (months || []).forEach(function (m) {
      if (m.month === tm) thisMonth = m.count;
    });
    var prev = '', all = months || [];
    for (var i = 0; i < all.length; i++) {
      if (all[i].month === tm && i > 0) prev = all[i - 1].month;
    }
    if (prev) { for (var j = 0; j < all.length; j++) if (all[j].month === prev) lastMonth = all[j].count; }
    return {
      total: (items || []).length,
      thisMonth: thisMonth,
      lastMonth: lastMonth,
      assigned: assigned,
      unassigned: unassigned,
      tests: tests,
      byOwner: rows,
      peak: all.reduce(function (mx, m) { return Math.max(mx, m.count); }, 0)
    };
  }

  function buildModel(text, opts) {
    var o = opts || {};
    var periodStart = str(o.periodStart) || PERIOD_START;
    var today = todayIso(o.today);
    var parsed = parseResponse(text);

    if (parsed.state !== 'ok') {
      return {
        state: parsed.state,
        reason: parsed.reason,
        message: parsed.message,
        detail: parsed.detail || '',
        version: parsed.version || '',
        items: [],
        tests: [],
        months: [],
        stats: { total: 0, thisMonth: 0, lastMonth: 0, assigned: 0, unassigned: 0, tests: 0, byOwner: [], peak: 0 },
        outOfScope: { count: 0, oldest: '', newest: '' },
        periodStart: periodStart,
        today: today,
        generatedAt: str(o.nowLabel) || today
      };
    }

    var inScope = [], outCount = 0, oldest = '', newest = '';
    parsed.items.forEach(function (it) {
      if (it.month && it.month < periodStart) {
        outCount++;
        if (!oldest || it.date < oldest) oldest = it.date;
        if (!newest || it.date > newest) newest = it.date;
        return;
      }
      inScope.push(it);
    });
    inScope = sortItems(inScope);
    /* テスト投稿（テスト完了・テスト（採番対象外））は集計から外し、別枠で数える */
    var items = inScope.filter(function (it) { return !it.isTest; });
    var tests = inScope.filter(function (it) { return it.isTest; });
    var months = monthlyCounts(items, periodStart, today);
    var stats = buildStats(items, months, today);
    stats.tests = tests.length;
    return {
      state: 'ok',
      reason: '',
      message: '',
      detail: '',
      version: parsed.version || '',
      items: items,
      tests: tests,
      months: months,
      stats: stats,
      outOfScope: { count: outCount, oldest: oldest, newest: newest },
      periodStart: periodStart,
      today: today,
      generatedAt: str(o.nowLabel) || today
    };
  }

  return {
    PERIOD_START: PERIOD_START,
    UNASSIGNED: UNASSIGNED,
    STALE_MESSAGE: STALE_MESSAGE,
    ERROR_MESSAGE: ERROR_MESSAGE,
    ACTIONS: ACTIONS,
    OWNERS: OWNERS,
    OWNER_LABELS: OWNER_LABELS,
    FILTERS: FILTERS,
    parseDate: parseDate,
    monthLabel: monthLabel,
    monthLongLabel: monthLongLabel,
    todayIso: todayIso,
    todayMonth: todayMonth,
    ownerLabel: ownerLabel,
    isTestStatus: isTestStatus,
    normalizeItem: normalizeItem,
    parseResponse: parseResponse,
    matchesQuery: matchesQuery,
    filterItems: filterItems,
    monthlyCounts: monthlyCounts,
    buildModel: buildModel
  };
}));
