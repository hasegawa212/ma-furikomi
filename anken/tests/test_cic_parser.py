#!/usr/bin/env python3
"""anken/cic-parser.js の TDD テスト。

依存: quickjs (pip install quickjs)。Node が無い環境でも JS をそのまま実行して検証する。

    python3 tests/test_cic_parser.py

- 実データ: fixtures/sample_cic.json（extract_fixture.py で実CIC PDFから生成。個人情報のため未コミット）
  が無い場合は SKIP。
- 合成データ: A / P / R / 異動 / 遅延 / 0千円 / 複数ページ / 非CIC / 文字分割（pdf.jsの最悪ケース）
- 画面: index.html の組み込み（cic-parser.js の読み込み・結果カード・payload）
"""
import json
import math
import pathlib
import re
import sys

import quickjs

ROOT = pathlib.Path(__file__).resolve().parents[1]        # anken/
PARSER = ROOT / "cic-parser.js"
INDEX = ROOT / "index.html"
FIXTURE = ROOT / "tests" / "fixtures" / "sample_cic.json"

FAILS = []
PASSES = []
SKIPS = []


def check(name, cond, detail=""):
    if cond:
        PASSES.append(name)
    else:
        FAILS.append(name + ((" :: " + str(detail)) if detail else ""))


def run_js(script, pages=None):
    ctx = quickjs.Context()
    ctx.eval(PARSER.read_text(encoding="utf-8"))
    if pages is not None:
        ctx.set("__pages_json", json.dumps({"pages": pages}, ensure_ascii=False))
        ctx.eval("var PAGES = JSON.parse(__pages_json).pages;")
        out = ctx.eval("JSON.stringify(CicParser.parsePages(PAGES))")
    else:
        out = ctx.eval(script)
    return json.loads(out)


def parse(pages):
    return run_js(None, pages)


# ---------------------------------------------------------------- 合成データ
CH_W = 8.3  # CICの1文字ぶんの送り（実データ実測 ≒8.3pt）


def mk(text, u, v, width=None):
    """論理座標(u=読み方向, v=行方向) → 画面座標（実CICと同じ横書き）。"""
    w = width if width is not None else round(len(text) * CH_W, 2)
    return {"str": text, "x": u, "y": v, "width": w, "angle": 0}


def split_chars(items):
    """pdf.js が1文字ずつ返してくる最悪ケースを再現する。"""
    out = []
    for it in items:
        chars = list(it["str"])
        if len(chars) <= 1:
            out.append(it)
            continue
        n = len(chars)
        step = it["width"] / n
        th = math.radians(it.get("angle", 0))
        dx, dy = math.cos(th), math.sin(th)
        for i, ch in enumerate(chars):
            out.append({
                "str": ch,
                "x": it["x"] + i * step * dx,
                "y": it["y"] + i * step * dy,
                "width": step,
                "angle": it.get("angle", 0),
            })
    return out


MONTHS_R08 = ["11月", "10月", "9月", "8月", "7月", "6月", "5月", "4月", "3月", "2月", "1月", "12月"]
MONTHS_R07 = ["12月", "11月", "10月", "9月", "8月", "7月", "6月", "5月", "4月", "3月", "2月", "1月"]


def payment_table(status_map=None, u0=-784, step=32):
    """《入金状況》表。status_map = {(year, month): 'A'} のような指定。"""
    status_map = status_map or {}
    items = [mk("《入金状況》", -819, 483)]
    items += [mk("年", -810, 497), mk("R08", -787, 497), mk("R07", -432, 497)]
    items += [mk("月", -810, 511)]
    cols = []
    u = u0
    for y, months in (("R08", MONTHS_R08), ("R07", MONTHS_R07)):
        for m in months:
            items.append(mk(m, u, 511))
            cols.append((y, m, u))
            u += step
    items.append(mk("状況", -815, 525))
    statuses = []
    for y, m, cu in cols:
        st = status_map.get((y, m), "$")
        if st:
            items.append(mk(st, cu + 8, 525))
            statuses.append((y, m, st))
    return items


