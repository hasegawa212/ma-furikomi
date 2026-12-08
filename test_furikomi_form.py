from pathlib import Path
import re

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
    m_staff = html.find("L.push('👤 案件担当者（半角ｶﾀｶﾅ）');")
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
