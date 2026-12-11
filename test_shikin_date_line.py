"""#17 資金計画 の Slack 投稿に日付を出す改修のテスト（2026-12-10）

方針は既存の test_furikomi_form.py と同じ（HTML と GAS のソースを文字列で検査）。
日付行そのものは、shikin/index.html の「=== 日付行 … ===」の範囲を抜き出して
quickjs で実行し、実際に動くコードとして検証する。

    python3 -m pytest test_shikin_date_line.py -q
"""

import json
from pathlib import Path
import re

import pytest

REPO = Path(__file__).parent
HTML_PATH = REPO / "shikin" / "index.html"
GAS_PATH = REPO / "gas" / "slack_date_line.gs"

DATE_BLOCK_START = "/* === 日付行（#17 投稿の先頭）"
DATE_BLOCK_END = "/* === 日付行ここまで === */"


def read_html() -> str:
    return HTML_PATH.read_text(encoding="utf-8")


def date_block() -> str:
    html = read_html()
    i = html.index(DATE_BLOCK_START)
    j = html.index(DATE_BLOCK_END, i)
    return html[i:j]


def _func_text(src: str, name: str) -> str:
    """`function name(` から対応する } までを抜き出す（正規表現の {} は釣り合うので数え上げで足りる）。"""
    i = src.index("function " + name + "(")
    k = src.index("{", i)
    depth = 0
    while k < len(src):
        ch = src[k]
        if ch == "{":
            depth += 1
        elif ch == "}":
            depth -= 1
            if depth == 0:
                return src[i:k + 1]
        k += 1
    raise AssertionError(f"{name} の終わりが見つかりません")


@pytest.fixture(scope="module")
def js():
    quickjs = pytest.importorskip("quickjs")
    ctx = quickjs.Context()
    ctx.eval(date_block())
    return ctx


# ------------------------------------------------------------------ 置き場所（先頭に出るか）
def test_date_line_is_the_top_line_of_the_slack_text():
    html = read_html()
    push_date = html.index("if (v.dateLine) L.push(v.dateLine);")
    push_header = html.index("L.push(v.header);")
    assert push_date < push_header
    assert "var L = [v.header];" not in html


def test_preview_shows_date_line_above_the_customer_header():
    html = read_html()
    assert '<div class="sp-date">' in html
    assert html.index('<div class="sp-date">') < html.index(
        'out.push(\'<div class="sp-head">\' + esc(v.header)'
    )
    assert ".slack-card .sp-date{" in html


def test_slack_card_keeps_its_existing_shape():
    html = read_html()
    # v11.10：投稿者は roles の1行にまとめた（見出しはお客様名の1つだけ）
    for anchor in (
        "card.header = '👤 ' + (name ? name + ' 様' : 'お客様名 未入力');",
        "rb.push('投稿 ' + mkBold(poster || '—'));",
        "card.roles = rb.join('｜').replace(/\\s+$/, '');",
        "card.meta = '📄 ' + (mb.length ? mb.join('｜') : '資金計画書')",
    ):
        assert anchor in html, anchor


# ------------------------------------------------------------------ payload とプレビューの一致
def test_payload_and_post_time_are_identical_to_the_preview():
    html = read_html()
    # 投稿日時を1回だけ決め、payload とプレビューで同じ値を使う
    assert "var postAt = dlNow();" in html
    assert "var p = payload(postAt);" in html
    assert "var slackText = renderSlack(m, postAt);" in html
    assert "p.slackPostedAt = dlStamp(postAt) || dlNow();" in html
    # 受付日時は照会した値を payload でも渡す（GAS 側の引き直しを不要にする）
    assert "p.ankenAt = ankenReceivedAt(val('caseNo'));" in html
    assert "card.dateLine = slackDateLine(ankenReceivedAt(val('caseNo')), card.postAt, !!_editId, ankenStateFor(val('caseNo')));" in html
    # 編集（editId で chat.update）は「更新」になる
    assert "!!_editId" in html