def block(v0=50, lender="㈱テストカード", balance="373千円", contract="カード等",
          product="ショッピング", extra=None, status_map=None, with_table=True):
    items = [
        mk("クレジット情報", -822, v0),
        mk("1/3件目", -690, v0),
        mk("1. 登録元会社 ：", -632, v0),
        mk(lender, -555, v0),
        mk("2. 保有期限 ：", -177, v0),
        mk("3. 氏名", -820, 95),
        mk("4. 生年月日", -820, 116),
        mk("34. 支払遅延有無", -247, 116),
        mk("13. 契約の内容", -820, 300),
        mk(contract, -660, 300),
        mk("25. 残債額", -512, 326),
        mk(balance, -331, 326),
        mk("(内ｷｬｯｼﾝｸﾞ残債額)", -486, 340),
        mk("0千円", -318, 340),
        mk("26. 返済状況", -512, 354),
        mk("19. 商品名1", -820, 397),
        mk(product, -621, 397),
        mk("32. 割賦残債額", -247, 88),
        mk("0千円", -49, 88),
        mk("36. 残高", -247, 200),
    ]
    if extra:
        items += extra
    if with_table:
        items += payment_table(status_map)
    return items


def test_real_sample():
    if not FIXTURE.exists():
        SKIPS.append("実PDFフィクスチャ無し（extract_fixture.py で生成）")
        return
    pages = json.loads(FIXTURE.read_text(encoding="utf-8"))["pages"]
    r = parse(pages)
    print("\n[real] sample_cic.pdf 解析結果:")
    print(json.dumps(r, ensure_ascii=False, indent=1)[:2500])

    check("real: ok", r.get("ok") is True, r.get("reason"))
    check("real: 3社", len(r.get("accounts") or []) == 3, len(r.get("accounts") or []))
    lenders = [a["lender"] for a in r.get("accounts", [])]
    check("real: 登録元会社", lenders == ["㈱NTTドコモ・フィナンシャルグループ",
                                           "株式会社NTTドコモ", "株式会社ジェーシービー"], lenders)
    bals = [a.get("balanceRaw") for a in r.get("accounts", [])]
    check("real: 残債額", bals == ["373千円", "115千円", "3千円"], bals)
    check("real: 借入3件", [d["balance"] for d in r.get("debts", [])] == ["373千円", "115千円", "3千円"],
          r.get("debts"))
    check("real: 契約内容", [a.get("contractType") for a in r.get("accounts", [])] ==
          ["カード等", "個品割賦", "カード等"], [a.get("contractType") for a in r.get("accounts", [])])
    check("real: 商品名", [a.get("product") for a in r.get("accounts", [])] ==
          ["ショッピング", "携帯電話", "キャッシング付"], [a.get("product") for a in r.get("accounts", [])])
    check("real: 問題なし", r.get("hasIssues") is False, r.get("issues"))
    check("real: summary", r.get("summary") == "遅れ・A・P・異動なし", r.get("summary"))
    check("real: 入金状況を読めた", len(r.get("statuses") or []) >= 40, len(r.get("statuses") or []))

    # pdf.js が1文字ずつ返す最悪ケースでも同じ結果になるか
    exploded = [{"page": p["page"], "items": split_chars(p["items"])} for p in pages]
    r2 = parse(exploded)
    check("real: 1文字分割でも同結果", [[a["lender"], a["balanceRaw"]] for a in r2.get("accounts", [])] ==
          [[a["lender"], a["balanceRaw"]] for a in r.get("accounts", [])],
          [a["lender"] for a in r2.get("accounts", [])])
    check("real: 1文字分割でも問題なし", r2.get("hasIssues") is False, r2.get("issues"))

    # pdf.js の transform（PDF座標系= y上向き・/Rotate 90）から読むアダプタ
    js_items = []
    for p in pages:
        arr = []
        for it in p["items"]:
            # 表示座標 (x,y) → PDF座標: x_pdf = y, y_pdf = x（Rotate90の逆）
            # transform の (a,b) はフォントサイズ倍（実データは10倍）。width はその倍率を含まない。
            arr.append({"str": it["str"], "width": it["width"], "height": 10,
                        "transform": [0, 10, -10, 0, it["y"], it["x"]]})
        js_items.append(arr)
    ctx = quickjs.Context()
    ctx.eval(PARSER.read_text(encoding="utf-8"))
    ctx.set("__tc", json.dumps(js_items, ensure_ascii=False))
    out = json.loads(ctx.eval("""
      (function(){
        var tcs = JSON.parse(__tc);
        var vp = [0, 1, 1, 0, 0, 0];  /* page.getViewport({scale:1}) rotate=90 */
        var pages = tcs.map(function(tc, i){
          return { page: i+1, items: CicParser.itemsFromPdfJs(tc, vp) };
        });
        return JSON.stringify(CicParser.parsePages(pages));
      })()
    """))
    check("real: pdf.js transform アダプタ", [a["balanceRaw"] for a in out.get("accounts", [])] ==
          ["373千円", "115千円", "3千円"], out.get("accounts"))
    check("real: pdf.js アダプタで問題なし", out.get("hasIssues") is False, out.get("issues"))


