#!/usr/bin/env python3
"""anken/board/board-logic.js（進捗ボードの純粋ロジック）の TDD テスト。

依存: quickjs (pip install quickjs)。Node が無い環境でも JS をそのまま実行して検証する。

    python3 tests/test_board_logic.py

- ロジック: GAS応答の解釈（正常／旧版／HTML／通信エラー）、日付・月別集計、
  状態・担当者フィルタ、検索、並び順、まとめ（buildModel）
- 画面: board/index.html の GAS 直結・iPhoneメタ・フィルタUI・Pickle非依存
"""
import json
import pathlib
import re
import sys

import quickjs

ROOT = pathlib.Path(__file__).resolve().parents[1]        # anken/
LOGIC = ROOT / "board" / "board-logic.js"
BOARD = ROOT / "board" / "index.html"

FAILS = []
PASSES = []
SKIPS = []


def check(name, cond, detail=""):
    if cond:
        PASSES.append(name)
    else:
        FAILS.append(name + ((" :: " + str(detail)) if detail else ""))


def logic(expr, **env):
    """board-logic.js を読み、env を JS 変数として渡して式を評価する。"""
    ctx = quickjs.Context()
    ctx.eval(LOGIC.read_text(encoding="utf-8"))
    for k, v in env.items():
        ctx.set("__" + k, json.dumps(v, ensure_ascii=False))
        ctx.eval("var %s = JSON.parse(__%s);" % (k, k))
    out = ctx.eval("JSON.stringify(" + expr + ")")
    return json.loads(out)


# ---------------------------------------------------------------- テストデータ
def row(no, at, name, staff, status="投稿完了", owner="", **kw):
    d = {
        "submittedAt": at, "noLabel": "No.%d" % no, "name": name, "staff": staff,
        "companion": kw.get("companion", "単独"), "status": status,
        "ts04": kw.get("ts04", "1764000000.000100"),
        "ts05": kw.get("ts05", "1764000001.000200"),
        "fileCount": kw.get("fileCount", 2),
        "permalink04": kw.get("permalink04", "https://example.slack.com/archives/C08GAE2QWLA/p1764000000000100"),
        "businessOwner": owner,
    }
    return d


ITEMS = [
    row(431, "2026/12/03 10:00", "山田 太郎", "坂本 塁", owner="嶺田 勝", fileCount=3),
    row(432, "2026/12/03 09:00", "テスト 太郎", "上田 歩", status="テスト完了", owner=""),
    row(430, "2026/12/02 15:30", "佐藤 花子", "上田 歩", owner=""),
    row(429, "2026/11/20 11:00", "鈴木 一郎", "坂本 塁", owner="薮 龍之輔"),
    row(428, "2026/11/05 09:10", "高橋 次郎", "青木 龍馬", status="受付", owner=""),
    row(427, "2026/09/30 18:00", "田中 三郎", "上田 歩", owner="長谷川 徹"),
    row(426, "2026/08/01 08:00", "伊藤 四郎", "坂本 塁", owner="藪 龍之輔"),
    row(425, "2026/07/31 22:00", "渡辺 五郎", "坂本 塁", owner="嶺田 勝"),  # 今期より前
]
RESP = json.dumps({"ok": True, "items": ITEMS}, ensure_ascii=False)
TODAY = "2026-12-03"


def model(text=RESP):
    return logic("BoardLogic.buildModel(text, {today: today, periodStart: '2026-08'})",
                 text=text, today=TODAY)


# ---------------------------------------------------------------- 1. GAS応答の解釈
def test_parse_ok():
    r = logic("BoardLogic.parseResponse(text)", text=RESP)
    check("応答: 正常な items を ok と判定", r["state"] == "ok", r["state"])
    check("応答: items 件数", len(r["items"]) == len(ITEMS), len(r["items"]))
    it = r["items"][0]
    check("応答: No. を数値化", it["no"] == 431, it.get("no"))
    check("応答: No.ラベル保持", it["noLabel"] == "No.431", it.get("noLabel"))
    check("応答: 業務担当を表示名へ", it["owner"] == "嶺田", it.get("owner"))
    check("応答: 日付を ISO 化", it["date"] == "2026-12-03", it.get("date"))
    check("応答: 月キー", it["month"] == "2026-12", it.get("month"))