def test_anken_lookup_is_wired_but_never_blocks_sending():
    html = read_html()
    # GAS の ankenInfo（未デプロイでも「未取得」に落ちるだけで送信は止めない）
    assert "ankenInfo: 'ankenInfo'" in html
    assert "'listRecentSubmissions', 'ankenInfo'" in html
    assert "ankenInfo: function ()" not in html  # 実体は外側の send() が作る
    assert "if ($('caseNo')) {" in html
    assert "setTimeout(requestAnkenInfo, 700);" in html
    assert ".ankenInfo(caseNo)" in html
    # 送信時にも照会（入力直後に押された場合の保険）
    assert "requestAnkenInfo();\n    var btn = $('send');" in html


def test_bank_pdf_and_sheet_records_are_untouched():
    html = read_html()
    # 日付行は Slack 文面だけ。銀行提出用（renderBank）と payload の既存キーは触らない
    assert "renderBank(m); renderSlack(m, dlNow());" in html
    for key in ("bankExcel", "sheet", "slack"):
        assert "'%s'" % key in html
    assert "p.outputMode = currentMode();" in html


# ------------------------------------------------------------------ 日時の正規化
@pytest.mark.parametrize("value,expected", [
    ("2026/12/04 19:03", "2026/12/04 19:03"),
    ("2026/12/4 3:56", "2026/12/04 03:56"),          # 受付ログの実データ（0埋めなし）
    ("2026-12-04T19:03:00", "2026/12/04 19:03"),      # ISO
    ("2026/12/04", "2026/12/04"),                     # 時刻が無い日付に 00:00 を作らない
    ("2026/12/04 19:03:27", "2026/12/04 19:03"),
    ("", ""),
    ("あとで", ""),
    ("2026/13/04 19:03", ""),
    ("2026/12/04 25:03", ""),
])
def test_dl_stamp_normalizes(js, value, expected):
    assert js.eval("dlStamp(%r)" % value) == expected


def test_dl_stamp_rejects_null(js):
    assert js.eval("dlStamp(null)") == ""
    assert js.eval("dlStamp(undefined)") == ""


def test_dl_now_uses_the_device_clock(js):
    assert js.eval("dlNow(new Date(2026, 11, 10, 11, 40))") == "2026/12/10 11:40"
    assert js.eval("dlNow(new Date(2026, 0, 5, 9, 7))") == "2026/01/05 09:07"


# ------------------------------------------------------------------ 日付行の文面
@pytest.mark.parametrize("anken,post_at,is_edit,state,expected", [
    # 要件の表記例
    ("2026/12/04 19:03", "2026/12/10 11:40", False, "ok",
     "📅 案件相談シート 2026/12/04 19:03 提出 → 🕒 資金計画 2026/12/10 11:40 投稿"),
    # 受付ログに無い（12/3 以前の旧シート案件・No.397 など）
    ("", "2026/12/10 11:40", False, "not_found",
     "📅 案件相談シート 未取得（受付ログに無し） → 🕒 資金計画 2026/12/10 11:40 投稿"),
    # No.未入力
    ("", "2026/12/10 11:40", False, "no_case_no",
     "📅 案件相談シート 未取得（No.未入力） → 🕒 資金計画 2026/12/10 11:40 投稿"),
    # 照会中
    ("", "2026/12/10 11:40", False, "loading",
     "📅 案件相談シート 確認中 → 🕒 資金計画 2026/12/10 11:40 投稿"),
    # 照会できない（GAS 未デプロイ・通信エラー）
    ("", "2026/12/10 11:40", False, "error",
     "📅 案件相談シート 未取得（自動取得できず） → 🕒 資金計画 2026/12/10 11:40 投稿"),
    # 編集（同じ投稿を更新）は「更新」と書く
    ("2026/12/04 19:03", "2026/12/10 11:40", True, "ok",
     "📅 案件相談シート 2026/12/04 19:03 提出 → 🕒 資金計画 2026/12/10 11:40 更新"),
    # 受付ログの0埋めなしも同じ表記になる
    ("2026/12/4 3:56", "2026/12/10 11:40", False, "ok",
     "📅 案件相談シート 2026/12/04 03:56 提出 → 🕒 資金計画 2026/12/10 11:40 投稿"),
    # 投稿日時が読めない端末でも嘘を書かない
    ("2026/12/04 19:03", "", False, "ok",
     "📅 案件相談シート 2026/12/04 19:03 提出 → 🕒 資金計画 投稿日時 未取得"),
])
def test_slack_date_line(js, anken, post_at, is_edit, state, expected):
    got = js.eval("slackDateLine(%r, %r, %s, %r)"
                  % (anken, post_at, "true" if is_edit else "false", state))
    assert got == expected