def test_clean():
    r = parse([{"page": 2, "items": block()}])
    check("clean: ok", r["ok"] is True, r.get("reason"))
    check("clean: 1社", len(r["accounts"]) == 1, r["accounts"])
    check("clean: 借入1件", len(r["debts"]) == 1, r["debts"])
    check("clean: 問題なし", r["hasIssues"] is False, r["issues"])
    check("clean: summary", r["summary"] == "遅れ・A・P・異動なし", r["summary"])


def test_status_a():
    r = parse([{"page": 2, "items": block(status_map={("R07", "8月"): "A"})}])
    check("A: 検出", r["hasIssues"] is True, r["issues"])
    iss = [i for i in r["issues"] if i["type"] == "A"]
    check("A: 1件", len(iss) == 1, r["issues"])
    if iss:
        check("A: 会社", iss[0]["lender"] == "㈱テストカード", iss[0])
        check("A: 時期", iss[0]["period"] == "R07 8月", iss[0])
        check("A: ラベル", "未入金" in iss[0]["label"], iss[0])
    check("A: summary", r["summary"].startswith("⚠️ 要確認"), r["summary"])


def test_status_p_r():
    r = parse([{"page": 2, "items": block(status_map={("R08", "10月"): "P", ("R08", "3月"): "R"})}])
    types = sorted(i["type"] for i in r["issues"])
    check("P/R: 検出", types == ["P", "R"], r["issues"])
    per = {i["type"]: i["period"] for i in r["issues"]}
    check("P: 時期", per.get("P") == "R08 10月", per)
    check("R: 時期", per.get("R") == "R08 3月", per)
    labels = {i["type"]: i["label"] for i in r["issues"]}
    check("P: label", "一部入金" in labels.get("P", ""), labels)
    check("R: label", "本人以外" in labels.get("R", ""), labels)


def test_idou():
    extra = [
        mk("異動", -431, 354),
        mk("(異動発生日)", -461, 368),
        mk("令和07年02月26日", -390, 368),
    ]
    r = parse([{"page": 2, "items": block(extra=extra)}])
    iss = [i for i in r["issues"] if i["type"] == "異動"]
    check("異動: 検出", len(iss) == 1, r["issues"])
    if iss:
        check("異動: 時期", iss[0]["period"] == "R07 2月", iss[0])
        check("異動: 発生日", "令和07年02月26日" in (iss[0].get("detail") or ""), iss[0])
        check("異動: 会社", iss[0]["lender"] == "㈱テストカード", iss[0])


def test_delay():
    extra = [
        mk("有", -160, 116),
        mk("(遅延発生日)", -196, 130),
        mk("令和07年03月05日", -125, 130),
    ]
    r = parse([{"page": 2, "items": block(extra=extra)}])
    iss = [i for i in r["issues"] if i["type"] == "遅延"]
    check("遅延: 検出", len(iss) == 1, r["issues"])
    if iss:
        check("遅延: 時期", iss[0]["period"] == "R07 3月", iss[0])
        check("遅延: 会社", iss[0]["lender"] == "㈱テストカード", iss[0])


def test_zero_balance():
    r = parse([{"page": 2, "items": block(balance="0千円")}])
    check("0千円: 借入0件", r["debts"] == [], r["debts"])
    check("0千円: 口座は残る", len(r["accounts"]) == 1, r["accounts"])
    check("0千円: 残債0", r["accounts"][0]["balanceYen"] == 0, r["accounts"][0])


