/*!
 * cic-parser.js — CIC（本人開示）報告書 PDF の自動読み取り
 *
 * 依存なし・純粋関数のみ。ブラウザ（window.CicParser）と Node/テスト（module.exports）の
 * 両方から使える UMD。
 *
 * 入力は pdf.js の page.getTextContent() の items を、ページの viewport.transform で
 * 画面座標（左上原点・y下向き）に変換したもの。座標系が同じなら pymupdf など他の
 * 抽出器のデータでも動く。
 *
 *   items: [{ str, x, y, width, angle }]
 *     x,y    テキスト原点（画面座標）
 *     width  読み方向の送り幅
 *     angle  読み方向（度）。0=左→右、-90=下→上（縦組み）
 *
 *   parsePages([{ page, items }]) -> {
 *     ok, reason, accounts[], debts[], issues[], hasIssues, summary, statuses[], meta{}
 *   }
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.CicParser = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  var VERSION = '1.0.1';
  var D2R = Math.PI / 180;

  /* 行の判定・文字の連結判定（pt） */
  var LINE_TOL = 4.0;
  var GAP = 4.0;

  /* 入金状況の記号 */
  var STATUS_LABEL = {
    A: 'A（未入金）',
    P: 'P（一部入金）',
    R: 'R（本人以外入金）',
    B: 'B（要確認）',
    C: 'C（要確認）'
  };
  var ISSUE_STATUS = { A: 1, P: 1, R: 1, B: 1, C: 1 };

  /* ============================================================ 文字列ユーティリティ */

  function toHalfWidth(s) {
    return String(s == null ? '' : s)
      .replace(/[Ａ-Ｚａ-ｚ０-９]/g, function (ch) {
        return String.fromCharCode(ch.charCodeAt(0) - 0xFEE0);
      })
      .replace(/[－―‐]/g, '-')
      .replace(/／/g, '/')
      .replace(/[　\s]+/g, ' ')
      .trim();
  }

  function cleanValue(s) {
    return String(s == null ? '' : s)
      .replace(/[　\u3000]+/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
  }

  function estimateWidth(str) {
    var w = 0;
    for (var i = 0; i < str.length; i++) {
      var c = str.charCodeAt(i);
      w += (c < 0x100 ? 4.6 : 8.3);
    }
    return w;
  }

  function parseAmount(text) {
    if (text == null) return null;
    var s = toHalfWidth(text).replace(/,/g, '');
    var m = /(-?\d+(?:\.\d+)?)\s*(千円|万円|円)/.exec(s);
    if (!m) return null;
    var n = parseFloat(m[1]);
    var unit = m[2];
    var mul = unit === '千円' ? 1000 : (unit === '万円' ? 10000 : 1);
    return Math.round(n * mul);
  }

  /* 令和07年02月26日 / R07.2.26 → {era:'R', y:7, m:2, d:26} */
  function parseEraDate(text) {
    if (!text) return null;
    var s = toHalfWidth(text);
    var m = /(令和|平成|昭和|R|H|S)\s*(\d{1,2})\s*年\s*(\d{1,2})\s*月\s*(\d{1,2})\s*日/.exec(s);
    if (!m) {
      m = /(令和|平成|昭和|R|H|S)\s*(\d{1,2})[.\/](\d{1,2})[.\/](\d{1,2})/.exec(s);
    }
    if (!m) return null;
    var era = m[1] === '令和' ? 'R' : m[1] === '平成' ? 'H' : m[1] === '昭和' ? 'S' : m[1];
    return { era: era, y: +m[2], m: +m[3], d: +m[4], raw: cleanValue(text) };
  }

  function periodOf(date) {
    if (!date) return '';
    return date.era + (date.y < 10 ? '0' + date.y : date.y) + ' ' + date.m + '月';
  }

  function periodFromText(text) {
    return periodOf(parseEraDate(text));
  }

  /* ============================================================ 座標の正規化 */

  function num(v, d) {
    var n = parseFloat(v);
    return isFinite(n) ? n : (d || 0);
  }

  /**
   * pdf.js の getTextContent() の items を、viewport 変換つきで取り込む。
   * viewportTransform は page.getViewport({scale:1}).transform（省略時は無変換）。
   */
  function itemsFromPdfJs(items, viewportTransform) {
    var vp = viewportTransform || [1, 0, 0, 1, 0, 0];
    /* 拡大率は viewport 側だけ。item.transform にはフォントサイズ(10倍等)が入っているので
       item.width に掛けると二重になる。 */
    var vpScale = Math.sqrt(vp[0] * vp[0] + vp[1] * vp[1]) || 1;
    var out = [];
    (items || []).forEach(function (it) {
      if (!it || it.str == null) return;
      if (!String(it.str).replace(/[\s\u3000]/g, '')) return;
      var t = it.transform || [1, 0, 0, 1, 0, 0];
      /* pdf.js Util.transform(vp, t) と同じ合成 */
      var a = vp[0] * t[0] + vp[2] * t[1];
      var b = vp[1] * t[0] + vp[3] * t[1];
      var x = vp[0] * t[4] + vp[2] * t[5] + vp[4];
      var y = vp[1] * t[4] + vp[3] * t[5] + vp[5];
      out.push({
        str: String(it.str),
        x: x,
        y: y,
        width: num(it.width, 0) * vpScale,
        angle: Math.atan2(b, a) / D2R
      });
    });
    return out;
  }

  function normalizeItems(items) {
    var out = [];
    (items || []).forEach(function (it) {
      if (!it) return;
      var str = it.str != null ? String(it.str) : (it.text != null ? String(it.text) : '');
      if (!str.replace(/[\s\u3000]/g, '')) return;
      var angle = num(it.angle, 0);
      var th = angle * D2R;
      var x = num(it.x, 0), y = num(it.y, 0);
      var w = num(it.width, 0);
      if (!(w > 0)) w = estimateWidth(str);
      var u = x * Math.cos(th) + y * Math.sin(th);
      var v = -x * Math.sin(th) + y * Math.cos(th);
      out.push({ str: str, u: u, v: v, w: w, len: str.length });
    });
    return out;
  }

  /* ============================================================ 行・文字列の復元 */

  /**
   * 行ごとに文字列を復元する。文字ごとに u 座標を持つので、
   * pdf.js が1文字ずつ返してきても、1行をまとめて返してきても同じように扱える。
   */
  function buildLines(items) {
    var sorted = items.slice().sort(function (a, b) { return a.v - b.v; });
    var lines = [];
    sorted.forEach(function (it) {
      var ln = lines[lines.length - 1];
      if (ln && Math.abs(it.v - ln.vAvg) <= LINE_TOL) {
        ln.items.push(it);
        ln.vSum += it.v;
        ln.vAvg = ln.vSum / ln.items.length;
      } else {
        lines.push({ v: it.v, vSum: it.v, vAvg: it.v, items: [it] });
      }
    });

    lines.forEach(function (ln) {
      ln.items.sort(function (a, b) { return a.u - b.u; });
      var chars = [];
      ln.items.forEach(function (it) {
        var step = it.w / Math.max(1, it.len);
        for (var i = 0; i < it.len; i++) {
          chars.push({ ch: it.str.charAt(i), u0: it.u + i * step, u1: it.u + (i + 1) * step });
        }
      });
      chars.sort(function (a, b) { return a.u0 - b.u0; });

      var text = '', charU = [], prevEnd = null, lastU = null;
      chars.forEach(function (c) {
        /* 離れた列どうしが繋がらないよう、一定以上の隙間は全角スペースで区切る */
        if (prevEnd != null && c.u0 - prevEnd > GAP * 2) {
          text += '\u3000';
          charU.push((prevEnd + c.u0) / 2);
        }
        text += c.ch;
        charU.push((c.u0 + c.u1) / 2);
        prevEnd = c.u1;
        lastU = c.u1;
      });
      ln.text = text;
      ln.charU = charU;
      ln.u0 = chars.length ? chars[0].u0 : 0;
      ln.u1 = lastU || 0;
    });
    return lines;
  }

  function centerOf(ln, start, end) {
    var sum = 0, n = 0;
    for (var i = start; i < end && i < ln.charU.length; i++) { sum += ln.charU[i]; n++; }
    return n ? sum / n : 0;
  }

  function matchRanges(ln, re) {
    var out = [], m;
    re.lastIndex = 0;
    while ((m = re.exec(ln.text)) !== null) {
      out.push({ text: m[0], index: m.index, end: m.index + m[0].length, m: m,
                 center: centerOf(ln, m.index, m.index + m[0].length) });
      if (m.index === re.lastIndex) re.lastIndex++;
    }
    return out;
  }

  /* 値の終わり: 次の番号ラベル / 括弧注記 / 見出し */
  var STOP_RE = /(?:^|\s)\d{1,2}\.|[（(][^）)]{0,24}[）)]|《|コメント\s*[:：]|受付日\s*[:：]|受付番号\s*[:：]/;

  function valueAfter(ln, endIdx) {
    var rest = ln.text.slice(endIdx);
    var m = STOP_RE.exec(rest);
    if (m && m.index > 0) rest = rest.slice(0, m.index);
    else if (m && m.index === 0) rest = '';
    return cleanValue(rest.replace(/\u3000/g, ' '));
  }

  /** ラベルに続く値を返す（同じ行のみ）。無ければ null。 */
  function findField(lines, labelRe) {
    for (var i = 0; i < lines.length; i++) {
      var ln = lines[i];
      var m = labelRe.exec(ln.text);
      if (!m) continue;
      var value = valueAfter(ln, m.index + m[0].length);
      return { line: ln, label: ln.text.substr(m.index, m[0].length), value: value };
    }
    return null;
  }

  function fieldValue(lines, labelRe) {
    var f = findField(lines, labelRe);
    return f ? f.value : '';
  }

  /* ============================================================ ブロック解析 */

  function parsePaymentTable(lines) {
    /* 《入金状況》の見出しを探し、その下の 年 / 月 / 状況 の3行を読む */
    var headIdx = -1;
    for (var i = 0; i < lines.length; i++) {
      if (/《\s*入金状況\s*》/.test(lines[i].text)) { headIdx = i; break; }
    }
    if (headIdx < 0) return null;

    var monthIdx = -1, monthMatches = null;
    for (var j = headIdx; j < lines.length && j <= headIdx + 6; j++) {
      var mm = matchRanges(lines[j], /(\d{1,2})\s*月/g);
      /* 「月」見出し1個だけの行は除く */
      var monthOnly = mm.filter(function (x) { return /^\d/.test(x.text); });
      if (monthOnly.length >= 6) {
        monthIdx = j;
        monthMatches = monthOnly;
        break;
      }
    }
    if (monthIdx < 0) return null;

    var monthLine = lines[monthIdx];
    var columns = monthMatches.map(function (x) {
      return { month: parseInt(x.m[1], 10), center: x.center, year: '' };
    });

    /* 年ラベル（R08 など）は行の先頭側にだけ印字される */
    var yearMatches = [];
    for (var k = Math.max(0, monthIdx - 2); k < monthIdx; k++) {
      var ym = matchRanges(lines[k], /([RHS])\s*(\d{1,2})(?!\d)/g)
        .concat(matchRanges(lines[k], /(令和|平成|昭和)\s*(\d{1,2})\s*年/g));
      if (ym.length) { yearMatches = ym; break; }
    }
    yearMatches.sort(function (a, b) { return a.center - b.center; });
    columns.forEach(function (col) {
      var best = null;
      yearMatches.forEach(function (y) {
        if (y.center <= col.center + 6) best = y;
      });
      if (best) {
        var era = best.m[1];
        era = era === '令和' ? 'R' : era === '平成' ? 'H' : era === '昭和' ? 'S' : era;
        var yy = best.m[2];
        col.year = era + (yy.length < 2 ? '0' + yy : yy);
      }
    });

    /* 状況行: 月行のすぐ下 */
    var statuses = [];
    var statusLine = null;
    for (var s = monthIdx + 1; s < lines.length && s <= monthIdx + 3; s++) {
      if (lines[s].v - monthLine.v > 26) break;
      if (/[$＄APRBC\-－―]/.test(lines[s].text)) { statusLine = lines[s]; break; }
    }
    if (statusLine) {
      var sm = matchRanges(statusLine, /[$＄APRBC\-－―]/g);
      sm.forEach(function (t) {
        var ch = t.text.replace(/＄/, '$').replace(/[－―]/, '-');
        var near = null, bestD = 1e9;
        columns.forEach(function (col) {
          var d = Math.abs(col.center - t.center);
          if (d < bestD) { bestD = d; near = col; }
        });
        if (near && bestD <= 18) {
          statuses.push({ year: near.year, month: near.month, status: ch,
                          char: t.text });
        }
      });
    }

    return { columns: columns, statuses: statuses };
  }

  function parseBlock(lines) {
    var acc = {
      lender: cleanValue(toHalfWidth(fieldValue(lines, /1\.\s*登録元会社\s*[:：]?/))),
      contractType: cleanValue(fieldValue(lines, /13\.\s*契約の内容\s*[:：]?/)),
      product: cleanValue(fieldValue(lines, /19\.\s*商品名1\s*[:：]?/)),
      fields: {}
    };

    var balFields = [
      { key: '残債額', re: /25\.\s*残債額\s*[:：]?/ },
      { key: '割賦残債額', re: /32\.\s*割賦残債額\s*[:：]?/ },
      { key: '残高', re: /36\.\s*残高\s*[:：]?/ }
    ];
    var chosen = null;
    balFields.forEach(function (f) {
      var v = fieldValue(lines, f.re);
      var yen = parseAmount(v);
      acc.fields[f.key] = { raw: v, yen: yen };
      if (chosen === null && yen != null && yen > 0) chosen = { raw: v, yen: yen, key: f.key };
    });
    if (!chosen) {
      /* 0円ばかりのときは、値がある最初の欄を残す */
      for (var i = 0; i < balFields.length; i++) {
        var f2 = acc.fields[balFields[i].key];
        if (f2.raw) { chosen = { raw: f2.raw, yen: f2.yen == null ? 0 : f2.yen, key: balFields[i].key }; break; }
      }
    }
    acc.balanceRaw = chosen ? chosen.raw : '';
    acc.balanceYen = chosen && chosen.yen != null ? chosen.yen : 0;
    acc.balanceField = chosen ? chosen.key : '';

    acc.issues = [];

    /* 異動（返済状況 / 経過状況 / 異動発生日） */
    var joukyou = fieldValue(lines, /26\.\s*返済状況\s*[:：]?/);
    var keika = fieldValue(lines, /27\.\s*経過状況\s*[:：]?/);
    var idoDateField = findField(lines, /[（(]\s*異動発生日\s*[）)]\s*[:：]?/);
    var idoDate = idoDateField ? parseEraDate(idoDateField.value) : null;
    if (/異動/.test(joukyou) || /異動/.test(keika) || idoDate) {
      acc.issues.push({
        type: '異動', label: '異動',
        period: periodOf(idoDate),
        detail: idoDate ? idoDate.raw : cleanValue(joukyou || keika),
        source: idoDate ? '異動発生日' : '返済状況'
      });
    }

    /* 遅延（支払遅延有無 / 遅延有無 / 遅延発生日） */
    var d34 = fieldValue(lines, /34\.\s*支払遅延有無\s*[:：]?/);
    var d45 = fieldValue(lines, /45\.\s*遅延有無\s*[:：]?/);
    var delayDateField = findField(lines, /[（(]\s*遅延発生日\s*[）)]\s*[:：]?/);
    var delayDate = delayDateField ? parseEraDate(delayDateField.value) : null;
    var delayFlag = false;
    [d34, d45].forEach(function (v) {
      if (!v) return;
      if (/無|なし|ない/.test(v)) return;
      if (/遅延|延滞|有/.test(v)) delayFlag = true;
    });
    if (delayFlag || delayDate) {
      acc.issues.push({
        type: '遅延', label: '遅延（支払遅延）',
        period: periodOf(delayDate),
        detail: delayDate ? delayDate.raw : cleanValue(d34 || d45),
        source: delayDate ? '遅延発生日' : '支払遅延有無'
      });
    }

    return acc;
  }

  /* ============================================================ 全体 */

  function parsePages(pages) {
    var allAccounts = [], allIssues = [], allStatuses = [];
    var pageCount = 0;

    (pages || []).forEach(function (pg) {
      pageCount++;
      var lines = buildLines(normalizeItems(pg.items));
      if (!lines.length) return;

      /* 1. 登録元会社 の行でブロックを区切る（1ページに複数ある場合にも対応） */
      var starts = [];
      lines.forEach(function (ln, i) {
        if (/(?:^|\s|　)1\.\s*登録元会社/.test(ln.text)) starts.push(i);
      });
      if (!starts.length) return;

      starts.forEach(function (start, idx) {
        var end = idx + 1 < starts.length ? starts[idx + 1] : lines.length;
        var blockLines = lines.slice(start, end);
        var acc = parseBlock(blockLines);
        if (!acc.lender && acc.balanceYen === 0 && !acc.fields['残債額'].raw) return;

        var table = parsePaymentTable(blockLines);
        var lender = acc.lender || '（会社名不明）';
        var issues = acc.issues.slice();

        if (table) {
          table.statuses.forEach(function (st) {
            allStatuses.push({ lender: lender, year: st.year, month: st.month, status: st.status });
            if (ISSUE_STATUS[st.status]) {
              issues.push({
                type: st.status,
                label: STATUS_LABEL[st.status] || st.status,
                period: (st.year ? st.year + ' ' : '') + st.month + '月',
                detail: '入金状況',
                source: '入金状況'
              });
            }
          });
        }

        var uniq = [], seen = {};
        issues.forEach(function (is) {
          var key = is.type + '|' + is.period + '|' + (is.detail || '');
          if (seen[key]) return;
          seen[key] = 1;
          is.lender = lender;
          is.product = acc.product;
          uniq.push(is);
        });

        allAccounts.push({
          lender: lender,
          contractType: acc.contractType,
          product: acc.product,
          balanceRaw: acc.balanceRaw,
          balanceYen: acc.balanceYen,
          balanceField: acc.balanceField,
          page: pg.page
        });
        allIssues = allIssues.concat(uniq);
      });
    });

    var debts = allAccounts
      .filter(function (a) { return a.balanceYen > 0; })
      .map(function (a) {
        return { lender: a.lender, balance: a.balanceRaw, balanceYen: a.balanceYen };
      });

    var hasIssues = allIssues.length > 0;
    var summary;
    if (!allAccounts.length) {
      summary = '';
    } else if (!hasIssues) {
      summary = '遅れ・A・P・異動なし';
    } else {
      var parts = allIssues.slice(0, 6).map(function (is) {
        return is.lender + ' ' + is.label + (is.period ? '（' + is.period + '）' : '');
      });
      summary = '⚠️ 要確認: ' + parts.join('、') + (allIssues.length > 6 ? ' ほか' : '');
    }

    return {
      ok: allAccounts.length > 0,
      reason: allAccounts.length > 0 ? '' : 'CIC（クレジット情報）のページが見つかりませんでした',
      accounts: allAccounts,
      debts: debts,
      issues: allIssues,
      hasIssues: hasIssues,
      summary: summary,
      statuses: allStatuses,
      meta: { version: VERSION, pages: pageCount, accounts: allAccounts.length }
    };
  }

  return {
    version: VERSION,
    parsePages: parsePages,
    itemsFromPdfJs: itemsFromPdfJs,
    /* テスト用の内部関数 */
    _internals: {
      toHalfWidth: toHalfWidth,
      parseAmount: parseAmount,
      parseEraDate: parseEraDate,
      buildLines: buildLines,
      normalizeItems: normalizeItems,
      parsePaymentTable: parsePaymentTable
    }
  };
});
