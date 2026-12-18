#!/usr/bin/env python3
"""Capture reproducible level arrival stills in Chromium against the Vite dev server."""
from __future__ import annotations

import argparse
import json
import os
from pathlib import Path
from playwright.sync_api import sync_playwright


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--url", default="http://127.0.0.1:5173/")
    parser.add_argument("--out", type=Path, required=True)
    parser.add_argument("--levels", nargs="+", type=int, default=[0, 7, 9, 10, 11, 23, 27, 30])
    args = parser.parse_args()
    args.out.mkdir(parents=True, exist_ok=True)
    errors = []
    rows = []
    with sync_playwright() as runtime:
        settings = dict(
            headless=True,
            args=["--no-sandbox", "--disable-dev-shm-usage", "--use-gl=angle",
                  "--use-angle=swiftshader", "--enable-unsafe-swiftshader"],
        )
        if chromium := os.getenv("BI_CHROMIUM"):
            settings["executable_path"] = chromium
        browser = runtime.chromium.launch(**settings)
        page = browser.new_page(viewport={"width": 960, "height": 540})
        page.add_init_script("localStorage.setItem('bi:storage-intro','seen')")
        page.on("pageerror", lambda exc: errors.append(str(exc)))
        page.goto(args.url, wait_until="domcontentloaded")
        page.locator("#ui[data-overlay='home']").wait_for(timeout=15000)
        page.screenshot(path=args.out / "menu.jpg", type="jpeg", quality=86, timeout=30000)
        page.evaluate("""async () => {
          const base = document.baseURI;
          const {Stage} = await import(new URL('game/render/scene.js',base).href);
          const {loadLevel} = await import(new URL('game/levels/index.js',base).href);
          const {buildCollision,spawnHeading} = await import(new URL('game/core/physics.js',base).href);
          const stage = await Stage.create(document.getElementById('world'), {quality:'medium',forceWebGL:true});
          document.getElementById('ui').hidden = true;
          window.__visualQA = async id => {
            const level = await loadLevel(id,'medium');
            await stage.prepare(level);
            const origin = level.spawn;
            const objects = level.chunks.flatMap(c=>c.objects);
            const yaw = origin.yaw ?? spawnHeading(origin,buildCollision(objects));
            stage.frame({x:origin.x,y:origin.y+1.55,z:origin.z},yaw,0,{flashlight:level.flashlight});
            return {id,title:level.title,objects:objects.length,renderer:stage.backend,yaw};
          };
        }""")
        for idx in args.levels:
            value = page.evaluate("id => window.__visualQA(id)", idx)
            page.screenshot(path=args.out / f"level-{idx:02d}.jpg", type="jpeg", quality=86, timeout=30000)
            rows.append(value)
            print(value, flush=True)
        browser.close()
    (args.out / "review.json").write_text(json.dumps({"levels": rows, "errors": errors}, ensure_ascii=False, indent=2))
    if errors:
        raise SystemExit(errors)


if __name__ == "__main__":
    main()