def test_parse_empty_items():
    r = logic("BoardLogic.parseResponse(text)", text=json.dumps({"ok": True, "items": []}))
    check("応答: items が空配列なら ok（データなし）", r["state"] == "ok" and r["items"] == [], r)


def test_parse_old_gas():
    old = json.dumps({"ok": True, "service": "MA_案件相談シート_API", "version": "1.1",
                      "time": "2026/12/03 19:39"})
    r = logic("BoardLogic.parseResponse(text)", text=old)
    check("応答: 旧版GAS（itemsなし）を stale と判定", r["state"] == "stale", r["state"])
    check("応答: 旧版GASで更新案内を出す",
          "GAS側を最新コードへ更新すると自動集計が表示されます" in r["message"], r["message"])
    check("応答: 旧版GASの版を拾う", r.get("version") == "1.1", r.get("version"))


def test_parse_html():
    r = logic("BoardLogic.parseResponse(text)", text="<!DOCTYPE html><html><body>Error</body></html>")
    check("応答: HTMLが返ったら stale", r["state"] == "stale", r["state"])
    check("応答: HTMLでも更新案内を出す",
          "GAS側を最新コードへ更新すると自動集計が表示されます" in r["message"], r["message"])


def test_parse_unknown_action():
    r = logic("BoardLogic.parseResponse(text)",
              text=json.dumps({"ok": False, "message": "不明な action です: board"}, ensure_ascii=False))
    check("応答: 不明な action は stale", r["state"] == "stale", r["state"])
    check("応答: 不明actionでも更新案内",
          "GAS側を最新コードへ更新すると自動集計が表示されます" in r["message"], r["message"])


def test_parse_broken():
    for txt in ("", "   ", "{壊れた"):
        r = logic("BoardLogic.parseResponse(text)", text=txt)
        check("応答: 壊れた応答(%r)で例外を投げない" % txt, r["state"] in ("stale", "error"), r["state"])
    r = logic("BoardLogic.parseResponse(text)", text="")
    check("応答: 空応答は error", r["state"] == "error", r["state"])
    check("応答: 空応答に再読み込み案内",
          "再読み込み" in r["message"] or "更新" in r["message"], r["message"])


def test_actions():
    a = logic("BoardLogic.ACTIONS.join(',')")
    check("通信: getBoardData を先に試す", a.split(",")[0] == "getBoardData", a)
    check("通信: board も試す（仕様のaction=board）", "board" in a.split(","), a)


# ---------------------------------------------------------------- 2. 業務担当の整形
def test_owner_label():
    cases = {
        "嶺田 勝": "嶺田", "嶺田": "嶺田",
        "薮 龍之輔": "藪", "藪 龍之輔": "藪", "藪龍之輔": "藪",
        "長谷川 徹": "長谷川徹", "長谷川徹": "長谷川徹",
        "": "未割当", "   ": "未割当", None: "未割当",
        "長谷川 光": "長谷川 光",
    }
    for src, want in cases.items():
        got = logic("BoardLogic.ownerLabel(v)", v=src)
        check("担当: %r → %r" % (src, want), got == want, got)


def test_owner_list():
    owners = logic("BoardLogic.OWNERS.map(function(o){return o.label;})")
    check("担当: チップは嶺田・藪・長谷川徹・未割当",
          owners == ["嶺田", "藪", "長谷川徹", "未割当"], owners)


# ---------------------------------------------------------------- 3. 日付
def test_parse_date():
    cases = [
        ("2026/12/03 19:39", "2026-12-03", "2026-12"),
        ("2026/7/5 9:05", "2026-07-05", "2026-07"),
        ("2026-08-01", "2026-08-01", "2026-08"),
        ("2026-08-01T10:00:00.000Z", "2026-08-01", "2026-08"),
        ("Thu Dec 03 2026 03:56:00 GMT+0900 (Japan Standard Time)", "2026-12-03", "2026-12"),
        ("Mon Aug 31 2026 00:00:00 GMT+0900 (Japan Standard Time)", "2026-08-31", "2026-08"),
        ("Thu Dec 03 2026", "2026-12-03", "2026-12"),
        ("2026年12月3日 19:39", "2026-12-03", "2026-12"),
        ("2026/12/03", "2026-12-03", "2026-12"),
        ("あとで", None, None),
        ("", None, None),
        (None, None, None),
    ]
    for src, iso, mo in cases:
        r = logic("(function(){var d=BoardLogic.parseDate(v);return d?{iso:d.iso,month:d.month}:null;})()", v=src)
        if iso is None:
            check("日付: %r → null" % (src,), r is None, r)
        else:
            check("日付: %r → %s" % (src, iso), r and r["iso"] == iso and r["month"] == mo, r)