def test_amount_formats():
    for raw, yen in (("1,234,567円", 1234567), ("0円", 0), ("300千円", 300000), ("50万円", 500000)):
        r = parse([{"page": 2, "items": block(balance=raw)}])
        check("金額: " + raw, r["accounts"][0]["balanceYen"] == yen, r["accounts"][0])


def test_multi_page():
    pages = [
        {"page": 2, "items": block(lender="Ａ社", balance="100千円")},
        {"page": 3, "items": block(lender="Ｂ社", balance="200千円", status_map={("R08", "11月"): "A"})},
    ]
    r = parse(pages)
    check("複数: 2社", [a["lender"] for a in r["accounts"]] == ["A社", "B社"], [a["lender"] for a in r["accounts"]])
    check("複数: 2件", len(r["debts"]) == 2, r["debts"])
    check("複数: Aは2社目", len([i for i in r["issues"] if i["type"] == "A"]) == 1, r["issues"])
    check("複数: 会社が正しく紐づく",
          [i["lender"] for i in r["issues"]] == ["B社"], [i["lender"] for i in r["issues"]])


def test_not_cic():
    items = [mk("請求書", -800, 100), mk("合計 100,000円", -700, 130),
             mk("株式会社サンプル", -790, 160)]
    r = parse([{"page": 1, "items": items}])
    check("非CIC: ok=false", r["ok"] is False, r)
    check("非CIC: 理由あり", bool(r.get("reason")), r.get("reason"))
    check("非CIC: 空", r["accounts"] == [] and r["debts"] == [], r)


def test_no_table():
    r = parse([{"page": 2, "items": block(with_table=False)}])
    check("表なし: 口座は読める", r["ok"] is True and len(r["accounts"]) == 1, r)
    check("表なし: 問題なし扱い", r["hasIssues"] is False, r["issues"])


def test_html_integration():
    html = INDEX.read_text(encoding="utf-8")
    check("html: parser読み込み", 'src="cic-parser.js"' in html or "src='cic-parser.js'" in html)
    check("html: 結果カード", 'id="cicCard"' in html, "cicCard が無い")
    check("html: pdf.js CDN", "cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/" in html
          and "pdf.min.js" in html and "pdf.worker.min.js" in html)
    check("html: cicSummary", "cicSummary" in html)
    check("html: cicOk payload", re.search(r"cicOk\s*:\s*cicOk\(\)", html) is not None)

    check("html: 支給区分のvalue不変", 'value="規定内支給希望"' in html and 'value="規定外支給希望"' in html,
          "送信値（GAS連携）を変えてはいけない")
    check("html: 支給区分の表示ラベル", "通常（規定内支給）" in html and "特別（規定外支給）" in html)

    # インラインスクリプトの構文検証（実行はしない）
    scripts = re.findall(r"<script(?![^>]*src=)[^>]*>(.*?)</script>", html, re.S)
    ctx = quickjs.Context()
    ctx.eval("var __err=null;")
    for s in scripts:
        ctx.set("__src", s)
        ok = ctx.eval("(function(){try{ new Function(__src); return true; }catch(e){ __err=String(e); return false; }})()")
        check("html: インラインJS構文", ok is True, ctx.eval("__err"))


def main():
    if not PARSER.exists():
        print("✗ cic-parser.js がありません（RED）")
        sys.exit(1)
    for fn in (test_real_sample, test_clean, test_status_a, test_status_p_r, test_idou,
               test_delay, test_zero_balance, test_amount_formats, test_multi_page,
               test_not_cic, test_no_table, test_html_integration):
        try:
            fn()
        except Exception as e:  # noqa: BLE001
            FAILS.append(fn.__name__ + " :: 例外 " + repr(e))
    print(f"\nPASS {len(PASSES)} / FAIL {len(FAILS)} / SKIP {len(SKIPS)}")
    for s in SKIPS:
        print("  SKIP:", s)
    for f in FAILS:
        print("  ✗", f)
    sys.exit(1 if FAILS else 0)


if __name__ == "__main__":
    main()
