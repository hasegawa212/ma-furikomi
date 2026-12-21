"""同行者選定システム（closer）のテスト。

GAS の集計ロジックは Node で実際に動かして確かめる（文字列の有無だけでは、
分類の誤りやページ送りの取りこぼしを止められないため）。
"""

import json
import re
import shutil
import subprocess
from pathlib import Path

import pytest

HERE = Path(__file__).resolve().parent
HTML = HERE / "index.html"
GS = HERE / "gas" / "Code.gs"
BUILD = HERE / "build_closer_site.py"

NODE = shutil.which("node")
needs_node = pytest.mark.skipif(NODE is None, reason="node が無い環境")


def run_gas(js_body: str):
    """Code.gs を読み込んだうえで js_body を実行し、最後に print した JSON を返す。"""
    script = GS.read_text(encoding="utf-8") + "\n;(function(){\n" + js_body + "\n})();\n"
    out = subprocess.run(
        [NODE, "-e", script], capture_output=True, text=True, timeout=30, check=True
    )
    return json.loads(out.stdout.strip().splitlines()[-1])


# ---------------------------------------------------------------- 画面の構造


def test_independent_closer_html_structure():
    html = HTML.read_text(encoding="utf-8")
    assert "AI非依存・独立稼働" in html
    assert "outcomeSummaryCard" in html
    assert "全体商談数" in html
    assert "実行（成約・申込）" in html
    assert "再訪（追客・検討）" in html
    assert "打ち切り（失注）" in html
    assert "saveAndFetchGas" in html
    assert "武田" in html and "小林" in html and "坂本" in html


def test_gas_code_has_required_functions():
    gs = GS.read_text(encoding="utf-8")
    for fn in [
        "classifyDealOutcome",
        "fetchSlackDealOutcomes_",
        "fetchCalendarAppts_",
        "measureDrivingKm_",
        "doGet",
        "dailyNotify",
        "installDailyTrigger",
    ]:
        assert f"function {fn}(" in gs


def test_build_script_and_page_share_the_same_hardening():
    """index.html は build_closer_site.py の出力。片方だけ直すと再生成で戻る。"""
    html = HTML.read_text(encoding="utf-8")
    build = BUILD.read_text(encoding="utf-8")
    for marker in ["function esc(", "function isGasUrl(", "esc(r.rep)", "esc(d.label)", "isGasUrl(u)"]:
        assert marker in html, marker
        assert marker in build, marker


def test_gas_output_is_escaped_before_innerhtml():
    html = HTML.read_text(encoding="utf-8")
    assert "<td>${r.rep}</td>" not in html
    assert "📊 ${d.label}</strong>" not in html


# ---------------------------------------------------------------- 結果の分類


@needs_node
@pytest.mark.parametrize(
    "text,expected",
    [
        ("申込", "実行"),
        ("成約", "実行"),
        ("審査待ち", "実行"),
        ("決済待ち", "実行"),
        ("検討の結果、申込", "実行"),  # 旧版は「検討」に先に当たって再訪になっていた
        ("提案済み→申込", "実行"),
        ("契約検討中", "再訪"),
        ("申込予定", "再訪"),
        ("再訪", "再訪"),
        ("持ち帰り検討", "再訪"),
        ("審査NG", "打ち切り"),
        ("審査ＮＧ", "打ち切り"),  # 全角
        ("審査ng", "打ち切り"),  # 小文字
        ("申込→キャンセル", "打ち切り"),
        ("お断り", "打ち切り"),
        ("*申込*", "実行"),  # Slack の太字
        ("", "その他"),
        ("⸻", "その他"),
        ("連絡つかず", "その他"),
    ],
)
def test_classify(text, expected):
    got = run_gas(f"console.log(JSON.stringify(classifyDealOutcome({json.dumps(text)})));")
    assert got == expected


# ---------------------------------------------------------------- 報告の読み取り


REPORT = "【面談日】12/3\n・担当営業：坂本\n・結果：申込"


@needs_node
@pytest.mark.parametrize(
    "text,label,expected",
    [
        (REPORT, "結果", "申込"),
        ("【面談日】12/3\n・担当営業: 坂本\n・結果: 再訪", "結果", "再訪"),  # 半角コロン
        ("【面談日】12/3\n*・結果：* 申込", "結果", "申込"),  # 太字
        ("【面談日】12/3\n・結果：\n・担当営業：坂本", "結果", ""),  # 空欄が次の行を拾わない
        ("【面談日】12/3\n・審査結果：承認\n・結果：再訪", "結果", "再訪"),  # 別項目に当たらない
    ],
)
def test_pick_report_field(text, label, expected):
    got = run_gas(
        f"console.log(JSON.stringify(pickReportField_({json.dumps(text)}, {json.dumps(label)})));"
    )
    assert got == expected


