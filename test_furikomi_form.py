from pathlib import Path
import json
import re

import pytest

HTML_PATH = Path(__file__).parent / "index.html"


def read_html() -> str:
    return HTML_PATH.read_text(encoding="utf-8")


def test_separate_inputs_for_poster_staff_and_companion():
    html = read_html()
    assert 'id="poster"' in html
    assert 'id="staff"' in html
    assert 'id="companion"' in html
    assert "投稿者名（フォームを打った人）" in html
    assert "案件担当者名" in html
    assert "案件同行者" in html


def test_payload_validation_and_reset_include_poster_and_staff():
    html = read_html()
    assert "poster: el('poster').value," in html
    assert "staff: el('staff').value," in html
    assert "companion: el('companion').value," in html
    assert "if(!data.poster.trim()) errs.push('投稿者名');" in html
    assert "if(!data.staff.trim()) errs.push('案件担当者名');" in html
    assert "['poster','staff','vendor'" in html


def test_double_submit_lock_and_error_recovery():
    html = read_html()
    assert "var isSubmitting = false;" in html
    assert "if(isSubmitting) return;" in html
    assert "isSubmitting = true;" in html
    assert html.count("isSubmitting = false;") >= 5


def test_slack_preview_format_distinguishes_poster_staff_and_companion():
    html = read_html()
    m_pos = html.find("L.push('*👤 投稿者：'+(normKana(p.poster || p.staff) || '-')+'*');")
    m_comp = html.find("L.push('👥 案件同行者');")
    # 通常依頼（末尾側）の案件担当者行と比べる。納付済みの支払報告ブロックにも同じ行があるため最後の出現を使う
    m_staff = html.rfind("L.push('👤 案件担当者（半角ｶﾀｶﾅ）');")
    assert m_pos > 0 and m_comp > 0 and m_staff > 0
    assert m_pos < m_comp < m_staff


def test_role_based_person_pickers_present():
    html = HTML_PATH.read_text(encoding="utf-8")
    for picker_id in ("posterChoices", "staffChoices", "companionChoices"):
        assert f'id="{picker_id}"' in html, f"missing {picker_id}"
    for role_name in ("長谷川 光", "武田 勇成", "嶺田 勝", "野谷 滋", "小久保 亮子", "上田 歩", "坂本 塁", "小林 駿", "菊池 優心", "犬塚 淳宏", "藪 龍之輔"):
        assert html.count(role_name) >= 3, f"{role_name} should appear in poster/staff/companion pickers"
    assert "bindPersonPicker('posterPick', 'poster', 'posterOtherWrap')" in html
    assert "bindPersonPicker('staffPick', 'staff', 'staffOtherWrap')" in html
    assert "bindPersonPicker('companionPick', 'companion', 'companionOtherWrap')" in html
    assert 'name="companionPick" value="" checked' in html


def test_design_doc_exists():
    design = Path(__file__).parent / "DESIGN_POSTER_AND_DEDUP.md"
    assert design.exists()
    assert "二重投稿" in design.read_text(encoding="utf-8")


# --------------------------------------------------------------------------
# 支払内容「資金移動」（自社口座間の振替）
# --------------------------------------------------------------------------
def test_transfer_option_and_panel_ui():
    html = read_html()
    assert '<label class="choice"><input type="radio" name="type" value="資金移動"><span>資金移動<small>自社口座間の振替</small></span></label>' in html
    assert 'id="transferPanel"' in html
    assert "自社口座間の資金移動を依頼・記録します（請求書PDFは不要、受付書がある場合はスレッド添付可）" in html
    assert 'id="transferFrom"' in html
    assert "楽天銀行／三井住友銀行／その他自由入力" in html
    assert 'id="transferDone"' in html
    assert "すでに振込済み（受付書あり・完了報告）" in html


