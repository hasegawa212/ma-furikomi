/* 旅の割り勘 - 計算ロジック（DOM非依存） */
(function (root) {
  'use strict';

  var CURRENCIES = [
    { code: 'JPY', symbol: '¥', name: '日本円', defaultRate: 1 },
    { code: 'USD', symbol: '$', name: '米ドル', defaultRate: 162 },
    { code: 'EUR', symbol: '€', name: 'ユーロ', defaultRate: 173 },
    { code: 'GBP', symbol: '£', name: '英ポンド', defaultRate: 190 },
    { code: 'KRW', symbol: '₩', name: '韓国ウォン', defaultRate: 0.105 },
    { code: 'TWD', symbol: 'NT$', name: '台湾ドル', defaultRate: 4.7 },
    { code: 'THB', symbol: '฿', name: 'タイバーツ', defaultRate: 4.3 },
    { code: 'SGD', symbol: 'S$', name: 'シンガポールドル', defaultRate: 112 },
    { code: 'AUD', symbol: 'A$', name: '豪ドル', defaultRate: 98 },
    { code: 'VND', symbol: '₫', name: 'ベトナムドン', defaultRate: 0.006 },
    { code: 'HKD', symbol: 'HK$', name: '香港ドル', defaultRate: 19 },
    { code: 'CNY', symbol: '¥', name: '人民元', defaultRate: 21 }
  ];

  var CATEGORIES = [
    { id: 'hotel', name: 'ホテル' },
    { id: 'flight', name: '航空券' },
    { id: 'food', name: '食事' },
    { id: 'drink', name: 'お酒・ビール' },
    { id: 'transport', name: '交通' },
    { id: 'sight', name: '観光' },
    { id: 'shopping', name: '買い物' },
    { id: 'other', name: 'その他' }
  ];

  function currency(code) {
    for (var i = 0; i < CURRENCIES.length; i++) {
      if (CURRENCIES[i].code === code) return CURRENCIES[i];
    }
    return CURRENCIES[0];
  }

  function category(id) {
    for (var i = 0; i < CATEGORIES.length; i++) {
      if (CATEGORIES[i].id === id) return CATEGORIES[i];
    }
    return CATEGORIES[CATEGORIES.length - 1];
  }

  /* 全角数字・カンマを半角数値に変換 */
  function toNumber(v) {
    if (typeof v === 'number') return isFinite(v) ? v : 0;
    var s = String(v == null ? '' : v)
      .replace(/[０-９]/g, function (ch) { return String.fromCharCode(ch.charCodeAt(0) - 0xFEE0); })
      .replace(/[．。]/g, '.')
      .replace(/[，、,]/g, '')
      .trim();
    if (!s) return 0;
    var n = Number(s);
    return isFinite(n) ? n : 0;
  }

  /* 円換算（1円単位で確定し、明細・日別・カテゴリ・合計が1円もズレないようにする） */
  function toYen(amount, rate) {
    var a = toNumber(amount);
    var r = toNumber(rate);
    if (!isFinite(a) || !isFinite(r)) return 0;
    if (a < 0) a = 0;
    if (r < 0) r = 0;
    return Math.round(a * r);
  }

  function yen(n) {
    return Math.round(toNumber(n));
  }

  function shareRatio(entry) {
    // share = メンバーA（1人目）の負担割合（%）
    if (!entry || entry.share == null || entry.share === '') return 50;
    var s = toNumber(entry.share);
    if (!isFinite(s)) s = 50;
    if (s < 0) s = 0;
    if (s > 100) s = 100;
    return s;
  }

  function entryYen(entry) {
    if (!entry) return 0;
    var cur = currency(entry.cur || 'JPY');
    var rate = entry.cur && entry.cur !== 'JPY' ? toNumber(entry.rate || 0) : 1;
    if (entry.cur && entry.cur !== 'JPY' && !rate) rate = cur.defaultRate;
    return toYen(entry.amount, rate);
  }

  function emptySummary(names) {
    var a = (names && names[0]) || 'A';
    var b = (names && names[1]) || 'B';
    return {
      total: 0,
      paid: { a: 0, b: 0 },
      burden: { a: 0, b: 0 },
      diff: { a: 0, b: 0 },
      count: 0,
      byCategory: {},
      settle: { required: false, from: null, to: null, amount: 0, fromName: '', toName: '' },
      names: { a: a, b: b }
    };
  }

  /* entries から合計・負担・精算額を求める */
  function summarize(entries, members) {
    var names = [members && members[0] ? members[0].name : 'A', members && members[1] ? members[1].name : 'B'];
    var s = emptySummary(names);
    entries = entries || [];
    for (var i = 0; i < entries.length; i++) {
      var e = entries[i];
      var y = entryYen(e);
      if (!y) continue;
      var payer = e.payer === 'b' ? 'b' : 'a';
      var ratio = shareRatio(e) / 100;
      if (payer === 'a') s.paid.a += y; else s.paid.b += y;
      s.burden.a += y * ratio;
      s.burden.b += y * (1 - ratio);
      s.total += y;
      s.count += 1;
      var cat = category(e.cat).id;
      s.byCategory[cat] = (s.byCategory[cat] || 0) + y;
    }
    s.paid.a = yen(s.paid.a);
    s.paid.b = yen(s.paid.b);
    s.burden.a = yen(s.burden.a);
    s.burden.b = yen(s.burden.b);
    s.total = yen(s.total);
    // 負担額の端数は合計に合わせて調整（1円ずれ防止）
    if (s.burden.a + s.burden.b !== s.total) {
      s.burden.b = s.total - s.burden.a;
    }
    s.diff.a = s.paid.a - s.burden.a;
    s.diff.b = s.paid.b - s.burden.b;

    if (s.total > 0) {
      if (s.diff.a > 0) {
        s.settle = { required: true, from: 'b', to: 'a', amount: s.diff.a, fromName: names[1], toName: names[0] };
      } else if (s.diff.b > 0) {
        s.settle = { required: true, from: 'a', to: 'b', amount: s.diff.b, fromName: names[0], toName: names[1] };
      }
    }
    return s;
  }

  function formatNumber(v) {
    var n = Number(v) || 0;
    var neg = n < 0;
    n = Math.abs(n);
    var rounded = Math.round(n * 100) / 100;
    var str = String(rounded);
    var parts = str.split('.');
    var intPart = parts[0].replace(/\B(?=(\d{3})+(?!\d))/g, ',');
    var out = parts[1] ? intPart + '.' + parts[1] : intPart;
    return (neg ? '-' : '') + out;
  }

  function money(n, code) {
    var cur = currency(code || 'JPY');
    var v = Number(n) || 0;
    var body = (code && code !== 'JPY') ? formatNumber(v) : formatNumber(yen(v));
    return cur.symbol + body;
  }

  function yenLabel(n) {
    return '¥' + formatNumber(yen(n));
  }

  function groupByDate(entries) {
    var map = {};
    var order = [];
    (entries || []).forEach(function (e) {
      var d = e.date || '';
      if (!map[d]) { map[d] = { date: d, entries: [], total: 0 }; order.push(d); }
      map[d].entries.push(e);
      map[d].total += entryYen(e);
    });
    order.sort(function (x, y) { return x < y ? 1 : x > y ? -1 : 0; });
    return order.map(function (d) {
      var g = map[d];
      g.total = yen(g.total);
      g.entries.sort(function (x, y) { return (y.createdAt || 0) - (x.createdAt || 0); });
      return g;
    });
  }

  /* --- 共有用のエンコード（外部ライブラリ不要） --- */
  var B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';

  function utf8Bytes(str) {
    var out = [];
    for (var i = 0; i < str.length; i++) {
      var c = str.charCodeAt(i);
      if (c < 0x80) { out.push(c); }
      else if (c < 0x800) { out.push(0xc0 | (c >> 6), 0x80 | (c & 63)); }
      else if (c >= 0xd800 && c <= 0xdbff && i + 1 < str.length) {
        var c2 = str.charCodeAt(i + 1);
        if (c2 >= 0xdc00 && c2 <= 0xdfff) {
          var cp = 0x10000 + ((c - 0xd800) << 10) + (c2 - 0xdc00);
          out.push(0xf0 | (cp >> 18), 0x80 | ((cp >> 12) & 63), 0x80 | ((cp >> 6) & 63), 0x80 | (cp & 63));
          i++;
        } else { out.push(0xe0 | (c >> 12), 0x80 | ((c >> 6) & 63), 0x80 | (c & 63)); }
      } else { out.push(0xe0 | (c >> 12), 0x80 | ((c >> 6) & 63), 0x80 | (c & 63)); }
    }
    return out;
  }

  function bytesUtf8(bytes) {
    var out = '';
    for (var i = 0; i < bytes.length; i++) {
      var b = bytes[i];
      if (b < 0x80) out += String.fromCharCode(b);
      else if (b >= 0xc0 && b < 0xe0) { out += String.fromCharCode(((b & 31) << 6) | (bytes[++i] & 63)); }
      else if (b >= 0xe0 && b < 0xf0) { out += String.fromCharCode(((b & 15) << 12) | ((bytes[++i] & 63) << 6) | (bytes[++i] & 63)); }
      else if (b >= 0xf0) {
        var cp = ((b & 7) << 18) | ((bytes[++i] & 63) << 12) | ((bytes[++i] & 63) << 6) | (bytes[++i] & 63);
        cp -= 0x10000;
        out += String.fromCharCode(0xd800 + (cp >> 10), 0xdc00 + (cp & 1023));
      }
    }
    return out;
  }

  function encode(str) {
    var bytes = utf8Bytes(str);
    var out = '';
    for (var i = 0; i < bytes.length; i += 3) {
      var b0 = bytes[i], b1 = bytes[i + 1], b2 = bytes[i + 2];
      out += B64.charAt(b0 >> 2);
      out += B64.charAt(((b0 & 3) << 4) | ((b1 === undefined ? 0 : b1) >> 4));
      if (b1 === undefined) break;
      out += B64.charAt(((b1 & 15) << 2) | ((b2 === undefined ? 0 : b2) >> 6));
      if (b2 === undefined) break;
      out += B64.charAt(b2 & 63);
    }
    return out;
  }

  function decode(b64) {
    var clean = String(b64 || '').replace(/[^A-Za-z0-9\-_]/g, '');
    var bytes = [];
    for (var i = 0; i < clean.length; i += 4) {
      var n0 = B64.indexOf(clean.charAt(i));
      var n1 = B64.indexOf(clean.charAt(i + 1));
      var n2 = (i + 2 < clean.length) ? B64.indexOf(clean.charAt(i + 2)) : -1;
      var n3 = (i + 3 < clean.length) ? B64.indexOf(clean.charAt(i + 3)) : -1;
      if (n0 < 0) break;
      bytes.push((n0 << 2) | (n1 >> 4));
      if (n2 < 0) break;
      bytes.push(((n1 & 15) << 4) | (n2 >> 2));
      if (n3 < 0) break;
      bytes.push(((n2 & 3) << 6) | n3);
    }
    return bytesUtf8(bytes);
  }

  function uid() {
    return 'e' + Date.now().toString(36) + Math.floor(Math.random() * 1e6).toString(36);
  }

  /* 2つの旅行データを統合（同じIDの支払いは更新日時が新しい方を採用、削除済みIDは復活させない） */
  function mergeTrips(base, incoming) {
    var merged = JSON.parse(JSON.stringify(base));
    merged.trips = merged.trips || {};
    var added = 0;
    Object.keys(incoming.trips || {}).forEach(function (tid) {
      var src = incoming.trips[tid];
      if (!merged.trips[tid]) {
        merged.trips[tid] = JSON.parse(JSON.stringify(src));
        var del0 = {};
        (merged.trips[tid].deletedIds || []).forEach(function (id) { del0[id] = true; });
        merged.trips[tid].entries = (merged.trips[tid].entries || []).filter(function (e) { return e && !del0[e.id]; });
        added += merged.trips[tid].entries.length;
        return;
      }
      var dst = merged.trips[tid];
      var delMap = {};
      (dst.deletedIds || []).concat(src.deletedIds || []).forEach(function (id) { if (id) delMap[id] = true; });
      dst.deletedIds = Object.keys(delMap);

      var byId = {};
      (dst.entries || []).forEach(function (e, idx) { byId[e.id] = idx; });
      (src.entries || []).forEach(function (e) {
        if (!e || !e.id || delMap[e.id]) return;
        if (byId[e.id] === undefined) {
          dst.entries.push(e);
          byId[e.id] = dst.entries.length - 1;
          added++;
        } else {
          var cur = dst.entries[byId[e.id]];
          var srcTs = e.updatedAt || e.createdAt || 0;
          var curTs = cur.updatedAt || cur.createdAt || 0;
          if (srcTs > curTs) dst.entries[byId[e.id]] = e;
        }
      });
      dst.entries = (dst.entries || []).filter(function (e) { return e && !delMap[e.id]; });
      if ((src.updatedAt || 0) > (dst.updatedAt || 0)) {
        if (src.name) dst.name = src.name;
        if (src.members && src.members.length === 2) dst.members = JSON.parse(JSON.stringify(src.members));
        dst.updatedAt = src.updatedAt;
      }
    });
    return { data: merged, added: added };
  }

  /* 旅1件の期間・合計・立て替えサマリを返す */
  function tripSummary(trip) {
    var t = trip || {};
    var entries = t.entries || [];
    var members = t.members || [{ name: 'あやちん' }, { name: 'レイミン' }];
    var s = summarize(entries, members);
    var dates = entries.map(function (e) { return e && e.date ? String(e.date) : ''; }).filter(Boolean).sort();
    var period = '';
    if (dates.length) {
      var d0 = dates[0], d1 = dates[dates.length - 1];
      if (d0 === d1) {
        period = d0.replace(/-/g, '/');
      } else if (d0.slice(0, 4) === d1.slice(0, 4)) {
        period = d0.replace(/-/g, '/') + ' 〜 ' + d1.slice(5).replace(/-/g, '/');
      } else {
        period = d0.replace(/-/g, '/') + ' 〜 ' + d1.replace(/-/g, '/');
      }
    } else if (t.createdAt) {
      var dt = new Date(t.createdAt);
      if (!isNaN(dt.getTime())) {
        period = dt.getFullYear() + '/' + String(dt.getMonth() + 1).padStart(2, '0') + '/' + String(dt.getDate()).padStart(2, '0') + ' 作成';
      }
    }
    if (!period) period = '日付未設定';

    var settleText = 'まだ記録なし';
    if (s.count > 0) {
      settleText = s.settle.required
        ? (s.settle.fromName + ' → ' + s.settle.toName + ' ' + yenLabel(s.settle.amount))
        : '精算なし';
    }
    return {
      period: period,
      total: s.total,
      count: s.count,
      settleText: settleText,
      settle: s.settle,
      paid: s.paid,
      burden: s.burden
    };
  }

  var api = {
    CURRENCIES: CURRENCIES,
    CATEGORIES: CATEGORIES,
    currency: currency,
    category: category,
    toNumber: toNumber,
    toYen: toYen,
    yen: yen,
    entryYen: entryYen,
    summarize: summarize,
    tripSummary: tripSummary,
    formatNumber: formatNumber,
    money: money,
    yenLabel: yenLabel,
    groupByDate: groupByDate,
    encode: encode,
    decode: decode,
    uid: uid,
    mergeTrips: mergeTrips
  };

  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.TravelSplit = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