def test_parse_date_gas_sheet():
    # GAS の getBoardData は日付セルを Date.toString() で返すことがある
    d = model()
    first = d["items"][0]
    check("日付: 一覧の先頭は 2026-12-03", first["date"] == "2026-12-03", first)
    check("日付: 一覧の先頭は No.431", first["no"] == 431, first)


def test_monthly_counts():
    m = model()["months"]
    got = {x["month"]: x["count"] for x in m}
    check("月別: 2026-08〜2026-12 の5か月", [x["month"] for x in m] ==
          ["2026-08", "2026-09", "2026-10", "2026-11", "2026-12"], [x["month"] for x in m])
    check("月別: 8月=1", got.get("2026-08") == 1, got.get("2026-08"))
    check("月別: 9月=1", got.get("2026-09") == 1, got.get("2026-09"))
    check("月別: 10月=0（0件も出す）", got.get("2026-10") == 0, got.get("2026-10"))
    check("月別: 11月=2", got.get("2026-11") == 2, got.get("2026-11"))
    check("月別: 12月=2（テストは数えない）", got.get("2026-12") == 2, got.get("2026-12"))
    check("月別: 表示ラベル", m[0]["label"] == "2026年8月" and m[0]["short"] == "8月", m[0])


def test_period_scope():
    d = model()
    nos = [x["no"] for x in d["items"]]
    check("期間: 2026年8月より前は一覧から除外", 425 not in nos, nos)
    check("期間: 2026-08-01 は含む", 426 in nos, nos)


def test_out_of_scope_count():
    d = model()
    check("期間: 対象外の件数を返す", d["outOfScope"]["count"] == 1, d["outOfScope"])
    check("期間: 対象外の最新日", d["outOfScope"]["newest"] == "2026-07-31", d["outOfScope"])


# ---------------------------------------------------------------- 4. まとめ
def test_stats():
    s = model()["stats"]
    check("集計: 合計=6（テストを除く）", s["total"] == 6, s["total"])
    check("集計: 今月=2", s["thisMonth"] == 2, s["thisMonth"])
    check("集計: 先月=2", s["lastMonth"] == 2, s["lastMonth"])
    check("集計: 業務担当確定=4", s["assigned"] == 4, s["assigned"])
    check("集計: 未割当=2", s["unassigned"] == 2, s["unassigned"])
    check("集計: テスト=1", s["tests"] == 1, s["tests"])


def test_by_owner():
    by = {x["label"]: x["count"] for x in model()["stats"]["byOwner"]}
    check("集計: 担当別 嶺田=1", by.get("嶺田") == 1, by)
    check("集計: 担当別 藪=2", by.get("藪") == 2, by)
    check("集計: 担当別 長谷川徹=1", by.get("長谷川徹") == 1, by)
    check("集計: 担当別 未割当=2", by.get("未割当") == 2, by)


def test_sort():
    nos = [x["no"] for x in model()["items"]]
    check("並び: 新しい順（テストは別枠）", nos == [431, 430, 429, 428, 427, 426], nos)


# ---------------------------------------------------------------- 5. フィルタ
def f(**kw):
    opts = {"filter": "all", "owner": "", "query": ""}
    opts.update(kw)
    return logic("BoardLogic.filterItems(items, opts)", items=ITEMS, opts=opts)


def nos_of(rows):
    return sorted(x["noLabel"] for x in rows)


def test_filter_status():
    all_n = nos_of(f())
    check("フィルタ: すべて=8（期間前も含む生データ）", len(all_n) == 8, all_n)
    posted = nos_of(f(filter="posted"))
    check("フィルタ: 投稿完了=6（期間前のNo.425含む）",
          posted == ["No.425", "No.426", "No.427", "No.429", "No.430", "No.431"], posted)
    test_only = nos_of(f(filter="test"))
    check("フィルタ: テスト=1", test_only == ["No.432"], test_only)
    assigned = nos_of(f(filter="assigned"))
    check("フィルタ: 業務担当確定=5（期間前含む）",
          assigned == ["No.425", "No.426", "No.427", "No.429", "No.431"], assigned)
    un = nos_of(f(filter="unassigned"))
    check("フィルタ: 業務担当未割当=3", un == ["No.428", "No.430", "No.432"], un)
    check("フィルタ: 未知のキーはすべて扱い", len(f(filter="zzz")) == 8)