def test_transfer_js_logic():
    html = read_html()
    assert "function isTransfer(){ try { return checkedVal('type')==='資金移動'; } catch(e){ return false; } }" in html
    assert "function isTransferDone()" in html
    assert "function isPaidReport(){ return isPaid() || isTransferDone(); }" in html
    assert "var tp = el('transferPanel');" in html
    assert "if(tp) tp.style.display = on ? 'block' : 'none';" in html
    assert "el('vendor').value = 'ｶﾌﾞｼｷｶﾞｲｼｬﾏｰｼｬﾙｱｰﾂ';" in html
    # 資金移動でも銀行振込先欄（#bankPanel）はそのまま表示・利用できる
    assert "el('bankPanel').style.display = (easy || paid) ? 'none' : 'block';" in html
    assert "if(!data.transferFrom.trim()) errs.push('振込元口座');" in html
    assert "transferFrom: el('transferFrom') ? el('transferFrom').value : ''," in html
    assert "transferDone: !!(el('transferDone') && el('transferDone').checked)" in html
    # #transferDone がONなら paidReport、OFFなら submitRequest
    assert "gasCall(isPaidReport() ? 'paidReport' : 'submitRequest'" in html
    assert "gasCall(isPaidReport() ? 'paidReport' : 'previewSlack'" in html
    assert html.count("syncTransfer();") >= 4


def _preview_ctx():
    quickjs = pytest.importorskip("quickjs")
    html = read_html()
    start = html.index("var KANA_DAKU")
    end = html.index("/* ======== 通信（GAS WebアプリをAPIとして使う） ======== */")
    ctx = quickjs.Context()
    ctx.eval(html[start:end])
    return ctx


def _preview(ctx, payload):
    ctx.eval("var __payload = " + json.dumps(payload, ensure_ascii=False) + ";")
    return ctx.eval("slackPreviewText(__payload)")


def _transfer_payload(**over):
    p = {
        "type": "資金移動",
        "vendor": "ｶﾌﾞｼｷｶﾞｲｼｬﾏｰｼｬﾙｱｰﾂ",
        "amount": "1000000",
        "due": "2026-12-22",
        "dueTime": "",
        "want": "2026-12-22",
        "wantTime": "",
        "poster": "ﾊｾｶﾞﾜ",
        "staff": "ﾊｾｶﾞﾜ",
        "companion": "",
        "report": "CEO",
        "urgency": "通常",
        "payer": "ｶﾌﾞｼｷｶﾞｲｼｬﾏｰｼｬﾙｱｰﾂ",
        "payMethod": "銀行振込",
        "bank": "三井住友銀行",
        "branch": "中野",
        "accType": "普通",
        "accNo": "1234567",
        "accName": "ｶﾌﾞｼｷｶﾞｲｼｬﾏｰｼｬﾙｱｰﾂ",
        "transferFrom": "楽天銀行",
        "transferDone": False,
        "project": "自社口座間の資金移動",
        "note": "",
    }
    p.update(over)
    return p


def test_transfer_preview_request_shows_from_and_to_accounts():
    ctx = _preview_ctx()
    assert ctx.eval("pvType('資金移動')") == "資金移動"
    text = _preview(ctx, _transfer_payload())
    assert "🔁【資金移動の依頼（自社口座間）】🔁" in text
    assert "🪙 支払内容\n資金移動\n" in text
    assert "🔁 振込元口座\n楽天銀行\n" in text
    assert "🏦 振込先口座\n三井住友銀行／中野／普通\n" in text
    assert "口座番号：1234567" in text
    assert "口座名義：ｶﾌﾞｼｷｶﾞｲｼｬﾏｰｼｬﾙｱｰﾂ（半角ｶﾀｶﾅ）" in text
    assert re.search(r"1,?000,?000円", text)
    # 請求書PDFは不要（受付書はスレッド添付可）
    assert "請求書PDF（資金移動は不要・受付書はスレッド添付可）" in text
    assert "未添付（受付書がある場合はスレッドに添付してください）" in text


def test_transfer_preview_done_is_paid_report():
    ctx = _preview_ctx()
    text = _preview(ctx, _transfer_payload(transferDone=True))
    assert "🔁【資金移動・支払報告（振込済み）】🔁" in text
    assert "🪙 支払内容\n資金移動（自社口座間の振替・振込済み）\n" in text
    assert "🔁 振込元口座\n楽天銀行\n" in text
    assert "🏦 振込先口座\n三井住友銀行／中野／普通\n" in text
    assert "📅 振込完了日\n2026/12/22（火）\n" in text
    assert "台帳ステータス：振込完了" in text
    assert "承認・振込の手続きはありません" in text