def test_date_line_has_no_made_up_dates(js):
    """未取得のときに日付らしき数字を作らない。"""
    for state in ("not_found", "no_case_no", "error", "loading", ""):
        got = js.eval("slackDateLine('', '', false, %r)" % state)
        assert got.startswith("📅 案件相談シート ")
        assert not re.search(r"\d{4}/\d{2}/\d{2} \d{2}:\d{2}", got), got


# ------------------------------------------------------------------ GAS 側（貼り付け用パッチ）
def test_gas_date_line_matches_the_form_line():
    """プレビュー（フォーム）と実際の投稿（GAS）が同じ1行になること。"""
    assert GAS_PATH.exists(), "gas/slack_date_line.gs がありません"
    gas = GAS_PATH.read_text(encoding="utf-8")
    form = read_html()

    def norm(text: str) -> str:
        text = text.replace("slackDateLine_(", "slackDateLine(").replace("dlStamp_(", "dlStamp(")
        return re.sub(r"\s+", " ", text).strip()

    for name in ("dlStamp", "slackDateLine"):
        assert norm(_func_text(gas, name + "_")) == norm(_func_text(form, name)), name


def test_gas_patch_falls_back_to_the_log_sheet():
    """payload に日付が無くても GAS は受付ログから引ける（旧フォーム・手動リカバリの保険）。"""
    gas = GAS_PATH.read_text(encoding="utf-8")
    assert "function dateLineOf_(p, revised)" in gas
    assert "ankenReceivedAt_(p.caseNo, p.customer)" in gas
    assert "dlStamp_(p.slackPostedAt) || nowStamp_()" in gas
    assert "function ankenInfoApi_(payload)" in gas
    assert "function ankenReceivedAt_(caseNo, customer)" in gas
    # 受付ログの列（A受付日時 B No. C お客様名 F 状態）とテスト行の除外
    assert "ANKEN_LOG_SS_ID = '1fjJbREAQGY5Uhq9RyoecpsrJIwD0u7q9SXeZooJPQLc'" in gas
    assert "indexOf('テスト') >= 0) continue;" in gas


def test_gas_patch_is_additive_only():
    """既存関数の置き換えではなく、追加で入る形であること。"""
    gas = GAS_PATH.read_text(encoding="utf-8")
    # 新規関数だけ（末尾 _ 付き）＋ 定数
    defined = re.findall(r"^function (\w+)\(", gas, re.M)
    assert defined == ["dlStamp_", "nowStamp_", "slackDateLine_", "ankenReceivedAt_", "dateLineOf_", "ankenInfoApi_"]
    readme = (REPO / "gas" / "README_date_line.md").read_text(encoding="utf-8")
    assert "if (body.action === 'ankenInfo')" in readme
    assert "card.dateLine = dateLineOf_(p, revised);" in readme
    assert "if (v.dateLine) L.push(v.dateLine);" in readme


# ------------------------------------------------------------------ 画面が壊れていないこと
def _script_blocks() -> list:
    html = read_html()
    return re.findall(r"<script>(.*?)</script>", html, re.S)