@needs_node
def test_reports_without_result_still_count_in_total():
    msgs = [
        {"text": REPORT},
        {"text": "【面談日】12/4\n・担当営業：武田\n・結果："},  # 結果が空
        {"text": "【面談日】12/5\n・担当営業：武田"},  # 結果欄そのものが無い
        {"text": "雑談"},  # 報告ではない
    ]
    s = run_gas(f"console.log(JSON.stringify(summarizeDealReports_({json.dumps(msgs)})));")
    assert s["total"] == 3
    assert s["exec"] == 1 and s["other"] == 2 and s["no_result"] == 2
    assert s["by_rep"]["武田"]["total"] == 2
    assert s["exec"] + s["revisit"] + s["stop"] + s["other"] == s["total"]


# ---------------------------------------------------------------- Slack のページ送り


@needs_node
def test_slack_history_follows_cursor():
    """旧版は limit=100 の 1 回だけで、101 件目以降を黙って落としていた。"""
    body = """
    var pages = [
      {ok: true, messages: new Array(200).fill({text: 'a'}), response_metadata: {next_cursor: 'c1'}},
      {ok: true, messages: new Array(150).fill({text: 'b'}), response_metadata: {next_cursor: ''}}
    ];
    var calls = [];
    globalThis.UrlFetchApp = {fetch: function(url) {
      calls.push(url);
      var p = pages[calls.length - 1];
      return {getContentText: function() { return JSON.stringify(p); }};
    }};
    var r = fetchSlackHistory_('tok', 'C1', 0);
    console.log(JSON.stringify({n: r.messages.length, err: r.error, calls: calls}));
    """
    r = run_gas(body)
    assert r["n"] == 350
    assert r["err"] == ""
    assert "cursor=c1" in r["calls"][1]


@needs_node
def test_slack_error_midway_is_reported_not_hidden():
    body = """
    var pages = [
      {ok: true, messages: [{text: 'a'}], response_metadata: {next_cursor: 'c1'}},
      {ok: false, error: 'ratelimited'}
    ];
    var n = 0;
    globalThis.UrlFetchApp = {fetch: function() {
      var p = pages[n++];
      return {getContentText: function() { return JSON.stringify(p); }};
    }};
    var r = fetchSlackHistory_('tok', 'C1', 0);
    console.log(JSON.stringify({n: r.messages.length, err: r.error}));
    """
    r = run_gas(body)
    assert r == {"n": 1, "err": "ratelimited"}


# ---------------------------------------------------------------- JSONP


@needs_node
@pytest.mark.parametrize(
    "cb,ok",
    [
        ("cb", True),
        ("jQuery123_456", True),
        ("app.handlers.onData", True),
        ("alert(1)//", False),
        ("x;fetch('//evil')", False),
        ("", False),
    ],
)
def test_jsonp_callback_whitelist(cb, ok):
    got = run_gas(f"console.log(JSON.stringify(isSafeCallback_({json.dumps(cb)})));")
    assert got is ok


# ---------------------------------------------------------------- 朝の通知


@needs_node
def test_daily_message_contents():
    summary = {
        "total": 10, "exec": 4, "revisit": 5, "stop": 1, "other": 0, "no_result": 2, "days": 30,
        "warning": "",
        "by_rep": {"坂本": {"total": 3, "exec": 2, "revisit": 1, "stop": 0, "other": 0},
                   "武田": {"total": 7, "exec": 2, "revisit": 4, "stop": 1, "other": 0}},
    }
    msg = run_gas(
        f"console.log(JSON.stringify(buildDailyMessage_({json.dumps(summary)}, [{{}}, {{}}], '12/21')));"
    )
    assert "全体 10 本中" in msg
    assert "実行 4 本（40%）" in msg
    assert "結果欄が空の報告 2 本" in msg
    assert "向こう7日のアポ：2 件" in msg
    # 件数の多い担当から並ぶ
    assert msg.index("武田") < msg.index("坂本")


@needs_node
def test_daily_message_says_when_sources_fail():
    msg = run_gas("console.log(JSON.stringify(buildDailyMessage_(null, null, '12/21')));")
    assert "商談結果を取得できませんでした" in msg
    assert "カレンダーを開けませんでした" in msg


