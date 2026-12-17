from pathlib import Path
import json
import quickjs

ROOT = Path(__file__).parent
HTML = (ROOT / "shikin" / "index.html").read_text(encoding="utf-8")
GAS = (ROOT / "gas" / "live_20261211" / "コード_final.gs").read_text(encoding="utf-8")


def _extract_calccore() -> str:
    start = HTML.index("var CalcCore = (function () {")
    end = HTML.index("})();", start) + len("})();")
    return HTML[start:end]


def _run_js(expr: str):
    ctx = quickjs.Context()
    ctx.eval(_extract_calccore())
    return json.loads(ctx.eval("JSON.stringify(" + expr + ")"))


def test_html_and_gas_have_investment_property_and_pack_method():
    assert "'投資用不動産'" in HTML
    assert "'投資用不動産'" in GAS
    assert "パック（他社提携銀行）" in HTML
    assert "パック（他社提携銀行）" in GAS
    assert "現金物件（キャッシュ購入）" in HTML
    for field_id in [
        "packPartner", "packBank", "packFee", "packPayDate", "packMemo", "packFeeTaxView",
        "companyRegFee", "cashTaxProrated", "cashMgmtProrated", "cashShibosaiOffset", "cashRentMemo", "cashSettleMemo",
        "taxLandKotei", "taxLandToshi", "taxBldgKotei", "taxBldgToshi", "taxStartMode", "taxSettleDate", "taxProrateView",
        "docKouka", "docJucho", "docKenrisho", "docZandaka",
    ]:
        assert f'id="{field_id}"' in HTML


def test_calccore_pack_purchase_and_gross():
    res = _run_js(
        """(function(){
            return {
                isPack1: CalcCore.isPackPurchase('パック（他社提携銀行）'),
                isCash1: CalcCore.isCashPurchase('パック（他社提携銀行）'),
                isPack0: CalcCore.isPackPurchase('ローン併用'),
                comm: CalcCore.commission({
                    priceTotal: 2130, sell: 2130, buy: 0,
                    packFee: 300, isPack: true,
                    expense: 0, regFee: 0, tax: 0, cb: 0, kind: 'solo', target: '対象'
                }),
                cashWithReg: CalcCore.commission({
                    priceTotal: 750, sell: 750, buy: 254.5,
                    expense: 0, regFee: 14.1, tax: 0, cb: 0, kind: 'solo', target: '対象'
                })
            };
        })()"""
    )
    assert res["isPack1"] is True
    assert res["isCash1"] is False
    assert res["isPack0"] is False
    assert res["comm"]["gross"] == 300
    assert res["comm"]["pool"] == 66  # 300 * 22%
    assert res["cashWithReg"]["gross"] == 481.4  # 750 - 254.5 - 14.1


def test_gas_has_single_sheet_summary_upsert():
    gs = (Path(__file__).parent / "gas" / "live_20261211" / "コード_final.gs").read_text(encoding="utf-8")
    assert "SUMMARY_SHEET    : '案件一覧'" in gs
    assert "function upsertSummaryRow_(" in gs
    assert "SUMMARY_HEADERS" in gs
    assert "sh.appendRow(rowVals)" in gs
    assert "sameDayCustomerProp" in gs
    assert "sh.deleteRow(dupRows[d])" in gs


def test_form_toggles_sections_by_purchase_method():
    assert "$('packBlock').style.display = isPack() ? '' : 'none';" in HTML
    assert "$('cashBlock').style.display = isCash() ? '' : 'none';" in HTML
    assert "document.querySelectorAll('#sec-03 .pat-block')" in HTML