def _calc_core_block() -> str:
    """CalcCore（計算コア）の <script> を返す。payload() などが P として使う。"""
    for src in _script_blocks():
        if "var CalcCore = (function" in src:
            return src
    raise AssertionError("CalcCore の <script> が見つかりません")


def test_inline_scripts_compile():
    """JS の構文エラーがあると画面が真っ白になるので、5つの <script> をすべてコンパイルする。"""
    quickjs = pytest.importorskip("quickjs")
    ctx = quickjs.Context()
    blocks = _script_blocks()
    assert len(blocks) == 5
    for i, src in enumerate(blocks):
        ctx.eval("new Function(%s);" % json.dumps(src))


def test_payload_carries_the_anken_and_post_time_without_a_browser():
    """payload() が ankenAt / slackPostedAt を載せること（DOM はスタブ）。"""
    quickjs = pytest.importorskip("quickjs")
    ctx = quickjs.Context()
    ctx.eval(date_block())
    ctx.eval(_calc_core_block())
    ctx.eval(_func_text(read_html(), "payload"))
    ctx.eval("""
        var P = CalcCore;
        var ALL_IDS = [];
        var _editId = '';
        function $(id) { return null; }
        function val(id) { return ''; }
        function currentMode() { return 'both'; }
        function ankenReceivedAt(caseNo) { return caseNo === 'No.425' ? '2026/12/04 19:03' : ''; }
        function loansOf(no) { return []; }
    """)
    r = json.loads(ctx.eval("JSON.stringify(payload('2026/12/10 11:40'))"))
    assert r["ankenAt"] == ""
    assert r["slackPostedAt"] == "2026/12/10 11:40"
    assert "editId" not in r
    # 値が渡されないときは端末の時計（今日の日付で始まる）
    r2 = json.loads(ctx.eval("JSON.stringify(payload())"))
    assert re.fullmatch(r"\d{4}/\d{2}/\d{2} \d{2}:\d{2}", r2["slackPostedAt"]), r2["slackPostedAt"]
    # 編集（editId あり）は editId を載せる
    ctx.eval("_editId = 'abc123';")
    r3 = json.loads(ctx.eval("JSON.stringify(payload('2026/12/10 11:40'))"))
    assert r3["editId"] == "abc123"


# ------------------------------------------------------------------ GAS の受付ログ照会の規則
LOG_ROWS = [
    ["2026/12/03 3:56", "No.425", "テスト 太郎", "坂本", "単独", "テスト（採番対象外）"],
    ["2026/12/04 19:03", "No.425", "櫻　翔太様", "武田", "単独", "投稿完了"],
    ["2026/12/06 23:25", "No.426", "南 涼雅", "坂本", "上田課長", "投稿完了"],
]


def _gas_ctx(rows):
    quickjs = pytest.importorskip("quickjs")
    ctx = quickjs.Context()
    ctx.eval(GAS_PATH.read_text(encoding="utf-8"))
    ctx.eval("""
        function p2_(n) { return ('0' + n).slice(-2); }
        var Utilities = { formatDate: function (d) {
            return d.getFullYear() + '/' + p2_(d.getMonth() + 1) + '/' + p2_(d.getDate()) +
                   ' ' + p2_(d.getHours()) + ':' + p2_(d.getMinutes());
        } };
        var __ROWS = %s;
        var SpreadsheetApp = { openById: function () { return { getSheetByName: function () {
            return {
                getLastRow: function () { return __ROWS.length + 1; },
                getRange: function () { return { getValues: function () { return __ROWS; } }; }
            };
        } }; } };
    """ % json.dumps(rows, ensure_ascii=False))
    return ctx


