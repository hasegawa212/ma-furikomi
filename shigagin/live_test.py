#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""本番公開ページからの1回だけのテスト送信（実顧客情報は使わない）

公開URL: https://hasegawa212.github.io/ma-furikomi/shigagin/
送信先: Slack #21_住宅ローン審査報告（C01AT4FQ4SQP ではなく C0AT4FQ4SQP）

ダミーデータ: 担当=テスト / 案件名=テスト 太郎／テスト物件 / 氏名=テスト 太郎
"""
import os
import sys
import time

URL = "https://hasegawa212.github.io/ma-furikomi/shigagin/"

EXE = os.path.expanduser(
    "~/.cache/ms-playwright/chromium_headless_shell-1255/chrome-headless-shell-linux64/chrome-headless-shell"
)
ENV = dict(os.environ, LD_LIBRARY_PATH="/workspace/work/chromedeps/root/usr/lib/x86_64-linux-gnu")

VALUES = {
    "staff": "テスト",
    "caseName": "テスト 太郎／テスト物件",
    "caseMemo": "公開テスト送信（実顧客情報なし）",
    "branchNo": "123", "branchName": "本店", "accountNo": "1234567",
    "sei": "テスト", "mei": "太郎", "kanaSei": "テスト", "kanaMei": "タロウ",
    "telHome": "03-1234-5678", "telMobile": "090-1234-5678",
    "zip": "1600014", "pref": "東京都", "city": "新宿区", "banchi": "内藤町1-30",
    "building": "テストマンション101",
    "liveY": "3", "liveM": "0", "dependents": "1", "children": "0",
    "amount": "300", "termY": "10", "cost": "3000000",
    "corpName": "株式会社テスト", "corpKana": "カブシキガイシャテスト",
    "corpPref": "東京都", "corpCity": "新宿区", "corpBanchi": "内藤町1-30",
    "corpBuilding": "テストビル", "corpTel": "03-1111-2222",
    "employees": "10", "income": "500", "tokutei": "123456",
    "housingMonthly": "0", "housingBonus": "0", "licenseNo": "123456789012",
    "c1ownerSei": "テスト", "c1ownerMei": "花子", "c1relation": "配偶者",
    "c1zip": "1600014", "c1pref": "東京都", "c1city": "新宿区", "c1banchi": "内藤町1-30",
    "c1building": "テストマンション101",
    "c2ownerSei": "テスト", "c2ownerMei": "花子", "c2relation": "本人",
    "c2zip": "1600014", "c2pref": "東京都", "c2city": "新宿区", "c2banchi": "内藤町1-30",
    "c2building": "テストマンション101",
}


def fill_all(page):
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
            el.fill(str(VALUES.get(name, "テスト")))
        except Exception:
            continue
    for i in range(page.locator("[data-tel]").count()):
        try:
            el = page.locator("[data-tel]").nth(i)
            n = el.get_attribute("data-tel")
            idx = el.get_attribute("data-i")
            parts = {"0": "03", "1": "1111", "2": "2222"} if n == "corpTel" else (
                {"0": "090", "1": "1234", "2": "5678"} if n == "telMobile" else {"0": "03", "1": "1234", "2": "5678"})
            el.fill(parts.get(idx, "1"))
        except Exception:
            continue
    for i in range(page.locator("[data-date]").count()):
        try:
            el = page.locator("[data-date]").nth(i)
            idx = el.get_attribute("data-i")
            if idx == "era":
                el.select_option(label="昭和")
            else:
                el.fill({"y": "55", "m": "1", "d": "1"}.get(idx, "1"))
        except Exception:
            continue
    radios = page.locator("input[type=radio]:visible")
    seen = set()
    for i in range(radios.count()):
        try:
            el = radios.nth(i)
            n = el.get_attribute("name")
            if not n or n in seen:
                continue
            seen.add(n)
            el.check()
        except Exception:
            continue
    for i in range(page.locator("select:visible").count()):
        try:
            el = page.locator("select:visible").nth(i)
            if el.get_attribute("data-date") is not None:
                continue
            if el.locator("option").count() > 1:
                el.select_option(index=1)
        except Exception:
            continue


def main():
    from playwright.sync_api import sync_playwright

    out = {}
    with sync_playwright() as pw:
        browser = pw.chromium.launch(executable_path=EXE, env=ENV,
                                     args=["--no-sandbox", "--disable-setuid-sandbox"])
        ctx = browser.new_context(viewport={"width": 390, "height": 844})
        page = ctx.new_page()
        errors = []
        page.on("pageerror", lambda e: errors.append("pageerror: " + str(e)))
        page.on("console", lambda m: errors.append("console.error: " + m.text) if m.type == "error" else None)

        page.goto(URL + "?t=%d" % int(time.time()), wait_until="load")
        out["title"] = page.title()
        out["api"] = page.evaluate("() => apiEndpoint()")
        out["guide_visible"] = page.locator("#guide").first.is_visible()
        out["estimate_box"] = page.locator("#estimateFiles").first.is_visible()

        # リフォームローンで通す
        page.locator('[data-product="home"]').click()
        for k in ("attention", "privacy", "vendor"):
            page.locator('[data-consent="%s"]' % k).click()
            page.locator("#modalOk").click()
        page.locator("#toStep2").click()
        page.wait_for_selector("h2:has-text('STEP2')")

        fill_all(page)
        page.locator("#toStep3").click()
        if page.locator(".errmsg").count():
            out["err_step2"] = page.locator(".errmsg").first.inner_text()
            fill_all(page)
            page.locator("#toStep3").click()
        page.wait_for_selector("h2:has-text('STEP3')")

        fill_all(page)
        page.locator("#toStep4").click()
        if page.locator(".errmsg").count():
            out["err_step3"] = page.locator(".errmsg").first.inner_text()
            fill_all(page)
            page.locator("#toStep4").click()
        page.wait_for_selector("h2:has-text('STEP4')")

        confirm = page.locator(".confirm").inner_text()
        out["staff_in_confirm"] = "テスト" in confirm
        out["case_in_confirm"] = "テスト 太郎／テスト物件" in confirm
        out["notes_not_in_confirm"] = "見積書作成の注意点" not in confirm
        page.screenshot(path="/workspace/browser/shigagin_live_step4.png", full_page=True)

        btn = page.locator("#sendSlack")
        out["send_enabled"] = btn.first.is_enabled()
        btn.first.click()
        page.wait_for_selector("h2:has-text('STEP5')", timeout=60000)
        out["send_state"] = page.locator("#sendState").inner_text() if page.locator("#sendState").count() else ""
        done = page.locator("#screen").inner_text()
        out["step5_has_sent"] = "送信しました" in done
        out["step5_snippet"] = done[:400]
        out["overflow_px"] = page.evaluate("""() => { const d=document.documentElement,b=document.body;
            return Math.max(d.scrollWidth,b.scrollWidth)-d.clientWidth; }""")
        page.screenshot(path="/workspace/browser/shigagin_live_step5.png", full_page=True)
        out["errors"] = errors
        ctx.close()
        browser.close()

    for k, v in out.items():
        print("%s: %s" % (k, v))
    return 0


if __name__ == "__main__":
    sys.exit(main())