# ---------------------------------------------------------------- 画面の URL 制限


@needs_node
@pytest.mark.parametrize(
    "url,ok",
    [
        ("https://script.google.com/macros/s/AKfycbx_abc-123/exec", True),
        ("https://script.google.com/macros/s/AKfycbx/exec?mode=json", True),
        ("https://evil.example.com/macros/s/x/exec", False),
        ("https://script.google.com.evil.example/macros/s/x/exec", False),
        ("javascript:alert(1)", False),
        ("", False),
    ],
)
def test_front_accepts_only_gas_urls(url, ok):
    html = HTML.read_text(encoding="utf-8")
    fn = re.search(r"function isGasUrl\(u\) \{.*?\n\}", html, re.S).group(0)
    out = subprocess.run(
        [NODE, "-e", fn + f"\nconsole.log(JSON.stringify(isGasUrl({json.dumps(url)})));"],
        capture_output=True, text=True, timeout=30, check=True,
    )
    assert json.loads(out.stdout.strip()) is ok


# ---------------------------------------------------------------- 個人情報（公開リポジトリ）


import sys  # noqa: E402

sys.path.insert(0, str(HERE))
from anonymize import anonymize_appts, coarse_address  # noqa: E402


@pytest.mark.parametrize(
    "addr,expected",
    [
        ("茨城県水戸市見和2-1-1", "茨城県水戸市"),
        ("栃木県塩谷郡高根沢町宝石台5-9-11", "栃木県塩谷郡高根沢町"),
        ("東京都中央区日本橋人形町1-5-8", "東京都中央区"),
        ("千葉県市川市八幡1-1", "千葉県市川市"),
        ("神奈川県横浜市港北区新横浜2-1", "神奈川県横浜市港北区"),
        ("福岡県（遠方/オンライン想定）", "福岡県（遠方/オンライン想定）"),
        ("住所未記載（日本橋事務所基準）", "住所未記載（日本橋事務所基準）"),
    ],
)
def test_coarse_address(addr, expected):
    assert coarse_address(addr) == expected


def test_anonymize_replaces_names_everywhere():
    appts = [
        {"id": 1, "cust": "山田 太郎", "addr": "茨城県水戸市見和2-1-1", "reason": "", "conflict": "", "move": ""},
        {"id": 2, "cust": "佐藤(サトウ)", "addr": "栃木県宇都宮市東1-2-3（ガスト）",
         "reason": "前の予定 山田 太郎様 から移動。茨城県水戸市見和2-1-1 経由",
         "conflict": "上田: カレンダー重複(鈴木様Zoom面談) / 武田: 重複(山田様(18:00))",
         "move": "山田 太郎様(13:00) → 約10km", "all5": [["武田", "サトウ様向け 60点"]]},
    ]
    out = anonymize_appts(appts)
    blob = json.dumps(out, ensure_ascii=False)
    for leaked in ["山田", "太郎", "佐藤", "サトウ", "鈴木", "見和", "2-1-1", "東1-2-3", "ガスト"]:
        assert leaked not in blob, leaked
    assert out[0]["cust"] == "顧客#1" and out[1]["cust"] == "顧客#2"
    assert out[1]["addr"] == "栃木県宇都宮市"
    assert "顧客#1様" in out[1]["move"]
    assert "お客様Zoom面談" in out[1]["conflict"]
    # 元のリストは書き換えない
    assert appts[0]["cust"] == "山田 太郎"


def test_published_page_has_no_customer_names_or_street_addresses():
    """index.html は GitHub Pages で誰でも見られる。顧客名は顧客#n、住所は市区町村まで。"""
    html = HTML.read_text(encoding="utf-8")
    data = json.loads(re.search(r"const APPTS = (\[.*?\]);\n", html, re.S).group(1))
    assert data, "アポ一覧が空"
    for a in data:
        assert re.fullmatch(r"顧客#\d+", a["cust"]), a["cust"]
        assert not re.search(r"\d+-\d+", a["addr"]), a["addr"]
    # 敬称つきの名前は「顧客#n様」「お客様」以外に残っていない
    others = {m for m in re.findall(r"([^\s\"(（:：｜|、/]{1,8})様", html)
              if not re.fullmatch(r"(.*顧客#\d+|お客)", m)}
    assert not others, others


def test_build_script_anonymizes_before_embedding():
    build = BUILD.read_text(encoding="utf-8")
    assert "anonymize_appts(" in build
    assert 'appts_json = Path("work/closer-fair/appts_export.json")' not in build
