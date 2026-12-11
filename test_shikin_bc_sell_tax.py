"""資金計画フォーム（shikin/index.html）の2点の修正のテスト（2026-12-11）

  1. 04「BC間 販売価格」は 01「物件価格 小計（建物＋土地）」と必ず同額
     … 読み取り専用・自動同期・旧データ（編集URL/下書き）の補正・ペイロードも同額
  2. 04「事前資金確認（社内専用）」に「不動産取得税」
     … 想定粗利から減算・入力/下書き/CSV/ペイロード/社内プレビューに反映

方針は test_shikin_date_line.py と同じ。HTML の構造は文字列で、計算は
CalcCore と画面の関数を quickjs で実際に実行して検査する。

    python3 -m pytest test_shikin_bc_sell_tax.py -q
"""

import json
from pathlib import Path
import re

import pytest

import test_shikin_date_line as base

REPO = Path(__file__).parent
HTML_PATH = REPO / "shikin" / "index.html"
GAS_PATCH = REPO / "gas" / "shikin_bc_tax_patch.gs"
GAS_README = REPO / "gas" / "README_bc_sell_tax.md"


def read_html() -> str:
    return HTML_PATH.read_text(encoding="utf-8")


def js_ctx(with_calc_core: bool = False):
    quickjs = pytest.importorskip("quickjs")
    ctx = quickjs.Context()
    if with_calc_core:
        ctx.eval(base._calc_core_block())
    return ctx


# ================================================================ 1. 画面の形（01 と 04 が同額）
def test_bc_sell_price_input_is_read_only_and_labelled_as_automatic():
    html = read_html()
    m = re.search(r'<input id="sellPrice"[^>]*>', html)
    assert m, "sellPrice の入力欄がありません"
    tag = m.group(0)
    assert "readonly" in tag
    assert 'aria-readonly="true"' in tag
    assert "auto-lock" in tag
    # 以前の「空欄＝物件価格」という手入力前提の説明は消えている
    assert "BC間 販売価格（空欄＝物件価格）" not in html
    assert "BC間 販売価格（＝物件価格・自動）" in html


def test_01_subtotal_and_bc_sell_are_described_as_the_same_amount():
    html = read_html()
    assert "物件価格 小計（自動・BC間販売価格と同額）" in html
    note_at = html.index("BC間 販売価格は、01「物件価格 小計（建物＋土地）」と同じ金額が自動で入ります")
    assert note_at < html.index('id="reformLoanAmount"')


def test_render_syncs_bc_sell_before_calculating():
    html = read_html()
    assert html.index("  function render() {\n    syncBcSell();\n    var m = model();") > 0
    # 編集URL・下書きからの復元でも、適用したあとにそろえる
    apply_at = html.index("  function applyPayload(p, edit) {")
    sync_at = html.index("    syncBcSell();\n    normalizeReformLegacy();", apply_at)
    assert apply_at < sync_at
    # 画面の残額（リフォームローン以外の調達）も同じ値を使う
    assert "var _bcSell = m.comm.sell;" in html


def test_validation_stops_a_mismatch_from_old_data():
    html = read_html()
    assert "BC間販売価格（' + fmt(_sellIn) + '万円）が物件価格（" in html
    assert "if (_price > 0 && _sellIn > 0 && _sellIn !== _price) {" in html
    assert "BC間販売価格は物件価格（建物＋土地）と同額のため、01の購入価格を入れてください" in html


# ================================================================ 2. 不動産取得税の入力欄
def test_acquisition_tax_input_sits_in_the_internal_pnl_block():
    html = read_html()
    pos = html.index('id="acquisitionTax"')
    assert html.index("《収支：リフォーム諸々込み・利益目標650万円（社内）》") < pos
    assert pos < html.index('id="grossView"')
    m = re.search(r'<input id="acquisitionTax"[^>]*>', html)
    assert m and 'inputmode="numeric"' in m.group(0)
    assert "不動産取得税</label>" in html


def test_rule_note_shows_the_formula_with_acquisition_tax():
    html = read_html()
    assert ("想定粗利＝販売価格 − 仕入れ価格 − リフォーム・諸経費（諸々込み） − 不動産取得税 − お客様CB。"
            in html)


def test_acquisition_tax_is_saved_in_drafts_and_sent_in_the_payload():
    html = read_html()
    ctx = js_ctx()
    m = re.search(r"var TEXT_KEYS = \[.*?\];", html, re.S)
    assert m
    keys = json.loads(ctx.eval(m.group(0) + "\nJSON.stringify(TEXT_KEYS)"))
    assert "acquisitionTax" in keys
    assert "sellPrice" in keys
    # ALL_IDS / FORM_IDS は TEXT_KEYS から作られる（下書き・全消去・payload が通る）
    assert "var ALL_IDS = TEXT_KEYS.concat(" in html
    assert "var FORM_IDS = ALL_IDS.concat(LOAN_IDS);" in html


