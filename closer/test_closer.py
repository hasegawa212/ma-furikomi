from pathlib import Path


def test_independent_closer_html_structure():
    html = Path("work/ma-furikomi/closer/index.html").read_text(encoding="utf-8")
    assert "AI非依存・独立稼働" in html
    assert "outcomeSummaryCard" in html
    assert "全体商談数" in html
    assert "実行（成約・申込）" in html
    assert "再訪（追客・検討）" in html
    assert "打ち切り（失注）" in html
    assert "saveAndFetchGas" in html
    assert "武田" in html and "小林" in html and "坂本" in html


def test_gas_code_has_required_functions():
    gs = Path("work/ma-furikomi/closer/gas/Code.gs").read_text(encoding="utf-8")
    for fn in [
        "classifyDealOutcome",
        "fetchSlackDealOutcomes_",
        "fetchCalendarAppts_",
        "measureDrivingKm_",
        "doGet",
    ]:
        assert fn in gs