def test_gas_lookup_ignores_test_rows_and_zero_pads():
    ctx = _gas_ctx(LOG_ROWS)
    r = json.loads(ctx.eval("JSON.stringify(ankenReceivedAt_('No.425', '櫻 翔太'))"))
    assert r["receivedAt"] == "2026/12/04 19:03"
    assert r["customer"] == "櫻　翔太様"
    # お客様名が分からないときも、テスト行は使わない
    r2 = json.loads(ctx.eval("JSON.stringify(ankenReceivedAt_('No.425', ''))"))
    assert r2["receivedAt"] == "2026/12/04 19:03"
    r3 = json.loads(ctx.eval("JSON.stringify(ankenReceivedAt_('no.426', ''))"))
    assert r3["receivedAt"] == "2026/12/06 23:25"


def test_gas_lookup_reports_not_found_and_no_case_no():
    ctx = _gas_ctx(LOG_ROWS)
    r = json.loads(ctx.eval("JSON.stringify(ankenReceivedAt_('No.397', '酒井 悠希'))"))
    assert r["receivedAt"] == "" and r["reason"] == "not_found"
    r2 = json.loads(ctx.eval("JSON.stringify(ankenReceivedAt_('', ''))"))
    assert r2["reason"] == "no_case_no"
    # テスト行しかない No. は「無し」にする（テストの日時を本番に出さない）
    ctx2 = _gas_ctx([LOG_ROWS[0]])
    r3 = json.loads(ctx2.eval("JSON.stringify(ankenReceivedAt_('No.425', ''))"))
    assert r3["reason"] == "not_found"


def test_gas_lookup_accepts_date_typed_cells():
    """受付日時セルが日時型（Date）で返っても、文字列と同じ表記になること。"""
    ctx = _gas_ctx([])
    ctx.eval("""
        __ROWS = [
            ['2026/12/03 3:56', 'No.425', 'テスト 太郎', '坂本', '単独', 'テスト（採番対象外）'],
            [new Date(2026, 11, 4, 19, 3), 'No.425', '櫻　翔太様', '武田', '単独', '投稿完了']
        ];
    """)
    r = json.loads(ctx.eval("JSON.stringify(ankenReceivedAt_('No.425', '櫻 翔太'))"))
    assert r["receivedAt"] == "2026/12/04 19:03"
    assert r["customer"] == "櫻　翔太様"


def test_gas_date_line_prefers_the_value_from_the_form():
    ctx = _gas_ctx(LOG_ROWS)
    r = json.loads(ctx.eval("JSON.stringify({d: dateLineOf_({ankenAt:'2026/12/04 19:03', slackPostedAt:'2026/12/10 11:40', caseNo:'No.425'}, false)})"))
    assert r["d"] == "📅 案件相談シート 2026/12/04 19:03 提出 → 🕒 資金計画 2026/12/10 11:40 投稿"
    # フォームが値を渡さない（旧フォーム・手動再送）ときは受付ログから引く
    r2 = json.loads(ctx.eval("JSON.stringify({d: dateLineOf_({caseNo:'No.426', slackPostedAt:'2026/12/10 11:40'}, false)})"))
    assert r2["d"] == "📅 案件相談シート 2026/12/06 23:25 提出 → 🕒 資金計画 2026/12/10 11:40 投稿"
    # 編集は「更新」・受付ログに無い No. は「未取得」
    r3 = json.loads(ctx.eval("JSON.stringify({d: dateLineOf_({caseNo:'No.397', slackPostedAt:'2026/12/10 11:40'}, true)})"))
    assert r3["d"] == "📅 案件相談シート 未取得（受付ログに無し） → 🕒 資金計画 2026/12/10 11:40 更新"


