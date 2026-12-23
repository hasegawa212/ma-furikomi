from pathlib import Path

HTML_PATH = Path(__file__).parent / "index.html"


def read_html() -> str:
    return HTML_PATH.read_text(encoding="utf-8")


def test_duplicate_rows_have_cancel_button():
    html = read_html()
    assert "if(r.dup>0) acts.push('<button class=\"btn small ghost\" data-id=\"'+esc(r.id)+'\" data-act=\"cancel\">🗑 重複を取消</button>');" in html


def test_cancel_action_has_confirm_and_note():
    html = read_html()
    assert "cancel:'重複を取消'" in html
    assert "重複のため取消" in html
    assert "同じ請求のもう片方が振込完了しているときだけ押してください" in html


def test_existing_board_actions_unchanged():
    html = read_html()
    for act in ("kokubo", "kokubo_ng", "ceo", "paid"):
        assert f'data-act="{act}"' in html
