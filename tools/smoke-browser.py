"""Browser smoke test against an already served development or production build.

Run: BI_URL=http://127.0.0.1:4173/BackroomsInfinity/ python tools/smoke-browser.py
Optional BI_CHROMIUM points to a locally provisioned Chromium executable.
"""
import json
import os
from playwright.sync_api import sync_playwright


def main():
    address = os.getenv("BI_URL", "http://127.0.0.1:5173/")
    with sync_playwright() as runtime:
        launch = dict(headless=True, args=[
            "--no-sandbox", "--disable-dev-shm-usage", "--use-gl=angle",
            "--use-angle=swiftshader", "--enable-unsafe-swiftshader",
        ])
        if binary := os.getenv("BI_CHROMIUM"):
            launch["executable_path"] = binary
        browser = runtime.chromium.launch(**launch)
        context = browser.new_context(viewport={"width": 1000, "height": 650})
        page = context.new_page()
        page.set_default_timeout(12000)
        problems = []
        page.on("pageerror", lambda exc: problems.append(str(exc)))
        page.goto(address + ("&" if "?" in address else "?") + "webgl=1", wait_until="domcontentloaded")
        def button(name):
            return page.get_by_role("button", name=name, exact=True)

        def open_saves():
            page.locator("#ui[data-overlay]").wait_for()
            intro = button("Продолжить в браузере")
            if intro.is_visible():
                intro.click()
            page.get_by_text("Играть", exact=True).click()
            button("Одиночная игра").click()

        open_saves()
        button("Новое сохранение").click()
        page.get_by_placeholder("Имя сохранения").fill("Тест архива")
        button("Начать исследование").click()
        page.locator('#ui[data-overlay="hud"]').wait_for(timeout=40000)
        assert page.locator("html").get_attribute("data-renderer") == "WebGL 2"
        assert "УР. 00" in page.locator(".bi-location").inner_text()
        page.locator("canvas").focus()
        page.keyboard.down("w")
        page.wait_for_timeout(950)
        page.keyboard.up("w")
        page.keyboard.press("Tab")
        assert page.locator(".bi-slot-grid .bi-slot").count() == 20
        page.keyboard.press("Escape")
        if page.locator("#ui").get_attribute("data-overlay") != "hud":
            page.get_by_text("Продолжить", exact=True).last.click()
        page.get_by_role("button", name="Пауза", exact=True).click()
        button("Сохранить").click()
        page.get_by_text("Запись сохранена", exact=True).wait_for()
        saved = page.evaluate("""() => Object.entries(localStorage)
            .map(([k,v])=>{try{return JSON.parse(v)}catch{return null}})
            .filter(x=>x?.name==='Тест архива' && x.position && Number.isFinite(x.position.z))
            .sort((a,b)=>b.updatedAt-a.updatedAt)[0]""")
        assert saved and saved["playSeconds"] > 0
        backup = context.storage_state()
        context.close()
        context = browser.new_context(viewport={"width": 1000, "height": 650}, storage_state=backup)
        page = context.new_page()
        page.set_default_timeout(12000)
        page.on("pageerror", lambda exc: problems.append(str(exc)))
        page.goto(address + ("&" if "?" in address else "?") + "webgl=1", wait_until="commit")
        open_saves()
        page.get_by_text("Тест архива", exact=True).click()
        page.locator('#ui[data-overlay="hud"]').wait_for(timeout=40000)
        assert "УР. 00" in page.locator(".bi-location").inner_text()

        context.close()
        mobile = browser.new_page(viewport={"width": 390, "height": 844}, has_touch=True, is_mobile=True)
        mobile.on("pageerror", lambda exc: problems.append(str(exc)))
        mobile.goto(address + ("&" if "?" in address else "?") + "webgl=1", wait_until="domcontentloaded")
        mobile.locator("#ui[data-overlay]").wait_for()
        intro = mobile.get_by_role("button", name="Продолжить в браузере", exact=True)
        if intro.is_visible():
            intro.click()
        mobile.get_by_text("Играть", exact=True).click()
        mobile.get_by_role("button", name="Одиночная игра", exact=True).click()
        mobile.get_by_role("button", name="Новое сохранение", exact=True).click()
        mobile.get_by_placeholder("Имя сохранения").fill("Мобильная запись")
        mobile.locator(".bi-panel select").select_option("7")
        mobile.get_by_role("button", name="Начать исследование", exact=True).click()
        mobile.locator('#ui[data-overlay="hud"]').wait_for(timeout=40000)
        assert mobile.locator("html").get_attribute("data-level") == "7"
        assert mobile.locator(".bi-touch-actions button").first.is_visible()
        assert not problems, problems
        print(json.dumps({"renderer":"WebGL 2","desktop":"movement, inventory, save and reload",
                          "mobile":"390x844, Level 7 and touch controls","errors":problems}, ensure_ascii=False))
        browser.close()


if __name__ == "__main__":
    main()