# ================================================================ 3. CalcCore（計算の芯）
@pytest.fixture(scope="module")
def core():
    return js_ctx(with_calc_core=True)


@pytest.mark.parametrize("price,sell,expected", [
    (1599, 1949, 1599),      # 01が1,599万円なのにBC間1,949万円 → 01に合わせる
    ("1,599", "1,949", 1599),
    (1599, "", 1599),
    (1599, 0, 1599),
    (0, 1949, 1949),         # 物件価格が未入力の旧データは入力値のまま
    (0, "", 0),
    ("", "未定", 0),
    (1599.04, 0, 1599),
    (1599.05, 0, 1599.1),
])
def test_bcSellPrice_always_uses_the_property_price(core, price, sell, expected):
    assert json.loads(core.eval("JSON.stringify(CalcCore.bcSellPrice(%s, %s))"
                                % (json.dumps(price), json.dumps(sell)))) == expected


def test_commission_uses_the_property_price_as_the_sell_price(core):
    r = json.loads(core.eval(
        "JSON.stringify(CalcCore.commission({priceTotal:1599, sell:1949, buy:1200, expense:150}))"))
    assert r["sell"] == 1599
    assert r["gross"] == 249          # 1599 - 1200 - 150
    assert r["tax"] == 0              # 未指定は0（既存の呼び出しを壊さない）


def test_commission_subtracts_the_acquisition_tax(core):
    r = json.loads(core.eval(
        "JSON.stringify(CalcCore.commission({priceTotal:1599, sell:1949, buy:1200, expense:150, tax:30}))"))
    assert r["tax"] == 30
    assert r["gross"] == 219          # 1599 - 1200 - 150 - 30
    assert r["pool"] == 48.2          # 219 * 22% = 48.18 → 48.2
    # 金額の表示用に sell も物件価格になっている（GAS・CSV・プレビューと一致）
    assert r["sell"] == 1599


def test_acquisition_tax_can_push_the_deal_into_the_red(core):
    r = json.loads(core.eval(
        "JSON.stringify(CalcCore.commission({priceTotal:1600, buy:1400, expense:150, tax:60}))"))
    assert r["gross"] == -10
    assert r["deficit"] is True
    assert r["pool"] == 0
    assert r["profit"]["status"] == "deficit"


def test_acquisition_tax_is_rounded_like_the_other_amounts(core):
    r = json.loads(core.eval(
        "JSON.stringify(CalcCore.commission({priceTotal:1599, buy:1200, expense:150, tax:10.05}))"))
    assert r["gross"] == 239          # 238.95 → 239.0（0.1万円単位）


# ================================================================ 4. 画面の関数（実コード）
SYNC_STUBS = """
var F = {};
function el(id) {
  if (!F[id]) F[id] = { id: id, tagName: 'INPUT', value: '', selectedIndex: 0, readOnly: false };
  return F[id];
}
function $(id) { return F[id] || null; }
function val(id) { return F[id] ? F[id].value : ''; }
function setVal(id, v) { el(id).value = (v === null || v === undefined) ? '' : v; }
"""


def _sync_ctx():
    ctx = js_ctx(with_calc_core=True)
    html = read_html()
    ctx.eval("var P = CalcCore;")
    ctx.eval(base._func_text(html, "group"))
    ctx.eval(base._func_text(html, "fmt"))
    ctx.eval(base._func_text(html, "syncBcSell"))
    ctx.eval(SYNC_STUBS)
    return ctx


@pytest.mark.parametrize("building,land,sell,after", [
    ("1599", "", "1949", "1,599"),
    ("1599", "", "", "1,599"),
    ("1000", "599", "", "1,599"),
    ("0", "", "1949", "1,949"),      # 物件価格が空のときだけ旧データの値を残す
    ("", "", "", ""),
])
def test_syncBcSell_writes_the_property_price_into_the_read_only_field(building, land, sell, after):
    ctx = _sync_ctx()
    ctx.eval("""
        var b = el('building'), l = el('land'), s = el('sellPrice');
        b.value = %s; l.value = %s; s.value = %s;
    """ % (json.dumps(building), json.dumps(land), json.dumps(sell)))
    assert ctx.eval("syncBcSell()") == after
    assert ctx.eval("el('sellPrice').value") == after
    assert ctx.eval("el('sellPrice').readOnly") is True


def _apply_ctx():
    ctx = _sync_ctx()
    html = read_html()
    ctx.eval(base._func_text(html, "applyPayload"))
    ctx.eval("""
        var FORM_IDS = ['building', 'land', 'sellPrice', 'acquisitionTax', 'commBuy', 'commExpense'];
        var _editId = '', _editRevision = 0, rendered = 0;
        function typeId(p, i) { return 'p' + p + '_type' + i; }
        function normalizeReformLegacy() {}
        function setEditState(info) {}
        function setOutputMode(mode, opts) {}
        function render() { rendered++; }
        FORM_IDS.forEach(function (id) { el(id); });   /* 実画面と同じく全欄が存在する */
    """)
    return ctx


