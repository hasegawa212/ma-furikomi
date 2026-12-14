#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
滋賀銀 仮審査申込フォーム（社内用）／ Slack連動 — TDD・E2Eテスト
====================================================================
実行:
    cd work/ma-furikomi/shigagin
    python3 test_shigagin.py            # 全件実行（PASS/FAILサマリを表示）
    pytest -q test_shigagin.py          # pytest でも可

検証すること
 1. フロント/設定/GAS のファイル構成と、秘密情報が埋め込まれていないこと
 2. 社内ルール（無担保ダブル組）ガイドの表示内容
 3. GAS Code.gs を Chromium(JS) 上でスタブ実行し、runAllTests() が全PASS
    （ペイロード検証・Slack整形・ブロック上限・エスケープ・doGet/doPost・チャンネル指定・FORM_KEY）
 4. ローカルHTTPサーバー + モックGAS で 3商品すべての
    同意3つ → 入力1/2 → 入力2/2 → 確認 → Slack送信 → STEP5 完了
 5. 必須未入力エラー、二重送信防止、送信失敗→再送、API未設定時の案内
 6. スマホ幅 390x844 で横はみ出し0px・コンソール/ページエラー0件
 7. files/ の全6ファイル（見積書・物件収支計算書・個人返済余力）の存在と HTTP 200
 8. flow.html（初心者向け 審査期間と流れ）の3商品期間・STEP0〜5・NG注意点・資料リンク
