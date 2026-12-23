/* 旅の割り勘 - 画面と保存 */
(function () {
  'use strict';
  var TS = window.TravelSplit;
  var STORE_KEY = 'travelSplitState_v1';
  var CLOUD_URL = 'https://script.google.com/macros/s/AKfycbyMsqXKFDlbmyQjai5ELaMKOeXwrQG1kf_yv21EjSwPIzVogYj5uUnT25J3LmIiI88J/exec';

  var DEFAULT_NAMES = ['あやちん', 'レイミン'];
  var $ = function (id) { return document.getElementById(id); };
  var syncStatus = 'idle'; // idle | syncing | saved | offline

  function isoDate(d) {
    var dt = d || new Date();
    var y = dt.getFullYear(), m = String(dt.getMonth() + 1).padStart(2, '0'), day = String(dt.getDate()).padStart(2, '0');
    return y + '-' + m + '-' + day;
  }

  function newId(prefix) {
    return prefix + Date.now().toString(36) + Math.floor(Math.random() * 1e6).toString(36);
  }

  function defaultState() {
    var id = newId('t');
    var trip = {
      id: id,
      name: DEFAULT_NAMES[0] + '＆' + DEFAULT_NAMES[1] + 'の旅行',
      createdAt: Date.now(),
      members: [{ name: DEFAULT_NAMES[0] }, { name: DEFAULT_NAMES[1] }],
      entries: [],
      rates: {}
    };
    var trips = {};
    trips[id] = trip;
    return { version: 1, activeTripId: id, trips: trips };
  }

  function loadState() {
    try {
      var raw = localStorage.getItem(STORE_KEY);
      if (!raw) return defaultState();
      var s = JSON.parse(raw);
      if (!s || !s.trips || !s.activeTripId || !s.trips[s.activeTripId]) return defaultState();
      Object.keys(s.trips).forEach(function (k) {
        var t = s.trips[k];
        if (t && t.members && t.members[0] && t.members[0].name === '彩香') t.members[0].name = 'あやちん';
        if (t && t.name === '彩香＆レイミンの旅行') t.name = 'あやちん＆レイミンの旅行';
      });
      return s;
    } catch (e) {
      return defaultState();
    }
  }

  function saveState(skipCloud) {
    try {
      localStorage.setItem(STORE_KEY, JSON.stringify(state));
    } catch (e) {
      toast('保存できませんでした');
    }
    if (!skipCloud) pushToCloud();
  }

  function updateTripMeta() {
    var trip = state2();
    var info = TS.tripSummary(trip);
    var parts = [];
    if (info.period) parts.push(info.period);
    parts.push(info.count + '件');
    if (syncStatus === 'saved') parts.push('永久保存済み');
    else if (syncStatus === 'syncing') parts.push('保存中…');
    else if (syncStatus === 'offline') parts.push('端末保存');
    var el = $('tripMeta');
    if (el) el.textContent = parts.join(' ・ ');
  }

  function syncFromCloud() {
    if (!CLOUD_URL || typeof fetch !== 'function') return;
    syncStatus = 'syncing';
    updateTripMeta();
    fetch(CLOUD_URL + '?action=load').then(function (res) {
      if (!res.ok) throw new Error('cloud');
      return res.json();
    }).then(function (json) {
      if (json && json.ok && json.trips && Object.keys(json.trips).length) {
        var res = TS.mergeTrips({ trips: state.trips }, { trips: json.trips });
        state.trips = res.data.trips;
        // いまの旅が空で、クラウドに別の旅があるときは最新の旅を開く
        var cur = state2();
        if (cur && !(cur.entries || []).length) {
          var withEntries = Object.keys(state.trips).filter(function (id) { return (state.trips[id].entries || []).length > 0; });
          if (withEntries.length) {
            withEntries.sort(function (a, b) { return (state.trips[b].updatedAt || state.trips[b].createdAt || 0) - (state.trips[a].updatedAt || state.trips[a].createdAt || 0); });
            state.activeTripId = withEntries[0];
          }
        }
        saveState(true);
        render();
      }
      syncStatus = 'saved';
      updateTripMeta();
    }).catch(function () {
      syncStatus = 'offline';
      updateTripMeta();
    });
  }

  function pushToCloud() {
    if (!CLOUD_URL || typeof fetch !== 'function') return;
    syncStatus = 'syncing';
    updateTripMeta();
    fetch(CLOUD_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify({ action: 'sync', trips: state.trips })
    }).then(function (res) {
      if (!res.ok) throw new Error('cloud');
      return res.json();
    }).then(function (json) {
      if (json && json.ok && json.trips) {
        var res = TS.mergeTrips({ trips: state.trips }, { trips: json.trips });
        state.trips = res.data.trips;
        saveState(true);
      }
      syncStatus = 'saved';
      updateTripMeta();
    }).catch(function () {
      syncStatus = 'offline';
      updateTripMeta();
    });
  }

  var state = loadState();
  var editing = { entryId: null, cur: 'JPY', cat: 'food', payer: 'a', shareMode: 'half', shareA: 50 };

  var state2 = function () { return state.trips[state.activeTripId]; };

  function toast(msg) {
    var t = $('toast');
    t.textContent = msg;
    t.classList.add('show');
    clearTimeout(toast._t);
    toast._t = setTimeout(function () { t.classList.remove('show'); }, 2200);
  }

  /* ---------- 日付表示 ---------- */
  function dateLabel(iso) {
    if (!iso) return '';
    var p = iso.split('-');
    var d = new Date(Number(p[0]), Number(p[1]) - 1, Number(p[2]));
    if (isNaN(d.getTime())) return iso;
    var w = ['日', '月', '火', '水', '木', '金', '土'][d.getDay()];
    return (d.getMonth() + 1) + '月' + d.getDate() + '日（' + w + '）';
  }

  /* ---------- 描画 ---------- */
  function render() {
    var trip = state2();
    var s = TS.summarize(trip.entries, trip.members);

    $('tripTitle').textContent = trip.name;
    updateTripMeta();

    // ヒーロー
    if (s.count === 0) {
      $('heroLabel').textContent = 'まだ記録がありません';
      $('heroAmount').innerHTML = '¥0';
      $('heroRoute').innerHTML = '<span class="total">「支払いを追加」から、払った金額を入れてください</span>';
      $('heroAmount').style.fontSize = '30px';
    } else if (!s.settle.required) {
      $('heroLabel').textContent = '精算はおわり';
      $('heroAmount').innerHTML = '精算なし';
      $('heroAmount').style.fontSize = '30px';
      $('heroRoute').innerHTML = '<span class="who">ふたりの負担は同じです</span><span class="total">合計 ' + TS.yenLabel(s.total) + '</span>';
    } else {
      $('heroLabel').textContent = s.settle.fromName + 'さんが ' + s.settle.toName + 'さんに 払う';
      $('heroAmount').innerHTML = TS.yenLabel(s.settle.amount);
      $('heroAmount').style.fontSize = '';
      $('heroRoute').innerHTML = '<span class="who">' + esc(s.settle.fromName) + 'さん</span>' +
        '<svg class="ico" style="width:18px;height:18px;color:rgba(255,255,255,.8)" aria-hidden="true"><use href="#g-chev"/></svg>' +
        '<span class="who">' + esc(s.settle.toName) + 'さん</span>' +
        '<span class="total">合計 ' + TS.yenLabel(s.total) + '</span>';
    }

    // ふたりの状況
    var people = $('people');
    people.innerHTML = [0, 1].map(function (i) {
      var key = i === 0 ? 'a' : 'b';
      var name = trip.members[i] ? trip.members[i].name : (i === 0 ? 'A' : 'B');
      var paid = s.paid[key];
      var burden = s.burden[key];
      var diff = paid - burden;
      var diffLabel = diff > 0 ? '受け取り ' + TS.yenLabel(diff) : (diff < 0 ? '支払い ' + TS.yenLabel(-diff) : 'なし');
      return '<div class="person">' +
        '<div class="person-top"><span class="dot ' + key + '"></span><span class="person-name">' + esc(name) + 'さん</span></div>' +
        '<div class="person-row"><span>払ったお金</span><b>' + TS.yenLabel(paid) + '</b></div>' +
        '<div class="person-row"><span>負担分</span><b>' + TS.yenLabel(burden) + '</b></div>' +
        '<div class="person-row diff"><span>差し引き</span><b>' + (s.count ? diffLabel : '—') + '</b></div>' +
        '</div>';
    }).join('');

    // カテゴリ
    var cats = $('cats');
    var catList = TS.CATEGORIES.filter(function (c) { return s.byCategory[c.id]; });
    if (!catList.length) {
      cats.innerHTML = '<div class="empty" style="padding:18px 0">まだありません</div>';
    } else {
      catList.sort(function (x, y) { return s.byCategory[y.id] - s.byCategory[x.id]; });
      cats.innerHTML = catList.map(function (c) {
        var v = s.byCategory[c.id];
        var pct = Math.round(v / s.total * 100);
        return '<div class="cat-row">' +
          '<span class="cat-ico"><svg class="ico" aria-hidden="true"><use href="#g-' + c.id + '"/></svg></span>' +
          '<div class="cat-main"><div class="cat-head"><b>' + c.name + '</b><span>' + TS.yenLabel(v) + ' <small style="color:var(--faint)">' + pct + '%</small></span></div>' +
          '<div class="bar"><i style="width:' + pct + '%"></i></div></div></div>';
      }).join('');
    }

    // 一覧
    var list = $('list');
    if (!trip.entries.length) {
      list.innerHTML = '<div class="empty">ホテル、航空券、食事、おみやげ。<br>払ったほうの名前をタップして、金額を入れるだけです。</div>';
    } else {
      var groups = TS.groupByDate(trip.entries);
      list.innerHTML = groups.map(function (g) {
        var rows = g.entries.map(function (e) {
          var cat = TS.category(e.cat);
          var name = cat.name;
          var title = e.title ? e.title : cat.name;
          var payerName = trip.members[e.payer === 'b' ? 1 : 0] ? trip.members[e.payer === 'b' ? 1 : 0].name : '';
          var shareNum = e.share == null ? 50 : Number(e.share);
          var shareTxt = (shareNum === 50) ? '折半' : (esc(trip.members[0].name) + ' ' + shareNum + '%');
          var yen = TS.entryYen(e);
          var amt = (e.cur && e.cur !== 'JPY') ? TS.yenLabel(yen) : TS.yenLabel(yen);
          var sub = payerName + 'さんが支払い・' + shareTxt;
          if (e.cur && e.cur !== 'JPY') sub += '・' + TS.money(e.amount, e.cur) + '（レート' + e.rate + '）';
          return '<button class="entry" data-id="' + e.id + '">' +
            '<span class="entry-ico"><svg class="ico" aria-hidden="true"><use href="#g-' + cat.id + '"/></svg></span>' +
            '<span class="entry-main"><span class="entry-title">' + esc(title) + '</span><span class="entry-sub">' + sub + '</span></span>' +
            '<span class="entry-amount"><b>' + amt + '</b></span>' +
            '</button>';
        }).join('');
        return '<div class="day-head"><b>' + dateLabel(g.date) + '</b><span>合計 ' + TS.yenLabel(g.total) + '</span></div>' +
          '<div class="card" style="padding:2px 16px">' + rows + '</div>';
      }).join('');
    }

    renderSettings();
    renderTripList();
    renderShareTarget();
  }

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }

  function renderShareTarget() {}

  function renderSettings() {
    var trip = state2();
    $('sTitle').value = trip.name;
    $('sNameA').value = trip.members[0].name;
    $('sNameB').value = trip.members[1].name;

    // レート一覧（使用した通貨 + 主要通貨）
    var used = {};
    trip.entries.forEach(function (e) { if (e.cur && e.cur !== 'JPY') used[e.cur] = true; });
    Object.keys(trip.rates || {}).forEach(function (c) { used[c] = true; });
    var order = TS.CURRENCIES.filter(function (c) { return c.code !== 'JPY' && (used[c.code] || ['USD', 'EUR', 'KRW', 'TWD', 'THB'].indexOf(c.code) >= 0); });
    $('rateList').innerHTML = order.map(function (c) {
      var r = (trip.rates && trip.rates[c.code]) || c.defaultRate;
      return '<div class="setting-row"><span class="grow">1 ' + c.name + '（' + c.code + '）</span>' +
        '<input type="text" inputmode="decimal" data-rate="' + c.code + '" value="' + esc(r) + '" aria-label="' + c.name + 'のレート">' +
        '<span style="font-size:12.5px;color:var(--quiet)">円</span></div>';
    }).join('');
  }

  function renderTripList() {
    var list = $('tripList');
    var ids = Object.keys(state.trips).sort(function (x, y) {
      return (state.trips[y].updatedAt || state.trips[y].createdAt || 0) - (state.trips[x].updatedAt || state.trips[x].createdAt || 0);
    });
    list.innerHTML = ids.map(function (id) {
      var t = state.trips[id];
      var on = id === state.activeTripId;
      var info = TS.tripSummary(t);
      var subParts = [];
      subParts.push(info.period || '日付なし');
      subParts.push(info.count + '件');
      subParts.push(info.settleText);
      return '<button class="trip-item' + (on ? ' on' : '') + '" data-trip="' + id + '">' +
        '<span class="tick">' + (on ? '<svg class="ico" style="width:18px;height:18px" aria-hidden="true"><use href="#g-check"/></svg>' : '') + '</span>' +
        '<span style="flex:1;min-width:0">' +
          '<span style="display:block;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">' + esc(t.name) + '</span>' +
          '<span class="trip-sub">' + esc(subParts.join(' ・ ')) + '</span>' +
        '</span>' +
        '<span class="trip-amt">' + TS.yenLabel(info.total) + '</span></button>';
    }).join('') +
      '<div class="field" style="margin-top:14px"><label style="display:block;font-size:12.5px;font-weight:700;color:var(--quiet);margin-bottom:7px">新しい旅行の名前</label>' +
      '<input id="newTripName" type="text" placeholder="例）ソウルの旅" autocomplete="off"></div>' +
      '<button class="setting-btn" id="btnCreateTrip"><svg class="ico" style="width:18px;height:18px" aria-hidden="true"><use href="#g-plus"/></svg>この名前ではじめる</button>';
  }

  /* ---------- シート開閉 ---------- */
  var openSheet = null;
  function showSheet(id) {
    if (openSheet) $(openSheet).classList.remove('open');
    openSheet = id;
    $(id).classList.add('open');
    $('scrim').classList.add('open');
    document.body.style.overflow = 'hidden';
    if (history && history.pushState && (!history.state || history.state.sheet !== id)) {
      try { history.pushState({ sheet: id }, '', location.href); } catch (e) {}
    }
  }
  function hideSheets(fromPop) {
    if (openSheet) $(openSheet).classList.remove('open');
    openSheet = null;
    $('scrim').classList.remove('open');
    document.body.style.overflow = '';
    if (!fromPop && history && history.state && history.state.sheet) {
      try { history.replaceState(null, '', location.pathname + location.search + location.hash); } catch (e) {}
    }
  }
  $('scrim').addEventListener('click', function () { hideSheets(false); });
  ['closeEntry', 'backEntry', 'closeSettings', 'backSettings', 'closeTrip', 'backTrip', 'closeHelp', 'backHelp', 'helpCloseBottom'].forEach(function (id) {
    var el = $(id);
    if (el) el.addEventListener('click', function () { hideSheets(false); });
  });
  Array.prototype.forEach.call(document.querySelectorAll('[data-close-sheet]'), function (el) {
    el.addEventListener('click', function () { hideSheets(false); });
  });
  document.addEventListener('keydown', function (ev) {
    if (ev.key === 'Escape' && openSheet) hideSheets(false);
  });
  window.addEventListener('popstate', function () {
    if (openSheet) hideSheets(true);
  });
  $('helpBtn').addEventListener('click', function () { showSheet('helpSheet'); });

  /* ---------- 支払いシート ---------- */
  function buildSelects() {
    var sel = $('fCur');
    sel.innerHTML = TS.CURRENCIES.map(function (c) {
      return '<option value="' + c.code + '">' + c.symbol + ' ' + c.name + '（' + c.code + '）</option>';
    }).join('');

    $('fCats').innerHTML = TS.CATEGORIES.map(function (c) {
      return '<button type="button" class="chip" data-cat="' + c.id + '"><svg class="ico" style="width:18px;height:18px" aria-hidden="true"><use href="#g-' + c.id + '"/></svg>' + c.name + '</button>';
    }).join('');
  }

  function renderEntryForm() {
    var trip = state2();
    var aName = trip.members[0].name, bName = trip.members[1].name;

    // 通貨クイック切替（日本円・ユーロ・米ドル）
    var curCode = editing.cur || 'JPY';
    $('fCurQuick').innerHTML = [
      { code: 'JPY', label: '¥ 日本円' },
      { code: 'EUR', label: '€ ユーロ' },
      { code: 'USD', label: '$ 米ドル' }
    ].map(function (q) {
      return '<button type="button" data-qcur="' + q.code + '" class="' + (curCode === q.code ? 'on' : '') + '">' + q.label + '</button>';
    }).join('');

    // 通貨
    $('fCur').value = curCode;
    var curDef = TS.currency(curCode);
    $('fCurSymbol').textContent = curDef.symbol;
    var isForeign = curCode !== 'JPY';
    $('fRate').style.display = isForeign ? '' : 'none';
    if (isForeign) {
      var r = (trip.rates && trip.rates[curCode]) || curDef.defaultRate;
      if (!$('fRate').value) $('fRate').value = r;
    }
    updateYenHint();

    // カテゴリ
    Array.prototype.forEach.call($('fCats').children, function (el) {
      el.classList.toggle('on', el.getAttribute('data-cat') === editing.cat);
    });

    // 支払った人
    $('fPayer').innerHTML = [
      { k: 'a', n: aName }, { k: 'b', n: bName }
    ].map(function (p) {
      return '<button type="button" data-payer="' + p.k + '" class="' + (editing.payer === p.k ? 'on' : '') + '">' + esc(p.n) + 'さん</button>';
    }).join('');

    // 負担割合
    $('fShare').innerHTML = [
      { k: 'half', n: '半分ずつ' }, { k: 'custom', n: '割合を変える' }
    ].map(function (o) {
      return '<button type="button" data-share="' + o.k + '" class="' + (editing.shareMode === o.k ? 'on' : '') + '">' + o.n + '</button>';
    }).join('');
    $('customShareWrap').style.display = editing.shareMode === 'custom' ? '' : 'none';
    $('shareAName').textContent = aName + 'さん %';
    $('shareBName').textContent = bName + 'さん %';
    $('fShareA').value = editing.shareA;
    $('fShareB').value = 100 - Number(editing.shareA || 0);

    if (!$('fDate').value) $('fDate').value = isoDate();
    if (isForeign && !editing.entryId && !editing.manualRate) {
      fetchRateForDate(curCode, $('fDate').value);
    }
  }

  var rateCache = {};
  function fetchRateForDate(cur, date) {
    if (!cur || cur === 'JPY' || typeof fetch !== 'function') return;
    var d = date || isoDate();
    var key = cur + '_' + d;
    if (rateCache[key]) {
      if ($('fCur').value === cur && !editing.manualRate) {
        $('fRate').value = rateCache[key].rate;
        editing.rateDate = rateCache[key].date;
        updateYenHint();
      }
      return;
    }
    var url = 'https://api.frankfurter.dev/v1/' + encodeURIComponent(d) + '?base=' + encodeURIComponent(cur) + '&symbols=JPY';
    fetch(url).then(function (res) {
      if (!res.ok) throw new Error('fx');
      return res.json();
    }).then(function (json) {
      var r = json && json.rates && json.rates.JPY;
      if (!r || !isFinite(r)) return;
      var rounded = Math.round(r * 100) / 100;
      rateCache[key] = { rate: rounded, date: json.date || d };
      if ($('fCur').value === cur && !editing.manualRate) {
        $('fRate').value = rounded;
        editing.rateDate = rateCache[key].date;
        updateYenHint();
      }
    }).catch(function () {
      // オフラインや未対応通貨時は目安レートをそのまま使う
    });
  }

  function updateYenHint() {
    var amt = TS.toNumber($('fAmount').value);
    var cur = $('fCur').value || 'JPY';
    var hint = $('fYenHint');
    if (cur === 'JPY') {
      hint.textContent = '';
      return;
    }
    var rate = TS.toNumber($('fRate').value);
    if (!rate) { hint.textContent = '1' + TS.currency(cur).name + '＝何円か入れると円換算が出ます'; return; }
    var y = TS.toYen(amt || 0, rate);
    var dateNote = editing.rateDate ? '（' + editing.rateDate + 'レート）' : '';
    hint.textContent = '1 ' + cur + ' ＝ ' + rate + '円' + dateNote + ' → 約 ' + TS.yenLabel(y);
  }

  function openEntry(id) {
    var trip = state2();
    editing.entryId = id || null;
    $('entrySheetTitle').textContent = id ? '記録を編集' : '支払いを追加';
    $('deleteEntry').style.display = id ? '' : 'none';
    $('fAmount').value = '';
    $('fTitle').value = '';
    $('fRate').value = '';
    $('fDate').value = isoDate();
    editing.cur = 'JPY'; editing.cat = 'food'; editing.payer = 'a'; editing.shareMode = 'half'; editing.shareA = 50;
    editing.manualRate = false; editing.rateDate = '';

    if (id) {
      var e = trip.entries.filter(function (x) { return x.id === id; })[0];
      if (e) {
        $('fAmount').value = e.amount;
        $('fTitle').value = e.title || '';
        editing.cur = e.cur || 'JPY';
        editing.cat = e.cat || 'other';
        editing.payer = e.payer === 'b' ? 'b' : 'a';
        var sh = e.share == null ? 50 : Number(e.share);
        editing.shareMode = sh === 50 ? 'half' : 'custom';
        editing.shareA = sh;
        $('fRate').value = e.rate || '';
        $('fDate').value = e.date || isoDate();
      }
    }
    renderEntryForm();
    $('fAmount').value = $('fAmount').value || '';
    showSheet('entrySheet');
  }

  function saveEntry() {
    var trip = state2();
    var rawAmt = ($('fAmount').value || '').trim();
    var amt = TS.toNumber(rawAmt);
    if (!rawAmt || !isFinite(amt) || amt <= 0) {
      toast('金額を入れてください');
      $('fAmount').focus();
      return;
    }
    var cur = $('fCur').value || 'JPY';
    var rate = cur === 'JPY' ? 1 : TS.toNumber($('fRate').value);
    if (cur !== 'JPY' && (!rate || rate <= 0)) {
      toast('レートを入れてください');
      $('fRate').focus();
      return;
    }
    var title = $('fTitle').value.trim();
    var cat = editing.cat;
    if (!title) title = TS.category(cat).name;

    var share = 50;
    if (editing.shareMode === 'custom') {
      share = TS.toNumber($('fShareA').value);
      if (!isFinite(share) || share < 0 || share > 100) { toast('割合は0〜100で入れてください'); return; }
    }
    var date = $('fDate').value || isoDate();

    var nowTs = Date.now();
    var entry = {
      id: editing.entryId || newId('e'),
      amount: amt,
      cur: cur,
      rate: cur === 'JPY' ? undefined : rate,
      payer: editing.payer,
      cat: cat,
      share: share,
      title: title,
      date: date,
      createdAt: nowTs,
      updatedAt: nowTs
    };
    if (cur !== 'JPY') {
      trip.rates = trip.rates || {};
      trip.rates[cur] = rate;
    }

    if (editing.entryId) {
      var idx = -1;
      trip.entries.forEach(function (e, i) { if (e.id === editing.entryId) idx = i; });
      if (idx >= 0) { entry.createdAt = trip.entries[idx].createdAt || entry.createdAt; trip.entries[idx] = entry; }
    } else {
      trip.entries.push(entry);
    }
    trip.updatedAt = nowTs;
    saveState();
    hideSheets();
    render();
    toast(editing.entryId ? '更新しました' : '記録しました');
  }

  function deleteEntry() {
    var trip = state2();
    var delId = editing.entryId;
    trip.entries = trip.entries.filter(function (e) { return e.id !== delId; });
    trip.deletedIds = trip.deletedIds || [];
    if (delId && trip.deletedIds.indexOf(delId) < 0) trip.deletedIds.push(delId);
    trip.updatedAt = Date.now();
    saveState();
    hideSheets();
    render();
    toast('削除しました');
  }

  // イベント：支払い追加ボタン
  $('addBtn').addEventListener('click', function () { openEntry(null); });

  // 一覧タップで編集
  $('list').addEventListener('click', function (ev) {
    var el = ev.target.closest('.entry');
    if (el) openEntry(el.getAttribute('data-id'));
  });

  // シート内操作
  $('fCats').addEventListener('click', function (ev) {
    var el = ev.target.closest('[data-cat]');
    if (!el) return;
    editing.cat = el.getAttribute('data-cat');
    Array.prototype.forEach.call($('fCats').children, function (c) { c.classList.toggle('on', c === el); });
  });
  $('fPayer').addEventListener('click', function (ev) {
    var el = ev.target.closest('[data-payer]');
    if (!el) return;
    editing.payer = el.getAttribute('data-payer');
    Array.prototype.forEach.call($('fPayer').children, function (c) { c.classList.toggle('on', c === el); });
  });
  $('fShare').addEventListener('click', function (ev) {
    var el = ev.target.closest('[data-share]');
    if (!el) return;
    editing.shareMode = el.getAttribute('data-share');
    renderEntryForm();
  });
  $('fShareA').addEventListener('input', function () {
    var v = Number($('fShareA').value);
    if (!isFinite(v)) v = 0;
    v = Math.max(0, Math.min(100, v));
    $('fShareB').value = 100 - v;
    editing.shareA = v;
  });
  $('fCurQuick').addEventListener('click', function (ev) {
    var el = ev.target.closest('[data-qcur]');
    if (!el) return;
    editing.cur = el.getAttribute('data-qcur');
    editing.manualRate = false;
    editing.rateDate = '';
    $('fRate').value = '';
    renderEntryForm();
  });
  $('fCur').addEventListener('change', function () {
    editing.cur = $('fCur').value;
    editing.manualRate = false;
    editing.rateDate = '';
    $('fRate').value = '';
    renderEntryForm();
  });
  $('fDate').addEventListener('change', function () {
    if ($('fCur').value !== 'JPY' && !editing.manualRate) {
      editing.rateDate = '';
      fetchRateForDate($('fCur').value, $('fDate').value);
    }
  });
  $('fRate').addEventListener('input', function () {
    editing.manualRate = true;
    editing.rateDate = '';
    updateYenHint();
  });
  $('fAmount').addEventListener('input', updateYenHint);
  $('saveEntry').addEventListener('click', saveEntry);
  $('deleteEntry').addEventListener('click', deleteEntry);

  /* ---------- 設定 ---------- */
  $('settingsBtn').addEventListener('click', function () {
    renderSettings();
    showSheet('settingsSheet');
  });

  $('sTitle').addEventListener('change', function () {
    var trip = state2();
    var v = $('sTitle').value.trim();
    trip.name = v || (trip.members[0].name + '＆' + trip.members[1].name + 'の旅行');
    saveState();
    render();
  });
  $('sNameA').addEventListener('change', function () {
    var v = $('sNameA').value.trim();
    if (v) state2().members[0].name = v;
    saveState(); render();
  });
  $('sNameB').addEventListener('change', function () {
    var v = $('sNameB').value.trim();
    if (v) state2().members[1].name = v;
    saveState(); render();
  });
  $('rateList').addEventListener('change', function (ev) {
    var el = ev.target.closest('[data-rate]');
    if (!el) return;
    var code = el.getAttribute('data-rate');
    var v = TS.toNumber(el.value);
    if (!isFinite(v) || v <= 0) { renderSettings(); return; }
    var trip = state2();
    trip.rates = trip.rates || {};
    trip.rates[code] = v;
    saveState();
    toast('レートを保存しました');
  });

  /* ---------- 旅行の切り替え ---------- */
  $('tripBtn').addEventListener('click', function () {
    renderTripList();
    showSheet('tripSheet');
  });
  $('tripSheet').addEventListener('click', function (ev) {
    var it = ev.target.closest('[data-trip]');
    if (it) {
      state.activeTripId = it.getAttribute('data-trip');
      saveState(); render(); hideSheets();
      return;
    }
    if (ev.target.closest('#btnCreateTrip')) {
      var input = $('newTripName');
      var name = (input.value || '').trim();
      if (!name) { toast('旅行の名前を入れてください'); input.focus(); return; }
      var id = newId('t');
      var base = state2();
      state.trips[id] = {
        id: id, name: name, createdAt: Date.now(),
        members: [{ name: base.members[0].name }, { name: base.members[1].name }],
        entries: [], rates: {}
      };
      state.activeTripId = id;
      saveState(); render(); hideSheets();
      toast('新しい旅行を作りました');
    }
  });

  /* ---------- 共有・バックアップ ---------- */
  function buildShareUrl() {
    var payload = JSON.stringify({ v: 1, trips: state.trips });
    var enc = TS.encode(payload);
    return location.href.split('#')[0] + '#d=' + enc;
  }
  function shareNow() {
    var url = buildShareUrl();
    var trip = state2();
    if (navigator.share) {
      navigator.share({
        title: trip.name || '旅の割り勘',
        text: trip.members[0].name + '＆' + trip.members[1].name + 'の割り勘記録（' + (trip.entries || []).length + '件）',
        url: url
      }).catch(function () {});
      return;
    }
    shareLink();
  }
  function shareLink() {
    var url = buildShareUrl();
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(url).then(function () { toast('共有リンクをコピーしました'); }, function () { fallbackCopy(url); });
    } else {
      fallbackCopy(url);
    }
  }
  function fallbackCopy(text) {
    var ta = document.createElement('textarea');
    ta.value = text; ta.style.position = 'fixed'; ta.style.opacity = '0';
    document.body.appendChild(ta); ta.select();
    try { document.execCommand('copy'); toast('共有リンクをコピーしました'); } catch (e) { toast('コピーできませんでした'); }
    document.body.removeChild(ta);
  }
  $('shareBtn').addEventListener('click', shareNow);
  $('btnShareLink').addEventListener('click', shareLink);

  $('btnExport').addEventListener('click', function () {
    var blob = new Blob([JSON.stringify({ v: 1, trips: state.trips }, null, 2)], { type: 'application/json' });
    var a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'travel-split-' + isoDate() + '.json';
    document.body.appendChild(a); a.click(); document.body.removeChild(a);
    toast('バックアップを保存しました');
  });

  $('btnImport').addEventListener('click', function () { $('importFile').click(); });
  $('importFile').addEventListener('change', function (ev) {
    var f = ev.target.files && ev.target.files[0];
    if (!f) return;
    var reader = new FileReader();
    reader.onload = function () {
      try {
        var parsed = JSON.parse(String(reader.result));
        var incoming = parsed.trips ? parsed : { trips: {} };
        var result = TS.mergeTrips({ trips: state.trips }, incoming);
        state.trips = result.data.trips;
        if (!state.trips[state.activeTripId]) state.activeTripId = Object.keys(state.trips)[0];
        saveState(); render(); hideSheets();
        toast(result.added + '件の記録を取り込みました');
      } catch (e) {
        toast('ファイルを読み込めませんでした');
      }
      ev.target.value = '';
    };
    reader.readAsText(f);
  });

  // 共有リンク（#d=...）からの取り込み
  function handleIncomingHash() {
    var m = (location.hash || '').match(/[#&]d=([^&]+)/);
    if (!m) return;
    try {
      var json = TS.decode(decodeURIComponent(m[1]));
      var parsed = JSON.parse(json);
      var incoming = parsed.trips ? { trips: parsed.trips } : null;
      if (!incoming) return;
      var result = TS.mergeTrips({ trips: state.trips }, incoming);
      state.trips = result.data.trips;
      // 共有された旅行を開く
      var otherIds = Object.keys(incoming.trips).filter(function (id) { return id !== state.activeTripId; });
      if (otherIds.length) state.activeTripId = otherIds[0];
      saveState(); render();
      history.replaceState(null, '', location.pathname + location.search);
      setTimeout(function () { toast('共有された記録を取り込みました（' + result.added + '件）'); }, 300);
    } catch (e) {
      // 壊れたリンクは無視
    }
  }

  /* ---------- 初期化 ---------- */
  buildSelects();
  render();
  handleIncomingHash();
  syncFromCloud();
})();