def test_applyPayload_repairs_a_legacy_sell_price_mismatch():
    """旧データ（No.406 石川様のような 01=1,599 / BC間=1,949）を開いても 1,599 に直る。"""
    ctx = _apply_ctx()
    ctx.eval("applyPayload({building:'1599', land:'', sellPrice:'1949', acquisitionTax:'30'}, null)")
    assert ctx.eval("val('sellPrice')") == "1,599"
    assert ctx.eval("val('building')") == "1599"
    assert ctx.eval("val('acquisitionTax')") == "30"
    assert ctx.eval("rendered") == 1


def test_applyPayload_keeps_them_equal_when_both_are_imported():
    ctx = _apply_ctx()
    ctx.eval("applyPayload({building:'1200', land:'399', sellPrice:'1599'}, null)")
    assert ctx.eval("val('sellPrice')") == "1,599"


def test_model_uses_the_property_price_and_the_tax_from_the_form():
    """画面の入力（01=1,599 / 旧BC間=1,949 / 取得税30）から model() を作ると、
    売価は1,599・想定粗利は219（=1,599-1,200-150-30）になること。"""
    ctx = _sync_ctx()
    html = read_html()
    ctx.eval(base._func_text(html, "model"))
    ctx.eval("""
        function costLines() { return []; }
        function loansOf(n) { return []; }
        function birthDate() { return null; }
        function today() { return new Date(); }
        function isCash() { return false; }
        function $(id) {
          if (id === 'commKind') return { value: 'solo' };
          if (id === 'commTarget') return { value: '対象' };
          return F[id] || null;
        }
        el('building').value = '1599';
        el('land').value = '';
        el('sellPrice').value = '1,949';
        el('commBuy').value = '1200';
        el('commExpense').value = '150';
        el('acquisitionTax').value = '30';
        el('commCustomerCb').value = '';
    """)
    r = json.loads(ctx.eval("JSON.stringify(model())"))
    assert r["totals"]["price"] == 1599
    assert r["comm"]["sell"] == 1599
    assert r["comm"]["tax"] == 30
    assert r["comm"]["gross"] == 219
    assert r["comm"]["profit"]["status"] == "short"     # 650万円には届かない


def _payload_ctx():
    ctx = _sync_ctx()
    html = read_html()
    ctx.eval(base.date_block())
    ctx.eval(base._func_text(html, "payload"))
    ctx.eval("""
        var ALL_IDS = ['building', 'land', 'sellPrice', 'acquisitionTax', 'commBuy', 'commExpense'];
        var _editId = '';
        function currentMode() { return 'both'; }
        function ankenReceivedAt(caseNo) { return ''; }
        function loansOf(no) { return []; }
    """)
    return ctx


def test_payload_sends_the_synced_sell_price_and_the_acquisition_tax():
    ctx = _payload_ctx()
    ctx.eval("el('building').value = '1599'; el('sellPrice').value = '1,949';"
             " el('acquisitionTax').value = '30';")
    r = json.loads(ctx.eval("JSON.stringify(payload('2026/12/11 15:30'))"))
    assert r["sellPrice"] == "1599"        # カンマ無し・物件価格と同額
    assert r["acquisitionTax"] == "30"
    assert r["slackPostedAt"] == "2026/12/11 15:30"


def test_payload_keeps_a_legacy_value_only_when_there_is_no_property_price():
    ctx = _payload_ctx()
    ctx.eval("el('commBuy').value = '1200'; el('sellPrice').value = '1,949';")
    r = json.loads(ctx.eval("JSON.stringify(payload('2026/12/11 15:30'))"))
    assert r["sellPrice"] == "1,949"    # 04は使っているが物件価格が空の旧データ


def test_payload_leaves_the_bc_price_empty_for_bank_only_cases():
    """04を使っていない（銀行用だけ）案件では、従来どおり sellPrice を空で送る。
    → GAS 側の「想定粗利を出すか」の判定が変わらない。"""
    ctx = _payload_ctx()
    ctx.eval("el('building').value = '1599'; el('sellPrice').value = '1,599';")
    r = json.loads(ctx.eval("JSON.stringify(payload('2026/12/11 15:30'))"))
    assert r["sellPrice"] == ""