def test_filter_owner():
    r = nos_of(f(owner="嶺田"))
    check("担当フィルタ: 嶺田=2", r == ["No.425", "No.431"], r)
    r = nos_of(f(owner="藪"))
    check("担当フィルタ: 藪=2", r == ["No.426", "No.429"], r)
    r = nos_of(f(owner="長谷川徹"))
    check("担当フィルタ: 長谷川徹=1", r == ["No.427"], r)
    r = nos_of(f(owner="未割当"))
    check("担当フィルタ: 未割当=3", r == ["No.428", "No.430", "No.432"], r)


def test_search():
    check("検索: お客様名（漢字）", nos_of(f(query="山田")) == ["No.431"])
    check("検索: お客様名（姓のみ）", nos_of(f(query="佐藤")) == ["No.430"])
    check("検索: No. 数字", nos_of(f(query="429")) == ["No.429"])
    check("検索: No. ラベル", nos_of(f(query="No.427")) == ["No.427"])
    check("検索: 小文字 no.", nos_of(f(query="no.427")) == ["No.427"])
    check("検索: 営業担当", nos_of(f(query="坂本")) == ["No.425", "No.426", "No.429", "No.431"])
    check("検索: 業務担当", nos_of(f(query="藪")) == ["No.426", "No.429"])
    check("検索: 空白は無視", nos_of(f(query="  山田  ")) == ["No.431"])
    check("検索: 全角スペースは無視", nos_of(f(query="山田　太郎")) == ["No.431"])
    check("検索: 該当なし", f(query="zzz") == [])
    check("検索: 空なら全件", len(f(query="")) == 8)


def test_normalize_idempotent():
    """正規化済みの案件を filterItems に通しても日付・月が消えない（画面の不具合の再発防止）。"""
    d = model()
    kept = logic("BoardLogic.filterItems(items, {filter:'all'})", items=d["items"])
    check("正規化: 二重正規化しても件数が同じ", len(kept) == len(d["items"]), (len(kept), len(d["items"])))
    check("正規化: 二重正規化しても日付が残る", all(x["date"] for x in kept), [x["date"] for x in kept])
    check("正規化: 二重正規化しても月が残る", all(x["month"] for x in kept), [x["month"] for x in kept])
    check("正規化: 二重正規化しても担当が残る", kept[0]["owner"] == "嶺田", kept[0]["owner"])
    by = logic("(function(){var out={};BoardLogic.filterItems(items,{filter:'all'}).forEach(function(x){out[x.month]=(out[x.month]||0)+1});return out;})()", items=d["items"])
    check("正規化: 月別件数が変わらない", by == {"2026-12": 2, "2026-11": 2, "2026-09": 1, "2026-08": 1}, by)


def test_filter_combined():
    r = nos_of(f(filter="posted", owner="藪", query="鈴木"))
    check("複合: 投稿完了×藪×鈴木 = 429", r == ["No.429"], r)


# ---------------------------------------------------------------- 6. 画面モデル
def test_model_ok():
    d = model()
    check("モデル: 正常時 ok", d["state"] == "ok", d["state"])
    check("モデル: メッセージ空", d["message"] == "", d["message"])
    check("モデル: 一覧は期間内6件（テスト除く）", len(d["items"]) == 6, len(d["items"]))
    check("モデル: テストは別枠1件", len(d["tests"]) == 1 and d["tests"][0]["no"] == 432, d["tests"])
    check("モデル: 生成日時を持つ", bool(d.get("generatedAt")), d.get("generatedAt"))


def test_model_stale():
    old = json.dumps({"ok": True, "version": "1.1", "time": "2026/12/03 19:39"})
    d = model(old)
    check("モデル: 旧版なら stale", d["state"] == "stale", d["state"])
    check("モデル: 旧版でも一覧は空配列", d["items"] == [], d["items"])
    check("モデル: 旧版でもテスト枠は空", d["tests"] == [], d["tests"])
    check("モデル: 旧版でも集計は0", d["stats"]["total"] == 0, d["stats"])
    check("モデル: 旧版の案内文", "GAS側を最新コードへ更新すると自動集計が表示されます" in d["message"], d["message"])