"""
import zipfile
import atexit
import json
import os
import re
import sys
import threading
import time
import traceback
import urllib.parse
import urllib.request
from functools import partial
from http.server import BaseHTTPRequestHandler, SimpleHTTPRequestHandler, ThreadingHTTPServer

HERE = os.path.dirname(os.path.abspath(__file__))
INDEX = os.path.join(HERE, "index.html")
CONFIG = os.path.join(HERE, "config.js")
GAS = os.path.join(HERE, "gas", "Code.gs")
APPSSCRIPT = os.path.join(HERE, "gas", "appsscript.json")
FLOW = os.path.join(HERE, "flow.html")

# files/ に同梱して公開する6ファイル（拡張子ごとの先頭シグネチャ）
FILES6 = [
    ("滋賀銀行_リフォーム見積書フォーマット.xlsx", b"PK"),
    ("滋賀銀行_リフォーム見積書フォーマット_見本.pdf", b"%PDF"),
    ("滋賀銀行_物件収支計算書フォーマット.xlsx", b"PK"),
    ("滋賀銀行_物件収支計算書フォーマット_見本.pdf", b"%PDF"),
    ("滋賀銀行_個人返済余力・資金計画表.xlsx", b"PK"),
    ("滋賀銀行_個人返済余力・資金計画表_見本.pdf", b"%PDF"),
]

# index.html に追加した資金・収支表のDLリンク（id, href, ボタン文言に含まれる語）
FUND_LINKS = [
    ("dlShushiExcel", "./files/滋賀銀行_物件収支計算書フォーマット.xlsx", "物件収支計算書"),
    ("dlShushiPdf", "./files/滋賀銀行_物件収支計算書フォーマット_見本.pdf", "物件収支の見本"),
    ("dlHensaiExcel", "./files/滋賀銀行_個人返済余力・資金計画表.xlsx", "返済余力・資金計画表"),
    ("dlHensaiPdf", "./files/滋賀銀行_個人返済余力・資金計画表_見本.pdf", "返済余力の見本"),
]

# flow.html の期間目安（3商品・口座開設）
PERIOD_TOKENS = ["2〜3営業日", "約10日", "1〜1.5か月", "当日〜2営業日",
                 "約3日〜1週間", "最短数日〜1週間", "7〜10日"]

CHANNEL_NAME = "#21_住宅ローン審査報告"
CHANNEL_ID = "C0AT4FQ4SQP"

EXE = os.path.expanduser(
    "~/.cache/ms-playwright/chromium_headless_shell-1255/chrome-headless-shell-linux64/chrome-headless-shell"
)
ENV = dict(os.environ, LD_LIBRARY_PATH="/workspace/work/chromedeps/root/usr/lib/x86_64-linux-gnu")

PRODUCTS = [("collateral", "不動産担保型"), ("free", "フリーローン"), ("home", "リフォームローン")]

# 日付欄の正常値（生年月日→卒業→入社の順に矛盾しない値。入力チェックの誤検知防止も兼ねる）
DATE_FILL = {
    "birth": ("昭和", "55", "1", "1"),
    "graduate": ("平成", "15", "3", "1"),
    "joinDate": ("平成", "20", "4", "1"),
    "c1ownerBirth": ("昭和", "30", "5", "5"),
    "c2ownerBirth": ("昭和", "35", "6", "6"),
    "c3ownerBirth": ("昭和", "40", "7", "7"),
}

VALUES = {
    "staff": "長谷川",
    "caseName": "山田太郎様／新宿区テストマンション リフォーム",
    "caseMemo": "事前相談済み・22日連絡希望",
    "branchNo": "123", "branchName": "本店", "accountNo": "1234567",
    "sei": "山田", "mei": "太郎", "kanaSei": "ヤマダ", "kanaMei": "タロウ",
    "telHome": "03-1234-5678", "telMobile": "090-1234-5678",
    "zip": "1600014", "pref": "東京都", "city": "新宿区", "banchi": "内藤町1-30",
    "liveY": "3", "dependents": "1", "amount": "1000", "termY": "10",
    "cost": "15000000", "housingMonthly": "50", "housingBonus": "0",
    "licenseNo": "123456789012", "liveM": "0", "children": "0", "payDay": "25",
    "payY": "7", "payM": "3", "payD": "15",
    "corpName": "株式会社テスト", "corpKana": "カブシキガイシャテスト",
    "corpPref": "東京都", "corpCity": "新宿区", "corpBanchi": "内藤町1-30",
    "corpTel": "03-1111-2222", "employees": "10", "income": "500", "tokutei": "123456",
    "c1ownerSei": "山田", "c1ownerMei": "花子", "c1relation": "配偶者",
    "c1zip": "1600014", "c1pref": "東京都", "c1city": "新宿区", "c1banchi": "内藤町1-30",
    "c2ownerSei": "山田", "c2ownerMei": "花子", "c2relation": "本人",
    "c2zip": "1600014", "c2pref": "東京都", "c2city": "新宿区", "c2banchi": "内藤町1-30",
}

# ---------------------------------------------------------------- ローカルサーバー


class _Quiet(BaseHTTPRequestHandler):
    def log_message(self, *args):
        pass


class StaticHandler(_Quiet, SimpleHTTPRequestHandler):
    def end_headers(self):
        self.send_header("Cache-Control", "no-store")
        super().end_headers()


class MockGAS(_Quiet):
    """本物のGASの代わり。受信JSONを記録し、CORSヘッダ付きで応答する。"""

    records = []
    delay = 0.8
    fail_next = False

    def _send_json(self, obj, code=200):
        data = json.dumps(obj, ensure_ascii=False).encode("utf-8")
        self.send_response(code)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(data)))
        self.send_header("Access-Control-Allow-Origin", "*")
        self.send_header("Access-Control-Allow-Headers", "Content-Type")
        self.send_header("Access-Control-Allow-Methods", "GET, POST, OPTIONS")
        self.end_headers()
        self.wfile.write(data)

    def do_OPTIONS(self):
        self._send_json({"ok": True})

    def do_GET(self):
        self._send_json({"ok": True, "service": "shigagin-form", "mock": True})

    def do_POST(self):
        n = int(self.headers.get("Content-Length") or 0)
        raw = self.rfile.read(n)
        MockGAS.records.append({
            "content_type": self.headers.get("Content-Type", ""),
            "path": self.path,
            "body": raw.decode("utf-8", "replace"),
        })
        time.sleep(MockGAS.delay)
        if MockGAS.fail_next:
            MockGAS.fail_next = False
            self._send_json({"ok": False, "code": "slack_error",
                             "message": "Slackへの送信に失敗しました（モック）"})
            return
        self._send_json({
            "ok": True, "service": "shigagin-form",
            "channel": CHANNEL_NAME, "channelId": CHANNEL_ID,
            "ts": "1765670400.000100", "itemCount": 0,
            "message": CHANNEL_NAME + " へ送信しました",
        })


STATE = {}


def start_server(handler):
    srv = ThreadingHTTPServer(("127.0.0.1", 0), handler)
    srv.daemon_threads = True
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    return srv


def boot():
    if STATE.get("booted"):
        return STATE
    from playwright.sync_api import sync_playwright

    pw = sync_playwright().start()
    browser = pw.chromium.launch(
        executable_path=EXE, env=ENV, args=["--no-sandbox", "--disable-setuid-sandbox"]
    )
    static = start_server(partial(StaticHandler, directory=HERE))
    mock = start_server(MockGAS)
    STATE.update(
        booted=True, pw=pw, browser=browser, static=static, mock=mock,
        base="http://127.0.0.1:%d" % static.server_address[1],
        api="http://127.0.0.1:%d/exec" % mock.server_address[1],
    )
    atexit.register(shutdown)
    return STATE


def shutdown():
    st = STATE
    try:
        if st.get("browser"):
            st["browser"].close()
    except Exception:
        pass
    for key in ("static", "mock"):
        try:
            if st.get(key):
                st[key].shutdown()
        except Exception:
            pass
    try:
        if st.get("pw"):
            st["pw"].stop()
    except Exception:
        pass
    STATE.clear()


def new_page(api="default", viewport=(390, 844), blank_config=False):
    """api='default' → モックGASを ?api= で指定 / None → 未設定
    blank_config=True → config.js を空の SHIGAGIN_API で差し替えて送る（未設定状態の再現）"""
    st = boot()
    ctx = st["browser"].new_context(viewport={"width": viewport[0], "height": viewport[1]})
    if blank_config:
        ctx.route(
            "**/config.js",
            lambda route: route.fulfill(
                status=200,
                content_type="application/javascript",
                body='window.SHIGAGIN_API = "";\nwindow.SHIGAGIN_VERSION = "1.0.0";\n',
            ),
        )
    page = ctx.new_page()
    errors = []
    page.on("pageerror", lambda e: errors.append("pageerror: " + str(e)))
    page.on(
        "console",
        lambda m: errors.append("console.error: " + m.text) if m.type == "error" else None,
    )
    url = st["base"] + "/index.html"
    if api == "default":
        url += "?api=" + st["api"]
    elif api:
        url += "?api=" + api
    page.goto(url, wait_until="load")
    return page, errors, ctx


# ---------------------------------------------------------------- フォーム操作


def fill_all(page, values=None):
    values = values or VALUES

    loc = page.locator("input:visible, textarea:visible")
    for i in range(loc.count()):
        try:
            el = loc.nth(i)
            t = (el.get_attribute("type") or "text").lower()
            if t in ("radio", "checkbox"):
                continue
            if el.get_attribute("data-tel") is not None or el.get_attribute("data-date") is not None:
                continue
            name = el.get_attribute("name")
            if not name:
                continue
            el.fill(str(values.get(name, "テスト")))
        except Exception:
            continue

    tels = page.locator("[data-tel]")
    for i in range(tels.count()):
        try:
            el = tels.nth(i)
            name = el.get_attribute("data-tel")
            idx = el.get_attribute("data-i")
            if name == "corpTel":
                parts = {"0": "03", "1": "1111", "2": "2222"}
            elif name == "dispTel":
                parts = {"0": "06", "1": "1234", "2": "5678"}
            elif name == "telMobile":
                parts = {"0": "090", "1": "1234", "2": "5678"}
            else:
                parts = {"0": "03", "1": "1234", "2": "5678"}
            el.fill(parts.get(idx, "1"))
        except Exception:
            continue

    dates = page.locator("[data-date]")
    for i in range(dates.count()):
        try:
            el = dates.nth(i)
            idx = el.get_attribute("data-i")
            era, y, m, d = DATE_FILL.get(el.get_attribute("data-date"), ("昭和", "55", "1", "1"))
            if idx == "era":
                el.select_option(label=era)
            else:
                el.fill({"y": y, "m": m, "d": d}.get(idx, "1"))
        except Exception:
            continue

    radios = page.locator("input[type=radio]:visible")
    seen = set()
    for i in range(radios.count()):
        try:
            el = radios.nth(i)
            name = el.get_attribute("name")
            if not name or name in seen:
                continue
            seen.add(name)
            el.check()
        except Exception:
            continue

    sels = page.locator("select:visible")
    for i in range(sels.count()):
        try:
            el = sels.nth(i)
            if el.get_attribute("data-date") is not None:
                continue
            n = el.locator("option").count()
            if n > 1:
                el.select_option(index=1)
        except Exception:
            continue


def consent_and_step2(page):
    for k in ("attention", "privacy", "vendor"):
        page.locator('[data-consent="%s"]' % k).click()
        page.locator("#modalOk").click()
    page.locator("#toStep2").click()
    page.wait_for_selector("h2:has-text('STEP2')")


def reach_step4(page, product):
    page.locator('[data-product="%s"]' % product).click()
    consent_and_step2(page)
    fill_all(page)
    page.locator("#toStep3").click()
    if page.locator(".errmsg").count():
        fill_all(page)
        page.locator("#toStep3").click()
    page.wait_for_selector("h2:has-text('STEP3')")
    fill_all(page)
    if product == "collateral":
        try:
            page.locator('select[name="collCount"]').select_option(label="1件")
            fill_all(page)
        except Exception:
            pass
    page.locator("#toStep4").click()
    if page.locator(".errmsg").count():
        fill_all(page)
        if product == "collateral":
            page.locator('select[name="collCount"]').select_option(label="1件")
            fill_all(page)
        page.locator("#toStep4").click()
    page.wait_for_selector("h2:has-text('STEP4')")


def overflow_px(page):
    return page.evaluate("""() => {
        const d = document.documentElement, b = document.body;
        return Math.max(d.scrollWidth, b.scrollWidth) - d.clientWidth;
    }""")


def check(cond, msg):
    if not cond:
        raise AssertionError(msg)


def confirm_rows(groups):
    """payload の groups を平坦化"""
    flat = []
    for g in groups:
        for it in g.get("items", []):
            flat.append((g.get("title", ""), str(it[0]), str(it[1])))
    return flat


# ================================================================ 静的チェック


def test_files_exist():
    for p in (INDEX, CONFIG, GAS, APPSSCRIPT):
        check(os.path.isfile(p), "ファイルがありません: " + p)
    html = open(INDEX, encoding="utf-8").read()
    check('id="sendSlack"' in html or "id=\\\"sendSlack\\\"" in html, "Slack送信ボタンが見つかりません")
    check("text/plain;charset=utf-8" in html, "GAS向け Content-Type: text/plain がありません")
    check("isSubmitting" in html, "二重送信防止フラグ isSubmitting がありません")
    check("./config.js" in html, "config.js の読み込みがありません")
    check('name="robots" content="noindex' in html, "noindex 指定がありません")


def test_no_secrets_in_frontend():
    common = [
        (r"xox[baprs]-", "Slack Token らしき文字列"),
        (r"hooks\.slack\.com", "Incoming Webhook URL"),
        (r"SLACK_BOT_TOKEN", "スクリプトプロパティ名の直書き"),
        (r"SLACK_WEBHOOK_URL", "スクリプトプロパティ名の直書き"),
    ]
    for path in (INDEX, CONFIG):
        src = open(path, encoding="utf-8").read()
        for bad, label in common:
            check(not re.search(bad, src), "%s が %s に含まれています" % (label, os.path.basename(path)))
    # GASのエンドポイントURLは config.js の1行だけ（index.html には置かない）
    idx_src = open(INDEX, encoding="utf-8").read()
    check(not re.search(r"script\.google\.com/macros/s/[A-Za-z0-9_\-]{20,}", idx_src),
          "GASエンドポイントの実URL が index.html に含まれています")
    # 送信先は「未設定（空）」か「デプロイ済みの /exec URL」だけを許す（秘密情報は不可）
    cfg = open(CONFIG, encoding="utf-8").read()
    m = re.search(r'window\.SHIGAGIN_API\s*=\s*"([^"]*)"', cfg)
    check(m, "config.js に window.SHIGAGIN_API の行がありません")
    api = m.group(1)
    check(api == "" or re.fullmatch(r"https://script\.google\.com/macros/s/[A-Za-z0-9_\-]{20,}/exec", api),
          "config.js の SHIGAGIN_API が不正です（未承認のURL・秘密情報の疑い）: %r" % api)
    html = open(INDEX, encoding="utf-8").read()
    check("script.google.com" not in html, "index.html にGASのURLが含まれています")
    gas = open(GAS, encoding="utf-8").read()
    check(not re.search(r"xox[baprs]-\d{6,}", gas), "GASにBot Tokenの実値が入っています")
    check(not re.search(r"hooks\.slack\.com/services/[A-Za-z0-9/]{10,}", gas), "GASにWebhookの実値が入っています")


def test_guide_rules_present():
    page, errors, ctx = new_page()
    try:
        guide = page.locator("#guide")
        check(guide.count() == 1, "社内ルールガイド #guide がありません")
        check(guide.first.is_visible(), "社内ルールガイドが表示されていません")
        text = guide.first.inner_text()
        check("無担保ダブル組" in text, "ガイドに「無担保ダブル組」がありません")
        check("同時申込はNG" in text, "ガイドに「同時申込はNG」がありません")
        check("時間差ダブル組" in text, "ガイドに「時間差ダブル組」がありません")
        check(re.search(r"3\.775.{1,3}6\.075", text), "ガイドにリフォーム金利 3.775〜6.075% がありません")
        check(re.search(r"6\.775.{1,3}12\.875", text), "ガイドにフリーローン金利 6.775〜12.875% がありません")
        check("最長20年" in text, "ガイドに「最長20年」がありません")
        check("最長10年" in text, "ガイドに「最長10年」がありません")
        check("逆順" in text, "ガイドに逆順の注意がありません")
        check("返済負担率" in text, "ガイドに「返済負担率」がありません")
        # ガイドはSTEP1〜STEP5まで常時見える
        consent_and_step2(page)
        check(page.locator("#guide").first.is_visible(), "STEP2でガイドが消えています")
        check(not errors, "コンソール/ページエラー: %s" % errors)
    finally:
        ctx.close()


def test_estimate_files_and_links():
    """リフォーム見積書フォーマット（Excel/PDF）の実ファイル・DLリンク・注意点"""
    files_dir = os.path.join(HERE, "files")
    xlsx = os.path.join(files_dir, "滋賀銀行_リフォーム見積書フォーマット.xlsx")
    pdf = os.path.join(files_dir, "滋賀銀行_リフォーム見積書フォーマット_見本.pdf")
    check(os.path.isdir(files_dir), "files/ ディレクトリがありません: " + files_dir)
    for path, label in ((xlsx, "Excel"), (pdf, "PDF")):
        check(os.path.isfile(path), "%s の見積書フォーマットがありません: %s" % (label, path))
        check(os.path.getsize(path) > 5000, "%s のファイルが小さすぎます: %s bytes" % (label, os.path.getsize(path)))
    with open(xlsx, "rb") as f:
        check(f.read(2) == b"PK", "Excel が xlsx（ZIP）形式ではありません")
    with open(pdf, "rb") as f:
        check(f.read(4) == b"%PDF", "PDF のシグネチャが違います")

    page, errors, ctx = new_page()
    try:
        box = page.locator("#estimateFiles")
        check(box.count() == 1, "見積書フォーマット欄 #estimateFiles がありません")
        check(box.first.is_visible(), "見積書フォーマット欄が表示されていません（ガイド内）")
        check(page.locator("#guide #estimateFiles").count() == 1,
              "見積書フォーマット欄がダブル組ガイド枠の中にありません")

        excel = page.locator("#dlExcel")
        pdf_link = page.locator("#dlPdf")
        check(excel.count() == 1 and excel.first.is_visible(), "Excel ダウンロードボタンがありません")
        check(pdf_link.count() == 1 and pdf_link.first.is_visible(), "PDF（見本）ボタンがありません")
        check("見積書フォーマット（Excel）" in excel.first.inner_text(), "Excelボタンの文言が違います")
        check("見積書見本（PDF）" in pdf_link.first.inner_text(), "PDFボタンの文言が違います")
        check(excel.first.get_attribute("href") == "./files/滋賀銀行_リフォーム見積書フォーマット.xlsx",
              "Excelのhrefが違います: %s" % excel.first.get_attribute("href"))
        check(pdf_link.first.get_attribute("href") == "./files/滋賀銀行_リフォーム見積書フォーマット_見本.pdf",
              "PDFのhrefが違います: %s" % pdf_link.first.get_attribute("href"))
        check(excel.first.get_attribute("download") is not None, "Excel に download 属性がありません")

        # 注意点（要件の文言）
        notes = page.locator("#estimateNotes")
        check(notes.count() == 1 and notes.first.is_visible(), "見積書作成の注意点がありません")
        ntext = notes.first.inner_text()
        for token in ("見積書作成の注意点", "宛名一致", "申込者ご本人のフルネームと完全一致",
                      "金額一致", "税込合計金額", "ローン申込額", "1万円単位",
                      "「一式」禁止", "工事箇所・数量・単価・規格を分けて",
                      "NGワード禁止", "事業用", "転売", "家具家電", "現金手渡し",
                      "物件・口座明記", "収益物件は自己所有のみ", "当社振込先口座"):
            check(token in ntext, "注意点に「%s」がありません" % token)

        # 入力欄・Slack送信内容には混ぜない
        check(page.locator("#guide input, #guide textarea, #guide select").count() == 0,
              "ガイド内に入力欄ができています")
        check("見積書作成の注意点" not in page.locator("#screen").inner_text(),
              "見積書の注意点がSTEP画面（送信payload側）に出ています")

        # リフォームローンを選んでも見えている
        page.locator('[data-product="home"]').click()
        check(page.locator("#estimateFiles").first.is_visible(), "リフォームローン選択時に見積書欄が消えています")
        check(page.locator("#dlExcel").first.is_visible(), "リフォームローン選択時にExcelボタンが消えています")
        check(overflow_px(page) == 0, "見積書欄で横はみ出し %spx" % overflow_px(page))
        check(not errors, "コンソール/ページエラー: %s" % errors)
    finally:
        ctx.close()

    # ローカルHTTPサーバー（GitHub Pages と同じ静的配信）で HTTP 200・実体一致
    st = boot()
    for path, name, magic in ((xlsx, "滋賀銀行_リフォーム見積書フォーマット.xlsx", b"PK"),
                              (pdf, "滋賀銀行_リフォーム見積書フォーマット_見本.pdf", b"%PDF")):
        url = st["base"] + "/files/" + urllib.parse.quote(name)
        with urllib.request.urlopen(url, timeout=10) as res:
            body = res.read()
            check(res.status == 200, "%s が HTTP %s です" % (name, res.status))
            check(len(body) == os.path.getsize(path),
                  "%s の取得サイズが違います: %s / %s" % (name, len(body), os.path.getsize(path)))
            check(body[:len(magic)] == magic, "%s の取得内容が壊れています" % name)


def test_six_files_exist_and_http200():
    """files/ の全6ファイル（見積書・物件収支・返済余力）の実体と配信"""
    files_dir = os.path.join(HERE, "files")
    check(os.path.isdir(files_dir), "files/ ディレクトリがありません")
    check(len(FILES6) == 6, "検証対象が6ファイルではありません: %s" % len(FILES6))
    for name, magic in FILES6:
        path = os.path.join(files_dir, name)
        check(os.path.isfile(path), "ファイルがありません: files/" + name)
        size = os.path.getsize(path)
        check(size > 5000, "%s が小さすぎます: %s bytes" % (name, size))
        with open(path, "rb") as f:
            check(f.read(len(magic)) == magic, "%s のシグネチャが違います" % name)
        if name.endswith(".xlsx"):
            with zipfile.ZipFile(path) as z:
                check(z.testzip() is None, "%s が壊れています" % name)
                names = z.namelist()
                check("xl/workbook.xml" in names, "%s がExcelブックではありません" % name)
                check(any(n.startswith("xl/worksheets/sheet") for n in names),
                      "%s にワークシートがありません" % name)
        else:
            with open(path, "rb") as f:
                f.seek(max(0, size - 4096))
                tail = f.read()
            check(b"%%EOF" in tail, "%s がPDFとして終端していません" % name)
            with open(path, "rb") as f:
                head = f.read()
            check(b"/Page" in head, "%s にページがありません" % name)

    st = boot()
    for name, magic in FILES6:
        url = st["base"] + "/files/" + urllib.parse.quote(name)
        with urllib.request.urlopen(url, timeout=20) as res:
            body = res.read()
            check(res.status == 200, "%s が HTTP %s です" % (name, res.status))
        check(len(body) == os.path.getsize(os.path.join(files_dir, name)),
              "%s の取得サイズが違います: %s" % (name, len(body)))
        check(body[:len(magic)] == magic, "%s の取得内容が壊れています" % name)


def test_index_flow_and_fund_links():
    """index.html: 初心者向け流れボタン + 資金・収支表4種のDLリンク"""
    page, errors, ctx = new_page()
    try:
        btn = page.locator("#flowBtn")
        check(btn.count() == 1, "「初心者向け：審査期間と流れを見る」ボタン #flowBtn がありません")
        check(btn.first.is_visible(), "#flowBtn が表示されていません")
        check(btn.first.get_attribute("href") == "./flow.html",
              "#flowBtn のhrefが違います: %s" % btn.first.get_attribute("href"))
        btntext = btn.first.inner_text()
        check("初心者向け" in btntext and "審査期間と流れ" in btntext, "#flowBtn の文言が違います: %s" % btntext)
        # ヘッダー直下（STEPバーより前）にあること
        check(page.locator("header.top #flowBtn").count() == 1, "#flowBtn がヘッダー内にありません")

        box = page.locator("#fundFiles")
        check(box.count() == 1, "資金・収支表フォーマット欄 #fundFiles がありません")
        check(box.first.is_visible(), "#fundFiles が表示されていません")
        check(page.locator("#guide #fundFiles").count() == 1, "#fundFiles がガイド枠の中にありません")
        check(page.locator("#guide #estimateFiles").count() == 1, "見積書欄が消えています")
        # 見積書欄の下に並ぶ
        y_est = page.locator("#estimateFiles").first.bounding_box()["y"]
        y_fund = box.first.bounding_box()["y"]
        check(y_fund > y_est, "#fundFiles が見積書欄より上にあります")

        for eid, href, label in FUND_LINKS:
            el = page.locator("#" + eid)
            check(el.count() == 1, "DLリンク #%s がありません" % eid)
            check(el.first.is_visible(), "#%s が表示されていません" % eid)
            check(el.first.get_attribute("href") == href,
                  "#%s のhrefが違います: %s" % (eid, el.first.get_attribute("href")))
            check(label in el.first.inner_text(), "#%s の文言に「%s」がありません" % (eid, label))
        check(page.locator("#dlShushiExcel").first.get_attribute("download") is not None,
              "物件収支のExcelに download 属性がありません")
        check(page.locator("#dlHensaiExcel").first.get_attribute("download") is not None,
              "返済余力のExcelに download 属性がありません")

        notes = page.locator("#fundNotes")
        check(notes.count() == 1 and notes.first.is_visible(), "#fundNotes（使い分け）がありません")
        ntext = notes.first.inner_text()
        for token in ("物件収支計算書", "収益物件", "返済余力", "DTI", "チェックリスト"):
            check(token in ntext, "使い分けの説明に「%s」がありません" % token)

        # ガイド内なので入力欄・payload に混ざらない
        check(page.locator("#guide input, #guide textarea, #guide select").count() == 0,
              "ガイド内に入力欄ができています")
        check("資金・収支表フォーマット" not in page.locator("#screen").inner_text(),
              "資金・収支表の欄がSTEP画面に出ています")
        check(overflow_px(page) == 0, "資金・収支表欄で横はみ出し %spx" % overflow_px(page))

        # リフォームローンに切り替えても見えている
        page.locator('[data-product="home"]').click()
        check(page.locator("#fundFiles").first.is_visible(), "リフォーム選択時に資金・収支表欄が消えています")
        check(page.locator("[data-product]").count() == 3, "商品切替ボタンが消えています")

        # リンクの行き来（flow.html へ → 戻る）
        page.locator("#flowBtn").click()
        page.wait_for_url("**/flow.html", timeout=8000)
        check("審査期間と流れ" in page.title(), "流れページに遷移していません: %s" % page.title())
        page.locator("#backTop").click()
        page.wait_for_url("**/index.html*", timeout=8000)
        check(page.locator("h2:has-text('STEP1')").count() == 1, "戻った先が申込フォームではありません")
        check(not errors, "コンソール/ページエラー: %s" % errors)
    finally:
        ctx.close()


def test_flow_page_mobile():
    """flow.html: 390x844 でエラー0・はみ出し0、3商品期間・STEP0〜5・NG注意点・資料"""
    check(os.path.isfile(FLOW), "flow.html がありません: " + FLOW)
    src = open(FLOW, encoding="utf-8").read()
    check('name="robots" content="noindex' in src, "flow.html に noindex 指定がありません")
    check("script.google.com" not in src, "flow.html にGASのURLが含まれています")
    check(not re.search(r"xox[baprs]-", src), "flow.html にSlack Tokenらしき文字列")

    st = boot()
    ctx = st["browser"].new_context(viewport={"width": 390, "height": 844})
    page = ctx.new_page()
    errors = []
    page.on("pageerror", lambda e: errors.append("pageerror: " + str(e)))
    page.on("console", lambda m: errors.append("console.error: " + m.text) if m.type == "error" else None)
    try:
        res = page.goto(st["base"] + "/flow.html", wait_until="load")
        check(res is None or res.status == 200, "flow.html が HTTP %s です" % (res.status if res else "?"))
        check("審査期間と流れ" in page.title(), "タイトルが違います: %s" % page.title())
        check("初心者向け" in page.title(), "タイトルに「初心者向け」がありません")
        check(page.locator("h1").count() == 1, "h1 が1つではありません")
        check(overflow_px(page) == 0, "390px幅で横はみ出し %spx" % overflow_px(page))

        body = page.locator("body").inner_text()
        for token in PERIOD_TOKENS:
            check(token in body, "期間の目安「%s」が表示されていません" % token)
        for token in ("不動産担保型", "リフォーム", "フリーローン", "仮審査", "本審査", "実行"):
            check(token in body, "「%s」が表示されていません" % token)

        # ① 比較表（4列・3商品）
        cmp = page.locator("table.cmp")
        check(cmp.count() == 1, "商品別の比較表がありません")
        check(cmp.first.is_visible(), "比較表が表示されていません")
        check(cmp.locator("thead th").count() == 4, "比較表の見出しが4列ではありません")
        check(cmp.locator("tbody tr").count() == 3, "比較表の商品が3行ではありません")
        check(cmp.locator("tbody td[data-label]").count() == 9, "比較表のセルに項目名（data-label）がありません")
        check(not cmp.locator("thead").is_visible(), "390px幅で4列見出しが表示されたままです（カード表示になっていない）")
        disp = cmp.locator("tbody tr").first.evaluate("e => getComputedStyle(e).display")
        check(disp == "block", "390px幅で比較表がカード表示になっていません: %s" % disp)

        # ② STEP0〜5
        steps = page.locator("#steps .step")
        check(steps.count() == 6, "STEPが6件（0〜5）ではありません: %s" % steps.count())
        for i in range(6):
            el = steps.nth(i)
            check(el.get_attribute("data-step") == str(i), "STEP%s の順番が違います" % i)
            t = el.inner_text()
            for label in ("誰が", "何をするか", "どのくらい", "必要書類", "ポイント"):
                check(label in t, "STEP%s に「%s」がありません" % (i, label))
            check(el.locator(".who span:not(.wl)").count() >= 1, "STEP%s に担当（誰が）がありません" % i)
            check(el.locator(".point").count() == 1, "STEP%s のポイント欄が1つではありません" % i)
        steps_text = page.locator("#steps").inner_text()
        check("ここでのポイント" in steps_text, "STEPの流れの説明に「ここでのポイント」がありません")
        for token in ("営業", "お客様", "当社", "3か月有効", "物件収支計算書", "Web口座開設",
                      "印紙代0円", "直接振込", "132,000円"):
            check(token in steps_text, "STEPの流れに「%s」がありません" % token)

        # ③ NG・注意点
        ng = page.locator("#ng")
        check(ng.count() == 1 and ng.first.is_visible(), "NG・注意点のセクションがありません")
        ngtext = ng.first.inner_text()
        for token in ("同時申込", "マイページ", "閉鎖", "CIC", "20年", "10年",
                      "一式", "事業用", "転売", "3か月有効"):
            check(token in ngtext, "NG・注意点に「%s」がありません" % token)
        check(ng.locator("[data-ng]").count() >= 4, "NG項目が少なすぎます: %s" % ng.locator("[data-ng]").count())

        # ④ 関連資料（6ファイル）
        files_box = page.locator("#flowFiles")
        check(files_box.count() == 1 and files_box.first.is_visible(), "関連資料の欄がありません")
        hrefs = files_box.locator("a").evaluate_all("els => els.map(e => e.getAttribute('href'))")
        for name, _ in FILES6:
            check("./files/" + name in hrefs, "関連資料に %s のリンクがありません" % name)

        # 戻りリンク（上下）
        for bid in ("backTop", "backBottom"):
            b = page.locator("#" + bid)
            check(b.count() == 1, "戻りリンク #%s がありません" % bid)
            check(b.first.get_attribute("href") == "./index.html", "#%s のhrefが違います" % bid)
            check("申込フォームに戻る" in b.first.inner_text(), "#%s の文言が違います" % bid)

        check(not errors, "コンソール/ページエラー: %s" % errors)
    finally:
        ctx.close()


def test_flow_page_desktop():
    """flow.html: PC幅でも崩れない（はみ出し0・本文幅が読みやすい範囲）"""
    st = boot()
    ctx = st["browser"].new_context(viewport={"width": 1280, "height": 900})
    page = ctx.new_page()
    errors = []
    page.on("pageerror", lambda e: errors.append("pageerror: " + str(e)))
    page.on("console", lambda m: errors.append("console.error: " + m.text) if m.type == "error" else None)
    try:
        page.goto(st["base"] + "/flow.html", wait_until="load")
        check(overflow_px(page) == 0, "1280px幅で横はみ出し %spx" % overflow_px(page))
        box = page.locator(".wrap").first.bounding_box()
        check(box["width"] <= 820, "PC幅で本文が広がりすぎています: %spx" % box["width"])
        check(abs((box["x"] + box["width"] / 2) - 640) <= 8, "本文が中央に寄っていません: x=%s w=%s" % (box["x"], box["width"]))
        check(page.locator("table.cmp thead th").count() == 4, "PC幅で比較表の列が崩れています")
        check(page.locator("table.cmp thead").is_visible(), "PC幅で比較表の見出しが消えています")
        disp = page.locator("table.cmp tbody tr").first.evaluate("e => getComputedStyle(e).display")
        check(disp == "table-row", "PC幅で比較表が表形式になっていません: %s" % disp)
        # スマホ幅（390）でも比較表・STEPが同じだけ見える
        check(page.locator("#steps .step").count() == 6, "STEPが6件ではありません")
        check(not errors, "コンソール/ページエラー: %s" % errors)
    finally:
        ctx.close()


def test_frontend_loads_without_errors():
    page, errors, ctx = new_page()
    try:
        check(page.locator("[data-product]").count() == 3, "3商品の切替ボタンがありません")
        check(page.locator("h2:has-text('STEP1')").count() == 1, "STEP1が表示されていません")
        check(page.locator("#toStep2").is_disabled(), "同意前なのにSTEP2へ進めます")
        check(overflow_px(page) == 0, "STEP1で横はみ出し: %spx" % overflow_px(page))
        check(not errors, "コンソール/ページエラー: %s" % errors)
    finally:
        ctx.close()


# ================================================================ GAS（JS実行）


STUB_JS = r"""
var __logs = [], __props = {}, __fetch = [];
var PropertiesService = { getScriptProperties: function(){ return {
  getProperty: function(k){ return Object.prototype.hasOwnProperty.call(__props, k) ? __props[k] : null; },
  setProperty: function(k, v){ __props[k] = v; },
  getProperties: function(){ return __props; }
}; } };
var Utilities = { formatDate: function(){ return "2026-12-14T08:30:00"; } };
var ContentService = {
  MimeType: { JSON: "application/json" },
  createTextOutput: function(s){ return { __s: s, setMimeType: function(){ return this; }, getContent: function(){ return this.__s; } }; }
};
var Logger = { log: function(s){ __logs.push(String(s)); } };
var UrlFetchApp = { fetch: function(url, opt){
  __fetch.push([url, opt]);
  return { getContentText: function(){ return JSON.stringify({ ok: true, ts: "1765670400.000100", channel: "C0AT4FQ4SQP" }); },
           getResponseCode: function(){ return 200; } };
} };
var SpreadsheetApp = { openById: function(){ throw new Error("SpreadsheetApp はテストでは使いません"); } };
"""

GAS_PAGE = {}


def gas_page():
    if GAS_PAGE.get("page"):
        return GAS_PAGE["page"]
    st = boot()
    code = open(GAS, encoding="utf-8").read()
    html = "<!doctype html><meta charset='utf-8'><title>gas harness</title>\n<script>\n" + STUB_JS + "\n</script>\n<script>\n" + code + "\n</script>"
    path = os.path.join(HERE, "_gas_harness.tmp.html")
    with open(path, "w", encoding="utf-8") as f:
        f.write(html)
    ctx = st["browser"].new_context()
    page = ctx.new_page()
    errors = []
    page.on("pageerror", lambda e: errors.append("pageerror: " + str(e)))
    page.goto("file://" + path)
    GAS_PAGE.update(page=page, ctx=ctx, errors=errors)
    atexit.register(lambda: (ctx.close(), os.remove(path) if os.path.exists(path) else None))
    return page


def test_gas_syntax_and_unit_tests():
    page = gas_page()
    check(not GAS_PAGE["errors"], "Code.gs の読み込みエラー: %s" % GAS_PAGE["errors"])
    summary = page.evaluate("() => runAllTests()")
    failed = [r for r in summary["results"] if not r["pass"]]
    check(summary["total"] >= 20, "GAS単体テストが想定より少ない: %s" % summary["total"])
    check(summary["failed"] == 0, "GAS単体テスト失敗 %s件: %s" % (
        summary["failed"], [(r["name"], r["detail"]) for r in failed]))
    STATE["gas_summary"] = summary


def test_gas_message_format():
    page = gas_page()
    m = page.evaluate("""() => {
        var p = samplePayload_();
        p.groups.push({title:"担保予定物件1", items:[["所在地１","東京都新宿区"]]});
        var r = buildMessage_(p);
        return { text:r.text, blocks:r.blocks, itemCount:r.itemCount };
    }""")
    text = m["text"]
    for token in ("滋賀銀 仮審査申込", "リフォームローン", "担当：長谷川", "山田太郎様", "22日連絡希望",
                  "■ お申込内容", "・ご希望金額：500万円", "■ 担保予定物件1", "東京都新宿区"):
        check(token in text, "Slack本文に「%s」がありません" % token)
    check("■ 社内管理" not in text, "社内管理セクションが重複しています")
    check(len(m["blocks"]) <= 50, "blocks が上限超過: %s" % len(m["blocks"]))
    check(m["blocks"][0]["type"] == "header", "先頭ブロックが header ではありません")
    check(m["blocks"][-1]["type"] == "context", "末尾ブロックが context ではありません")
    longs = [b for b in m["blocks"] if b.get("type") == "section" and len(b["text"]["text"]) > 3000]
    check(not longs, "3000文字を超える section があります: %s" % len(longs))
    check(m["itemCount"] >= 5, "itemCount が不正: %s" % m["itemCount"])


def test_gas_validate_rejects():
    page = gas_page()
    cases = page.evaluate("""() => {
        var out = [];
        function v(name, mut){ var p = samplePayload_(); mut(p); var r = validatePayload_(p); out.push([name, r.ok, r.message]); }
        v("staff空", function(p){ p.staff = ""; });
        v("caseName空白", function(p){ p.caseName = "   "; });
        v("groups空", function(p){ p.groups = []; });
        v("商品不明", function(p){ p.product = "unknown"; });
        v("items形式不正", function(p){ p.groups = [{title:"A", items:[["のみ"]]}]; });
        v("app違い", function(p){ p.app = "other"; });
        return out;
    }""")
    for name, ok, msg in cases:
        check(ok is False, "不正ペイロード（%s）が通ってしまいました" % name)
        check(bool(msg), "エラーメッセージが空です（%s）" % name)
    check(all("担当営業" in c[2] for c in cases[:1]), "担当営業欠落のメッセージが不親切")


def test_gas_dopost_posts_to_channel():
    page = gas_page()
    res = page.evaluate("""() => {
        __fetch.length = 0; __props.SLACK_BOT_TOKEN = "xoxb-test-token"; delete __props.FORM_KEY;
        var p = samplePayload_();
        var r = doPost({ postData: { contents: JSON.stringify(p) } });
        var body = JSON.parse(r.getContent());
        var sent = __fetch.length ? JSON.parse(__fetch[0][1].payload) : null;
        return {
            body: body, count: __fetch.length,
            url: __fetch.length ? __fetch[0][0] : "",
            auth: __fetch.length ? __fetch[0][1].headers.Authorization : "",
            channelInBody: sent ? sent.channel : "",
            hasBlocks: !!(sent && sent.blocks && sent.blocks.length),
            fallbackText: sent ? sent.text : ""
        };
    }""")
    check(res["body"]["ok"] is True, "doPost が ok:true を返しません: %s" % res["body"])
    check(res["body"]["channelId"] == CHANNEL_ID, "応答のチャンネルIDが違います: %s" % res["body"].get("channelId"))
    check(res["count"] == 1, "Slack送信が1回ではありません: %s" % res["count"])
    check(res["url"] == "https://slack.com/api/chat.postMessage", "投稿先URLが違います: %s" % res["url"])
    check(res["auth"] == "Bearer xoxb-test-token", "Authorization ヘッダが違います: %s" % res["auth"])
    check(res["channelInBody"] == CHANNEL_ID, "chat.postMessage の channel が違います: %s" % res["channelInBody"])
    check(res["hasBlocks"], "blocks が送られていません")
    check("滋賀銀 仮審査申込" in res["fallbackText"], "text フォールバックがありません")


def test_gas_dopost_rejects_and_key():
    page = gas_page()
    res = page.evaluate("""() => {
        __fetch.length = 0; __props.SLACK_BOT_TOKEN = "xoxb-test-token";
        var bad = samplePayload_(); bad.staff = "";
        var r1 = JSON.parse(doPost({ postData: { contents: JSON.stringify(bad) } }).getContent());
        var after = __fetch.length;

        __props.FORM_KEY = "himitsu";
        var r2 = JSON.parse(doPost({ postData: { contents: JSON.stringify(samplePayload_()) } }).getContent());
        var ok = samplePayload_(); ok.key = "himitsu";
        var r3 = JSON.parse(doPost({ postData: { contents: JSON.stringify(ok) } }).getContent());
        delete __props.FORM_KEY;
        return { bad: r1, fetchAfterBad: after, noKey: r2, withKey: r3 };
    }""")
    check(res["bad"]["ok"] is False and res["bad"]["code"] == "invalid_payload",
          "不正ペイロードが弾かれていません: %s" % res["bad"])
    check(res["fetchAfterBad"] == 0, "不正ペイロードなのにSlackへ送信されました")
    check(res["noKey"]["ok"] is False and res["noKey"]["code"] == "key_required",
          "FORM_KEY未指定の送信が通っています: %s" % res["noKey"])
    check(res["withKey"]["ok"] is True, "FORM_KEY付きの送信が通りません: %s" % res["withKey"])


def test_gas_doget_health():
    page = gas_page()
    g = page.evaluate("() => JSON.parse(doGet({}).getContent())")
    check(g["ok"] is True, "doGet の ok が true ではありません")
    check(g["service"] == "shigagin-form", "doGet の service が違います")
    check(g["channelId"] == CHANNEL_ID, "doGet の channelId が違います")


# ================================================================ E2E

SENT_MARK = "送信しました"


def run_product_flow(product, label):
    MockGAS.records.clear()
    MockGAS.fail_next = False
    page, errors, ctx = new_page()
    try:
        # --- STEP1: ガイド + 同意 ---
        check(page.locator("#guide").first.is_visible(), "[%s] STEP1でガイドが非表示" % label)
        page.locator('[data-product="%s"]' % product).click()
        consent_and_step2(page)

        # --- 社内管理欄 ---
        check(page.locator('input[name="staff"]').count() == 1, "[%s] 担当営業欄がありません" % label)
        check(page.locator('input[name="caseName"]').count() == 1, "[%s] 案件名欄がありません" % label)

        # --- 必須未入力のエラー ---
        page.locator("#toStep3").click()
        check(page.locator(".errmsg").count() == 1, "[%s] 必須未入力なのにエラーが出ません" % label)
        check(page.locator("h2:has-text('STEP2')").count() == 1, "[%s] エラー時にSTEP2から進んでいます" % label)
        check(page.locator('input[name="staff"]').evaluate("e => e.classList.contains('err')"),
              "[%s] 担当営業が未入力エラー表示になっていません" % label)

        # --- 入力1/2 ---
        fill_all(page)
        page.locator("#toStep3").click()
        page.wait_for_selector("h2:has-text('STEP3')")

        # --- 入力2/2 ---
        fill_all(page)
        if product == "collateral":
            page.locator('select[name="collCount"]').select_option(label="1件")
            fill_all(page)
        page.locator("#toStep4").click()
        if page.locator(".errmsg").count():
            fill_all(page)
            if product == "collateral":
                page.locator('select[name="collCount"]').select_option(label="1件")
                fill_all(page)
            page.locator("#toStep4").click()
        page.wait_for_selector("h2:has-text('STEP4')")

        # --- STEP4: 確認表 ---
        heads = page.locator(".confirm .grouphead").all_inner_texts()
        check(len(heads) >= 5, "[%s] 確認表のセクションが少なすぎます: %s" % (label, heads))
        check(heads[0] == "社内管理", "[%s] 確認表の先頭が社内管理ではありません: %s" % (label, heads[:3]))
        confirm_text = page.locator(".confirm").inner_text()
        for token in ("担当営業", "長谷川", "案件名・顧客メモ", "山田太郎様", "補足メモ"):
            check(token in confirm_text, "[%s] 確認表に「%s」がありません" % (label, token))
        if product == "collateral":
            check("担保予定物件1" in confirm_text, "[%s] 担保予定物件1が確認表にありません" % label)
        check(page.locator("#guide").first.is_visible(), "[%s] STEP4でガイドが非表示" % label)
        check(overflow_px(page) == 0, "[%s] STEP4で横はみ出し %spx" % (label, overflow_px(page)))

        # --- Slack送信 ---
        btn = page.locator("#sendSlack")
        check(btn.count() == 1, "[%s] 送信ボタンがありません" % label)
        check(btn.first.is_enabled(), "[%s] 送信ボタンが押せません（API未設定？）" % label)
        btn.first.click()
        page.wait_for_selector("h2:has-text('STEP5')", timeout=20000)

        # --- モックGASが受信した内容 ---
        check(len(MockGAS.records) == 1, "[%s] 送信回数が1回ではありません: %s" % (label, len(MockGAS.records)))
        rec = MockGAS.records[0]
        check(rec["content_type"].startswith("text/plain"), "[%s] Content-Type が text/plain ではありません: %s"
              % (label, rec["content_type"]))
        payload = json.loads(rec["body"])
        check(payload["app"] == "shigagin-form", "[%s] app が違います" % label)
        check(payload["product"] == product, "[%s] product が違います: %s" % (label, payload.get("product")))
        check(payload["staff"] == "長谷川", "[%s] staff が違います: %s" % (label, payload.get("staff")))
        check("山田太郎様" in payload["caseName"], "[%s] caseName が違います: %s" % (label, payload.get("caseName")))
        check(re.match(r"^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}[+-]\d{2}:\d{2}$", payload["submittedAt"]),
              "[%s] submittedAt の形式が違います: %s" % (label, payload.get("submittedAt")))
        check(isinstance(payload.get("groups"), list) and len(payload["groups"]) >= 5,
              "[%s] groups が不正: %s" % (label, payload.get("groups")))
        check(payload["groups"][0]["title"] == "社内管理", "[%s] groups[0] が社内管理ではありません" % label)
        flat = confirm_rows(payload["groups"])
        check(any(t == "社内管理" and l == "担当営業" and v == "長谷川" for t, l, v in flat),
              "[%s] payload に担当営業がありません" % label)
        check(payload["itemCount"] == len(flat) and payload["itemCount"] > 0,
              "[%s] itemCount が実件数と違います: %s / %s" % (label, payload["itemCount"], len(flat)))
        check(payload.get("key", "") == "", "[%s] key が空ではありません" % label)
        check("＝" not in rec["body"], "[%s] 画面の換算表示（＝◯◯万円）がSlack送信データに混ざっています" % label)
        check("赤くなっている" not in rec["body"], "[%s] 画面のエラー文がSlack送信データに混ざっています" % label)
        if product == "collateral":
            check(any(t == "担保予定物件1" for t, _, _ in flat), "[%s] 担保予定物件1がpayloadにありません" % label)
        if product == "home":
            check(any("特定コード" == l for _, l, _ in flat), "[%s] 特定コードがpayloadにありません" % label)
        if product == "free":
            check(all(t != "担保予定物件1" for t, _, _ in flat), "[%s] フリーローンに担保物件が入っています" % label)

        # --- STEP5: 完了表示とコピー ---
        done_text = page.locator("#screen").inner_text()
        check(SENT_MARK in done_text, "[%s] STEP5に送信完了表示がありません" % label)
        check(CHANNEL_NAME in done_text, "[%s] STEP5に送信先チャンネル名がありません" % label)
        check(page.locator(".sentbox").count() == 1, "[%s] STEP5の送信状態枠がありません" % label)
        page.locator("#copyAll2").click()
        copy_text = page.locator("#copyArea").input_value()
        check(len(copy_text) > 200, "[%s] 転記用コピーが短すぎます: %s文字" % (label, len(copy_text)))
        check("担当営業: 長谷川" in copy_text, "[%s] コピーに社内管理欄がありません" % label)
        check("■" in copy_text or "【" in copy_text, "[%s] コピーにセクション見出しがありません" % label)
        page.locator("#modalClose").click()

        # --- スマホ幅 ---
        check(overflow_px(page) == 0, "[%s] STEP5で横はみ出し %spx" % (label, overflow_px(page)))
        check(not errors, "[%s] コンソール/ページエラー: %s" % (label, errors))
    finally:
        ctx.close()


def test_e2e_collateral():
    run_product_flow("collateral", "不動産担保型")


def test_e2e_free():
    run_product_flow("free", "フリーローン")


def test_e2e_home():
    run_product_flow("home", "リフォームローン")


def test_double_submit_guard():
    MockGAS.records.clear()
    MockGAS.delay = 1.2
    page, errors, ctx = new_page()
    try:
        reach_step4(page, "home")
        page.evaluate("""() => {
            const b = document.getElementById('sendSlack');
            b.click(); b.click(); b.click();
        }""")
        page.wait_for_selector("h2:has-text('STEP5')", timeout=20000)
        time.sleep(0.5)
        check(len(MockGAS.records) == 1, "連打で複数送信されました: %s件" % len(MockGAS.records))
        check(not errors, "コンソール/ページエラー: %s" % errors)
    finally:
        MockGAS.delay = 0.8
        ctx.close()


def test_send_failure_then_retry():
    MockGAS.records.clear()
    MockGAS.fail_next = True
    page, errors, ctx = new_page()
    try:
        reach_step4(page, "free")
        page.locator("#sendSlack").click()
        page.wait_for_selector("#sendState.ng", timeout=20000)
        check(page.locator("h2:has-text('STEP4')").count() == 1, "失敗時にSTEP4から離れています")
        state = page.locator("#sendState").inner_text()
        check("失敗" in state, "失敗メッセージが出ていません: %s" % state)
        check(page.locator("#sendSlack").is_enabled(), "失敗後に再送ボタンが押せません")
        check(len(MockGAS.records) == 1, "失敗時の送信回数が違います: %s" % len(MockGAS.records))

        page.locator("#sendSlack").click()
        page.wait_for_selector("h2:has-text('STEP5')", timeout=20000)
        check(len(MockGAS.records) == 2, "再送されていません: %s" % len(MockGAS.records))
        check(SENT_MARK in page.locator("#screen").inner_text(), "再送後に完了表示がありません")
        check(not errors, "コンソール/ページエラー: %s" % errors)
    finally:
        MockGAS.fail_next = False
        ctx.close()


def test_api_not_configured():
    MockGAS.records.clear()
    page, errors, ctx = new_page(api=None, blank_config=True)
    try:
        reach_step4(page, "home")
        btn = page.locator("#sendSlack")
        check(btn.count() == 1, "送信ボタンがありません")
        check(btn.first.is_disabled(), "API未設定なのに送信ボタンが押せます")
        check("未設定" in page.locator(".confirm").inner_text(), "API未設定の案内がありません")
        page.locator("#toStep5").click()
        page.wait_for_selector("h2:has-text('STEP5')")
        done = page.locator("#screen").inner_text()
        check("Slack未送信" in done, "STEP5に未送信の案内がありません: %s" % done[:200])
        check("未設定" in done, "STEP5に未設定の説明がありません")
        check(len(MockGAS.records) == 0, "API未設定なのに送信されました")
        check(not errors, "コンソール/ページエラー: %s" % errors)
    finally:
        ctx.close()


def test_config_js_is_loadable():
    page, errors, ctx = new_page(api=None)
    try:
        check(page.evaluate("() => typeof window.SHIGAGIN_API") == "string",
              "config.js の SHIGAGIN_API が読まれていません")
        check(page.evaluate("() => typeof apiEndpoint") == "function", "apiEndpoint() がありません")
        check(page.evaluate("() => typeof buildPayload") == "function", "buildPayload() がありません")
    finally:
        ctx.close()


# ================================================================ 入力チェック（A〜F）
# 2026/12/14 に Slack #21 へ実際に届いた入力ミスを入口で止める検証。
#   A 和暦の年（西暦4桁・元号ごとの範囲）      B 電話番号の桁数・携帯/固定の取り違え
#   C 金額の単位（所要資金＝円／住居費用＝千円）  D 生年月日より前の卒業・入社
#   E 免許証番号12桁                          F 郵便番号7桁

EVIDENCE = os.path.join(HERE, "evidence")


def set_date(page, name, era=None, y=None, m=None, d=None):
    if era:
        page.locator('[data-date="%s"][data-i="era"]' % name).select_option(label=era)
    for idx, v in (("y", y), ("m", m), ("d", d)):
        if v is not None:
            page.locator('[data-date="%s"][data-i="%s"]' % (name, idx)).fill(str(v))


def set_tel(page, name, a, b, c):
    for i, v in enumerate((a, b, c)):
        page.locator('[data-tel="%s"][data-i="%d"]' % (name, i)).fill(str(v))


def field(page, name):
    return page.locator('input[name="%s"]' % name)


def err_text(page):
    return " ".join(page.locator(".errmsg").all_inner_texts())


def goto_step(page, product, step, prepare=None):
    """正常データで STEP2 / STEP3 まで進む（prepare はSTEP2で実行）"""
    page.locator('[data-product="%s"]' % product).click()
    consent_and_step2(page)
    fill_all(page)
    if prepare:
        prepare(page)
    if step == 2:
        return
    page.locator("#toStep3").click()
    page.wait_for_selector("h2:has-text('STEP3')")
    fill_all(page)
    if product == "collateral":
        page.locator('select[name="collCount"]').select_option(label="1件")
        fill_all(page)


def _birth_heisei13(p):
    set_date(p, "birth", era="平成", y="13", m="1", d="1")


# 1件 = (ID, ステップ, STEP2で生年月日を差し替える準備, 値を入れる操作, エラー文に必ず含まれる語)
VALIDATION_CASES = [
    ("birth_year_4digit", 2, None, lambda p: set_date(p, "birth", y="2027"),
     ["年は2桁で入力してください"]),
    ("birth_year_206", 2, None, lambda p: set_date(p, "birth", y="206"),
     ["年は2桁で入力してください"]),
    ("birth_showa65", 2, None, lambda p: set_date(p, "birth", era="昭和", y="65"),
     ["昭和は1〜64年"]),
    ("birth_reiwa21", 2, None, lambda p: set_date(p, "birth", era="令和", y="21"),
     ["令和は1〜20年"]),
    ("birth_month13", 2, None, lambda p: set_date(p, "birth", m="13"),
     ["月は1〜12"]),
    ("tel_home_short", 2, None, lambda p: set_tel(p, "telHome", "042", "412", "345"),
     ["10桁または11桁"]),
    ("tel_home_mobile", 2, None, lambda p: set_tel(p, "telHome", "080", "1234", "5678"),
     ["携帯電話（090/080/070）"]),
    ("tel_mobile_fixed", 2, None, lambda p: set_tel(p, "telMobile", "03", "1234", "5678"),
     ["090/080/070で始まる11桁"]),
    ("join_before_birth", 3, _birth_heisei13,
     lambda p: set_date(p, "joinDate", era="平成", y="2", m="3", d="1"),
     ["入社年月", "生年月日", "より前の日付です"]),
    ("graduate_before_birth", 3, _birth_heisei13,
     lambda p: set_date(p, "graduate", era="平成", y="2", m="3", d="1"),
     ["最終学校卒業年月", "より前の日付です"]),
    ("cost_man_yen", 3, None, lambda p: field(p, "cost").fill("1500万円"),
     ["円で入力してください"]),
    ("cost_1500", 3, None, lambda p: field(p, "cost").fill("1500"),
     ["10,000円〜", "円単位"]),
    ("cost_fullwidth", 3, None, lambda p: field(p, "cost").fill("１５００００００"),
     ["円で入力してください"]),
    ("housing_bonus_50000", 3, None, lambda p: field(p, "housingBonus").fill("50000"),
     ["桁が大きすぎます", "5,000万円"]),
    ("license_8digits", 3, None, lambda p: field(p, "licenseNo").fill("12345678"),
     ["12桁の数字"]),
    ("zip_6digits", 3, None, lambda p: field(p, "zip").fill("160001"),
     ["7桁の数字"]),
    ("pay_year_4digit", 3, None, lambda p: field(p, "payY").fill("2027"),
     ["支払時期", "年は2桁で入力してください"]),
    ("pay_partial", 3, None, lambda p: field(p, "payM").fill(""),
     ["支払時期", "年月日をすべて入力"]),
]

# その商品に欄がないケース（フリーローンに所要資金・支払時期はない）
CASE_SKIP = {("free", "cost_") , ("free", "pay_")}


def case_applies(product, cid):
    for prod, prefix in CASE_SKIP:
        if product == prod and cid.startswith(prefix):
            return False
    return True


def test_validation_helpers():
    """判定関数の境界値（正常系・異常系）を1回のJS実行で確認"""
    page, errors, ctx = new_page()
    try:
        fails = page.evaluate("""() => {
          const bad = [];
          const ng = (label, got, want) => { if (String(got) !== String(want)) bad.push(label + ' → ' + JSON.stringify(got)); };
          const ok = (label, msg) => { if (msg) bad.push(label + ' → ' + JSON.stringify(msg)); };
          const has = (label, msg, sub) => { if (String(msg).indexOf(sub) < 0) bad.push(label + ' → ' + JSON.stringify(msg)); };

          // A. 和暦の年
          ok('昭和1', eraYearCheck('昭和','1'));
          ok('昭和64', eraYearCheck('昭和','64'));
          ok('平成31', eraYearCheck('平成','31'));
          ok('令和20', eraYearCheck('令和','20'));
          has('昭和65', eraYearCheck('昭和','65'), '1〜64');
          has('平成32', eraYearCheck('平成','32'), '1〜31');
          has('令和21', eraYearCheck('令和','21'), '1〜20');
          has('令和2027', eraYearCheck('令和','2027'), '年は2桁');
          has('平成206', eraYearCheck('平成','206'), '年は2桁');
          ok('年空欄', eraYearCheck('令和',''));
          has('月0', eraMonthCheck('0'), '1〜12');
          has('月13', eraMonthCheck('13'), '1〜12');
          ok('月12', eraMonthCheck('12'));
          has('日32', eraDayCheck('32'), '1〜31');
          ok('日31', eraDayCheck('31'));
          has('2月30日', realDateCheck('平成','2','2','30'), '存在しない日付');
          ok('2月28日', realDateCheck('平成','2','2','28'));
          ng('昭和55→1980', eraToAd('昭和','55','1','1').y, 1980);
          ng('平成1→1989', eraToAd('平成','1','1','1').y, 1989);
          ng('令和1→2019', eraToAd('令和','1','1','1').y, 2019);

          // B. 電話番号
          ok('03-1234-5678', telFormatCheck('0312345678'));
          ok('090-1234-5678', telFormatCheck('09012345678'));
          ok('080', telFormatCheck('08012345678'));
          ok('070', telFormatCheck('07012345678'));
          has('042-412-345', telFormatCheck('042412345'), '10桁または11桁');
          has('03-0000-000', telFormatCheck('030000000'), '10桁または11桁');
          has('060は許さない', telFormatCheck('06012345678'), '11桁は携帯電話');
          has('携帯欄に固定', mobileFormatCheck('0312345678'), '11桁');
          ok('携帯欄に090', mobileFormatCheck('09012345678'));
          ng('isMobileNo 090', isMobileNo('09012345678'), true);
          ng('isMobileNo 03', isMobileNo('0312345678'), false);
          ng('全角→半角', digitsOnly('０９０-１２３４-５６７８'), '09012345678');

          // C. 金額
          ok('15000000', costCheck('15000000'));
          ok('15,000,000', costCheck('15,000,000'));
          ok('10000', costCheck('10000'));
          ok('99999999', costCheck('99999999'));
          has('9999は下限未満', costCheck('9999'), '10,000円〜');
          const prevProduct = S.product;
          S.product = 'collateral'; ok('担保型は1.2億OK', costCheck('120000000'));
          S.product = 'home'; has('リフォームは1.2億で上限超', costCheck('120000000'), '10,000円〜');
          S.product = prevProduct;
          has('10億は上限超', costCheck('1000000000'), '10,000円〜');
          has('1,500万円', costCheck('1500万円'), '円で入力してください');
          has('全角', costCheck('１５００'), '円で入力してください');
          ok('住居費用50', housingCheck('50'));
          ok('住居費用9999', housingCheck('9999'));
          has('住居費用50000', housingCheck('50000'), '5,000万円');
          has('住居費用5万', housingCheck('5万'), '千円単位');
          ng('換算50→5万円', fmtMan(50/10), '5');
          ng('換算9999→999.9万円', fmtMan(9999/10), '999.9');
          ng('換算50000→5,000万円', fmtMan(50000/10), '5,000');

          // E/F
          ok('免許12桁', licenseCheck('123456789012'));
          has('免許8桁', licenseCheck('12345678'), '12桁');
          ok('免許空欄', licenseCheck(''));
          ok('郵便7桁', zipCheck('1600014'));
          has('郵便6桁', zipCheck('160001'), '7桁');
          has('郵便8桁', zipCheck('16000145'), '7桁');

          return bad;
        }""")
        check(not fails, "判定関数のユニットテスト失敗: %s" % fails)
        check(not errors, "コンソール/ページエラー: %s" % errors)
    finally:
        ctx.close()


def test_validation_matrix():
    """3商品 × 入力ミス各種：エラーで止まり、次のステップに進まない"""
    shots = []
    executed = 0
    for product, label in PRODUCTS:
        for cid, step, pre, apply, expects in VALIDATION_CASES:
            if not case_applies(product, cid):
                continue
            executed += 1
            page, errors, ctx = new_page()
            try:
                goto_step(page, product, step, prepare=pre)
                apply(page)
                page.locator("#toStep3" if step == 2 else "#toStep4").click()
                check(page.locator("h2:has-text('STEP%d')" % step).count() == 1,
                      "[%s/%s] エラーなのにSTEP%dから進みました" % (label, cid, step))
                text = err_text(page)
                check(text, "[%s/%s] エラー表示がありません" % (label, cid))
                for e in expects:
                    check(e in text, "[%s/%s] エラー文に「%s」がありません: %s" % (label, cid, e, text))
                check(page.locator(".err").count() >= 1,
                      "[%s/%s] 該当欄が赤くなっていません" % (label, cid))
                check(not errors, "[%s/%s] コンソール/ページエラー: %s" % (label, cid, errors))
                if product == "collateral":
                    path = os.path.join(EVIDENCE, "validation_%s.png" % cid)
                    page.locator(".errmsg").screenshot(path=path)
                    shots.append(path)
                if cid == "birth_year_4digit":
                    path = os.path.join(EVIDENCE, "validation_full_%s.png" % product)
                    page.evaluate("() => window.scrollTo(0, 0)")
                    page.wait_for_timeout(150)
                    page.screenshot(path=path, full_page=True)
                    shots.append(path)
            finally:
                ctx.close()
    expected = sum(1 for prod, _ in PRODUCTS for cid, *_ in VALIDATION_CASES if case_applies(prod, cid))
    check(executed == expected, "検証ケース数が足りません: %s / %s" % (executed, expected))
    check(len(shots) >= 15, "エラー画面のスクリーンショットが足りません: %s" % len(shots))


def test_validation_multi_error_summary():
    """複数の入力ミスを一度に直せるよう、エラーを箇条書きで全部出す"""
    page, errors, ctx = new_page()
    try:
        page.locator('[data-product="collateral"]').click()
        consent_and_step2(page)
        fill_all(page)
        set_date(page, "birth", era="平成", y="13", m="1", d="1")
        page.locator("#toStep3").click()
        page.wait_for_selector("h2:has-text('STEP3')")
        fill_all(page)
        page.locator('select[name="collCount"]').select_option(label="1件")
        fill_all(page)
        set_date(page, "joinDate", era="平成", y="2", m="3", d="1")
        field(page, "cost").fill("1500万円")
        field(page, "licenseNo").fill("12345678")
        page.locator("#toStep4").click()
        check(page.locator(".errmsg").count() == 1, "エラー枠は1つにまとめる必要があります")
        items = page.locator(".errmsg li").all_inner_texts()
        check(len(items) >= 3, "エラーが箇条書きで出ていません: %s" % items)
        joined = " ".join(items)
        for token in ("入社年月", "所要資金", "免許証番号", "円で入力してください"):
            check(token in joined, "エラー一覧に「%s」がありません: %s" % (token, items))
        page.locator(".errmsg").screenshot(path=os.path.join(EVIDENCE, "validation_multi_error.png"))
        page.evaluate("() => window.scrollTo(0, 0)")
        page.wait_for_timeout(150)
        page.screenshot(path=os.path.join(EVIDENCE, "validation_multi_error_full.png"), full_page=True)
        check(not errors, "コンソール/ページエラー: %s" % errors)
    finally:
        ctx.close()


def test_validation_live_conversions():
    """桁ミスに気づけるよう、入力横に「＝◯◯万円」「＝西暦」を live 表示（payloadには混ぜない）"""
    for product, label in PRODUCTS:
        page, errors, ctx = new_page()
        try:
            goto_step(page, product, 2)
            # 生年月日 → 西暦
            set_date(page, "birth", era="昭和", y="55", m="1", d="1")
            conv = page.locator('[data-convdate="birth"]').inner_text()
            check("＝西暦1980年1月1日" in conv, "[%s] 生年月日の西暦表示が違います: %s" % (label, conv))
            set_date(page, "birth", y="2027")
            conv = page.locator('[data-convdate="birth"]').inner_text()
            check("2桁" in conv, "[%s] 西暦を入れたときの注意が換算欄に出ていません: %s" % (label, conv))
            check(overflow_px(page) == 0, "[%s] 換算表示で横はみ出し %spx" % (label, overflow_px(page)))

            # STEP3：住居費用（千円）→ 万円 ／ 所要資金（円）→ 万円
            set_date(page, "birth", era="昭和", y="55", m="1", d="1")
            page.locator("#toStep3").click()
            page.wait_for_selector("h2:has-text('STEP3')")
            fill_all(page)
            if product == "collateral":
                page.locator('select[name="collCount"]').select_option(label="1件")
                fill_all(page)
            field(page, "housingMonthly").fill("50")
            conv = page.locator('.conv[data-conv="housingMonthly"]').inner_text()
            check("5万円" in conv, "[%s] 住居費用（毎月）の換算表示がありません: %s" % (label, conv))
            field(page, "housingBonus").fill("50000")
            box = page.locator('.conv[data-conv="housingBonus"]')
            check("5,000万円" in box.inner_text(), "[%s] 50000千円の換算が5,000万円になっていません: %s" % (label, box.inner_text()))
            check("warn" in (box.get_attribute("class") or ""), "[%s] 桁ミスの換算が赤くなっていません" % label)
            field(page, "housingBonus").fill("0")
            if field(page, "cost").count():
                field(page, "cost").fill("15000000")
                conv = page.locator('.conv[data-conv="cost"]').inner_text()
                check("1,500万円" in conv, "[%s] 所要資金の換算表示がありません: %s" % (label, conv))
                field(page, "cost").fill("1500")
                conv = page.locator('.conv[data-conv="cost"]').inner_text()
                check("範囲外" in conv, "[%s] 所要資金の範囲外表示がありません: %s" % (label, conv))
                field(page, "cost").fill("15000000")
            check(overflow_px(page) == 0, "[%s] 換算表示で横はみ出し %spx" % (label, overflow_px(page)))
            check(not errors, "[%s] コンソール/ページエラー: %s" % (label, errors))
        finally:
            ctx.close()


def test_validation_fullwidth_autofix():
    """全角数字・ハイフンは入力時に半角数字へ直す（郵便番号・電話・日付の年）"""
    page, errors, ctx = new_page()
    try:
        page.locator('[data-product="home"]').click()
        consent_and_step2(page)
        fill_all(page)
        set_date(page, "birth", era="昭和", y="５５", m="１", d="１")
        set_tel(page, "telHome", "０３", "１２３４", "５６７８")
        set_tel(page, "telMobile", "０９０", "１２３４", "５６７８")
        check(page.locator('[data-date="birth"][data-i="y"]').input_value() == "55",
              "和暦の年の全角数字が半角になっていません")
        check(page.locator('[data-tel="telMobile"][data-i="0"]').input_value() == "090",
              "電話番号の全角数字が半角になっていません")
        page.locator("#toStep3").click()
        check(page.locator(".errmsg").count() == 0, "全角を直したのにエラーになりました: %s" % err_text(page))
        page.wait_for_selector("h2:has-text('STEP3')")
        fill_all(page)
        field(page, "zip").fill("１６０-００１４")
        check(field(page, "zip").input_value() == "1600014",
              "郵便番号の全角・ハイフンが直っていません: %s" % field(page, "zip").input_value())
        # 住居費用（千円）は数字以外を捨てる（「5万」→「5」）
        field(page, "housingMonthly").fill("5万")
        check(field(page, "housingMonthly").input_value() == "5",
              "住居費用の数字以外が残っています: %s" % field(page, "housingMonthly").input_value())
        page.locator("#toStep4").click()
        check(page.locator(".errmsg").count() == 0, "郵便番号を直したのにエラー: %s" % err_text(page))
        page.wait_for_selector("h2:has-text('STEP4')")
        check(not errors, "コンソール/ページエラー: %s" % errors)
    finally:
        ctx.close()


def test_validation_valid_boundaries_pass():
    """境界値の正常データは通す（厳しすぎないことの確認）"""
    page, errors, ctx = new_page()
    try:
        page.locator('[data-product="collateral"]').click()
        consent_and_step2(page)
        fill_all(page)
        set_date(page, "birth", era="昭和", y="64", m="1", d="1")
        set_tel(page, "telHome", "03", "1234", "5678")
        set_tel(page, "telMobile", "070", "1234", "5678")
        page.locator("#toStep3").click()
        page.wait_for_selector("h2:has-text('STEP3')")
        fill_all(page)
        page.locator('select[name="collCount"]').select_option(label="1件")
        fill_all(page)
        set_date(page, "joinDate", era="平成", y="31", m="4", d="30")
        field(page, "housingMonthly").fill("9999")
        field(page, "cost").fill("99999999")
        page.locator("#toStep4").click()
        check(page.locator(".errmsg").count() == 0, "正常データがエラーになりました: %s" % err_text(page))
        page.wait_for_selector("h2:has-text('STEP4')")
        check(not errors, "コンソール/ページエラー: %s" % errors)
    finally:
        ctx.close()


# ================================================================ ランナー

TESTS = [
    test_files_exist,
    test_no_secrets_in_frontend,
    test_guide_rules_present,
    test_estimate_files_and_links,
    test_six_files_exist_and_http200,
    test_index_flow_and_fund_links,
    test_flow_page_mobile,
    test_flow_page_desktop,
    test_frontend_loads_without_errors,
    test_config_js_is_loadable,
    test_gas_syntax_and_unit_tests,
    test_gas_message_format,
    test_gas_validate_rejects,
    test_gas_dopost_posts_to_channel,
    test_gas_dopost_rejects_and_key,
    test_gas_doget_health,
    test_e2e_collateral,
    test_e2e_free,
    test_e2e_home,
    test_double_submit_guard,
    test_send_failure_then_retry,
    test_api_not_configured,
    test_validation_helpers,
    test_validation_matrix,
    test_validation_multi_error_summary,
    test_validation_live_conversions,
    test_validation_fullwidth_autofix,
    test_validation_valid_boundaries_pass,
]


def main():
    passed, failed = 0, []
    t0 = time.time()
    for i, fn in enumerate(TESTS, 1):
        name = fn.__name__
        ts = time.time()
        try:
            fn()
            passed += 1
            print("PASS %2d. %-42s (%4.1fs)" % (i, name, time.time() - ts))
        except Exception as exc:
            failed.append((name, exc))
            print("FAIL %2d. %-42s (%4.1fs)" % (i, name, time.time() - ts))
            print("      " + str(exc).replace("\n", "\n      "))
            if os.environ.get("VERBOSE"):
                traceback.print_exc()
    total = len(TESTS)
    print("\n" + "=" * 64)
    print("結果: %d / %d PASS   FAIL %d件   実行 %.1fs" % (passed, total, len(failed), time.time() - t0))
    if STATE.get("gas_summary"):
        g = STATE["gas_summary"]
        print("GAS単体テスト(runAllTests): %d / %d passed" % (g["passed"], g["total"]))
    print("=" * 64)
    if failed:
        print("失敗:")
        for name, exc in failed:
            print("  - %s: %s" % (name, exc))
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())