# ------------------------------------------------------------------ カード全体（実コード）を組み立てる
CARD_STUBS = """
var _editId = '', _editRevision = 0;
var window = {};
var F = {};
function val(id) { return F[id] === undefined ? '' : F[id]; }
function currentMode() { return 'both'; }
function $(id) { return { innerHTML: '' }; }
function esc(s) { return String(s === undefined || s === null ? '' : s); }
function slackInline(s) { return esc(s); }
function slClean(v) { return String(v === null || v === undefined ? '' : v).replace(/\\s+/g, ' ').trim(); }
function personName(v) { return String(v === null || v === undefined ? '' : v).replace(/[\\s　]+$/, '').replace(/様$/, ''); }
function mkLine(t, m) { return { t: t, m: m || t }; }
function mkBold(s) { return '*' + s + '*'; }
function fmt(v) { var n = Number(v) || 0; return String(Math.round(n * 10) / 10); }
function fmtMD(v) { return String(v || '—'); }
function dealShort(v) { return String(v || ''); }
function financingOf(m) { return { head: '融資：未入力', short: '未入力', line: '', detail: '' }; }
function reformOf() { return { head: 'リフォームローン：なし', detail: '', amount: 0, org: '' }; }
function todayISO() { return '2026-12-10'; }
var SETTLE_DONE_WORDS = /決済完了|決済済み?|決済済|所有権移転(完了|済)|残代金決済済/;
function advanceOf(o) { return '自社立替：なし'; }
function companionNames(staff) { return []; }
var P = { num: function (v) { return Number(v) || 0; } };
var MODEL = { comm: { gross: 100, pool: 10, roles: [], payMonth: '' },
              outlay: { total: 0, buy: 0, evidence: 0, deposit: 0 },
              totals: { grand: 5000, price: 4800, costs: 200 } };
"""


def _card_ctx():
    quickjs = pytest.importorskip("quickjs")
    ctx = quickjs.Context()
    html = read_html()
    ctx.eval(date_block())
    for name in ("ankenKeyOf", "ankenReceivedAt", "ankenStateFor", "settleState", "pnlInUse",
                 "slackCard", "slackCardText", "renderSlack"):
        ctx.eval(_func_text(html, name))
    ctx.eval("var _anken = { key: '425', receivedAt: '2026/12/04 19:03', state: 'ok', loadingKey: '' };")
    ctx.eval(CARD_STUBS)
    ctx.eval("F.caseNo = 'No.425'; F.customer = '酒井 悠希'; F.staff = '坂本 塁'; F.poster = '小久保 亮子'; "
             "F.dealType = '自社買取（仕入れ）'; F.propertyName = '小山市間々田';")
    return ctx


def test_card_text_starts_with_the_date_line_then_customer():
    ctx = _card_ctx()
    text = ctx.eval("renderSlack(MODEL, '2026/12/10 11:40')")
    lines = text.split("\n")
    assert lines[0] == "📅 案件相談シート 2026/12/04 19:03 提出 → 🕒 資金計画 2026/12/10 11:40 投稿"
    assert lines[1] == "👤 酒井 悠希 様"
    # プレビューとコピー用テキストが同じ
    assert ctx.eval("window.__slackText") == text


def test_card_preview_puts_the_date_box_above_the_header():
    ctx = _card_ctx()
    # スタブを差し替えて、組み立てた HTML を受け取る
    ctx.eval("var __lastHtml = ''; function $(id){ if (id === 'tab-slack') { return { set innerHTML(v) { __lastHtml = v; }, get innerHTML() { return __lastHtml; } }; } return { innerHTML: '' }; }")
    ctx.eval("renderSlack(MODEL, '2026/12/10 11:40')")
    out = ctx.eval("__lastHtml")
    assert out.index('class="sp-date"') < out.index('class="sp-head"')
    assert '📅 案件相談シート 2026/12/04 19:03 提出' in out


def test_card_says_update_when_editing_an_existing_post():
    ctx = _card_ctx()
    ctx.eval("_editId = 'edit-1';")
    lines = ctx.eval("renderSlack(MODEL, '2026/12/10 11:40')").split("\n")
    assert lines[0].endswith("🕒 資金計画 2026/12/10 11:40 更新")
    assert "投稿" not in lines[0].split("→")[1]