# ---------------------------------------------------------------- 7. 画面（index.html）
def test_board_html():
    html = BOARD.read_text(encoding="utf-8")
    check("html: board-logic.js を読み込む", re.search(r'src="board-logic\.js\?v=', html) is not None
          or 'src="board-logic.js"' in html)
    check("html: GAS URL", "https://script.google.com/macros/s/AKfycbzQ01bOeyh3u_yeJVU2w4pBH5uwCyZtVOvu4dCHUc5CgPZsrwrTi-jSAEmu04N5Kl2tHQ/exec" in html)
    check("html: apple-mobile-web-app-capable", 'name="apple-mobile-web-app-capable" content="yes"' in html)
    check("html: apple-mobile-web-app-title=進捗ボード",
          re.search(r'name="apple-mobile-web-app-title" content="進捗ボード"', html) is not None)
    check("html: apple-touch-icon ../", "../apple-touch-icon.png?v=1" in html)
    check("html: 濃紺 #17325d", "#17325d" in html)
    check("html: フォームへ戻る（../）", re.search(r'href="\.\./?"', html) is not None)
    check("html: 更新ボタン", 'id="refreshBtn"' in html)
    check("html: 検索入力", 'id="q"' in html)
    check("html: 状態フィルタの描画元", 'id="stateChips"' in html and 'L.FILTERS' in html)
    check("html: 担当フィルタの描画元", 'id="ownerChips"' in html)
    logic_src = LOGIC.read_text(encoding="utf-8")
    for label in ("すべて", "投稿完了", "業務担当確定", "業務担当未割当", "テスト"):
        check("logic: フィルタに「%s」" % label, label in logic_src)
    for label in ("嶺田", "藪", "長谷川徹", "未割当"):
        check("logic: 業務担当に「%s」" % label, label in logic_src)
    check("html: フォールバック枠", 'id="fallbackBox"' in html)
    check("html: #04 を開く", "#04" in html)
    check("html: 今月・先月", "今月" in html and "先月" in html)
    check("html: 月別カードの枠", 'id="chart"' in html)
    check("html: viewport", 'name="viewport"' in html)
    # Pickle非依存
    low = html.lower()
    check("html: Pickle非依存（/api/ を呼ばない）", "/api/" not in low)
    check("html: Pickle非依存（localStorage不使用）", "localstorage" not in low)
    check("html: Slackトークンを置かない", "xoxb" not in low and "xoxp" not in low)
    # インラインJSの構文検証（実行はしない）
    scripts = re.findall(r"<script(?![^>]*src=)[^>]*>(.*?)</script>", html, re.S)
    ctx = quickjs.Context()
    ctx.eval("var __err=null;")
    for s in scripts:
        ctx.set("__src", s)
        ok = ctx.eval("(function(){try{ new Function(__src); return true; }catch(e){ __err=String(e); return false; }})()")
        check("html: インラインJS構文", ok is True, ctx.eval("__err"))


def test_board_logic_umd():
    src = LOGIC.read_text(encoding="utf-8")
    check("logic: UMD（module.exports）", "module.exports" in src)
    check("logic: グローバル BoardLogic", "BoardLogic" in src)
    check("logic: Pickle非依存", "pickle" not in src.lower())


def main():
    if not LOGIC.exists():
        print("✗ board-logic.js がありません（RED）")
        sys.exit(1)
    for fn in (test_parse_ok, test_parse_empty_items, test_parse_old_gas, test_parse_html,
               test_parse_unknown_action, test_parse_broken, test_actions,
               test_owner_label, test_owner_list, test_parse_date, test_parse_date_gas_sheet,
               test_monthly_counts,
               test_period_scope, test_out_of_scope_count, test_stats, test_by_owner,
               test_sort, test_filter_status, test_filter_owner, test_search,
               test_normalize_idempotent, test_filter_combined, test_model_ok, test_model_stale,
               test_board_html, test_board_logic_umd):
        try:
            fn()
        except Exception as e:  # noqa: BLE001
            FAILS.append(fn.__name__ + " :: 例外 " + repr(e))
    print("\nPASS %d / FAIL %d / SKIP %d" % (len(PASSES), len(FAILS), len(SKIPS)))
    for s in SKIPS:
        print("  SKIP:", s)
    for f in FAILS:
        print("  ✗", f)
    sys.exit(1 if FAILS else 0)


if __name__ == "__main__":
    main()