# ================================================================ 5. CSV・社内プレビュー
def test_summary_csv_has_the_bc_price_and_acquisition_tax():
    html = read_html()
    ctx = js_ctx()
    ctx.eval(base._func_text(html, "csvCell"))
    ctx.eval(base._func_text(html, "summaryCsv"))
    ctx.eval("""
        var COST_KEYS = [], COST_LABELS = {};
        function val(id) { return ''; }
        var P = { num: function (v) { return Number(v) || 0; },
                  brokerageFee: function () { return 0; } };
        var M = { totals: { price: 1599, costs: 0, grand: 1700 },
                  patterns: [],
                  comm: { sell: 1599, tax: 30, gross: 219 } };
    """)
    csv = ctx.eval("summaryCsv(M)")
    assert "社内,BC間販売価格（万円）,1599" in csv
    assert "社内,不動産取得税（万円）,30" in csv
    assert "社内,想定粗利（万円）,219" in csv


def test_slack_preview_shows_the_acquisition_tax_in_the_pnl_line():
    ctx = base._card_ctx()
    ctx.eval("F.commBuy = '1200'; F.commExpense = '150'; MODEL.comm.tax = 30;")
    text = ctx.eval("renderSlack(MODEL, '2026/12/11 15:30')")
    assert "不動産取得税 30万円" in text
    # 0円のときは行を足さない（文面を長くしない）
    ctx.eval("MODEL.comm.tax = 0;")
    assert "不動産取得税" not in ctx.eval("renderSlack(MODEL, '2026/12/11 15:30')")


def test_the_pnl_part_does_not_appear_for_bank_only_cases():
    """BC間販売価格が自動で入っても、04を使っていない（銀行用だけの）案件では
    #17 に想定粗利・歩合を出さない（物件価格が粗利のように見えるのを防ぐ）。"""
    ctx = base._card_ctx()
    text = ctx.eval("renderSlack(MODEL, '2026/12/11 15:30')")
    assert "想定粗利" not in text
    assert "歩合原資" not in text
    # 04 を1つでも使えば出る
    ctx.eval("F.commExpense = '150';")
    assert "想定粗利" in ctx.eval("renderSlack(MODEL, '2026/12/11 15:30')")


# ================================================================ 6. GAS 側の追加分（貼り付け用）
def test_gas_patch_file_exists_and_only_adds_functions():
    assert GAS_PATCH.exists(), "gas/shikin_bc_tax_patch.gs がありません"
    gas = GAS_PATCH.read_text(encoding="utf-8")
    defined = re.findall(r"^function (\w+)\(", gas, re.M)
    assert defined == ["bcTaxNormalize_", "grossFormula_"]


def test_gas_bc_tax_normalize_matches_the_form():
    """GAS に貼る bcTaxNormalize_ が、フォームの payload()・bcSellPrice と同じ規則でそろえること。"""
    pytest.importorskip("quickjs")
    ctx = js_ctx(with_calc_core=True)
    ctx.eval(GAS_PATCH.read_text(encoding="utf-8"))
    ctx.eval("function fmtMan_(v) { return String(CalcCore.round1(CalcCore.num(v))); }")
    cases = [
        # (building, land, sellPrice, commBuy, 期待する sellPrice)
        ("1599", "", "1949", "1200", 1599),   # 04を使っている → 物件価格に直す
        ("1200", "399", "", "1800", 1599),
        ("", "", "1949", "1200", 1949),       # 物件価格が空の旧データ
        ("1599", "", "1599", "", None),       # 04を使っていない → 空（判定を変えない）
    ]
    for building, land, sell, buy, want in cases:
        got = ctx.eval("JSON.stringify(bcTaxNormalize_({building:%s, land:%s, sellPrice:%s, commBuy:%s}))"
                       % (json.dumps(building), json.dumps(land), json.dumps(sell), json.dumps(buy)))
        r = json.loads(got)
        assert r["sellPrice"] == want, (building, land, sell, buy)
        assert r["acquisitionTax"] is None     # 未入力は null（0円と区別）
    # 不動産取得税だけでも「04を使っている」とみなす
    r = json.loads(ctx.eval("JSON.stringify(bcTaxNormalize_({building:'1599', sellPrice:'1949', acquisitionTax:'30'}))"))
    assert r["sellPrice"] == 1599
    assert r["acquisitionTax"] == 30


def test_gas_readme_lists_the_exact_edit_points():
    assert GAS_README.exists(), "gas/README_bc_sell_tax.md がありません"
    md = GAS_README.read_text(encoding="utf-8")
    for anchor in (
        "var sell = bcSellPrice(o.priceTotal, o.sell);",
        "var gross = round1(sell - buy - exp - tax - cb);",
        "out = bcTaxNormalize_(out);",
        "tax: p.acquisitionTax,",
        "L.push(grossFormula_(c));",
        "['不動産取得税（万円）', c.tax, '', '', '']",
        "CALC_SCRIPT_ID",
        "1Kl3WRMZCvajai3cpwrqsbhiNv2Bkwvfe9xl37p437kppMqOYcHujz5Q",
    ):
        assert anchor in md, anchor
