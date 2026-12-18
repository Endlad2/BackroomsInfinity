#!/usr/bin/env python3
"""Stage only actual native output; fail instead of uploading an empty archive."""
import hashlib
from pathlib import Path
import shutil
import sys
import zipfile


def digest(path):
    with path.open('rb') as stream:
        return hashlib.file_digest(stream, "sha256").hexdigest()


def stage(root, mode, label, dest):
    if mode == "desktop":
        bundle = root / 'src-tauri/target/release/bundle'
        for p in sorted(bundle.rglob("*")):
            if p.is_file() and p.suffix.lower() in (".deb", ".dmg", ".exe"):
                shutil.copy2(p, dest / p.name)
    elif mode == "android":
        build = root / 'src-tauri/gen/android/app/build/outputs/apk'
        for p in sorted(build.rglob("*.apk")):
            stem = p.parent.name + "-" + p.name
            shutil.copy2(p, dest / stem)
    elif mode == "ios":
        products = root / 'src-tauri/gen/apple/build/arm64-sim'
        apps = sorted(products.glob("*.app"))
        if len(apps) != 1:
            raise ValueError(f"Expected one simulator app, found {len(apps)}")
        app = apps[0]
        if sys.platform == 'darwin':
            import subprocess
            subprocess.run(['ditto','-c','-k','--sequesterRsrc','--keepParent',str(app),str(dest / f'{label}.zip')], check=True)
        else:
            with zipfile.ZipFile(dest / f"{label}.zip", "w", zipfile.ZIP_DEFLATED) as archive:
                for p in sorted(app.rglob("*")):
                    if p.is_file():
                        archive.write(p, p.relative_to(app.parent))
    else:
        raise ValueError("Unknown platform")


if __name__ == "__main__":
    root = Path(__file__).resolve().parent
    mode, label = sys.argv[1:3]
    destination = root.parent / "native-artifacts"
    destination.mkdir(exist_ok=True)
    stage(root, mode, label, destination)
    outputs = [p for p in sorted(destination.iterdir()) if p.is_file() and p.name != "SHA256SUMS"]
    if not outputs:
        raise SystemExit(f"No {label} artifacts found.")
    (destination / "SHA256SUMS").write_text(
        "".join(f"{digest(p)}  {p.name}\n" for p in outputs), encoding="utf-8"
    )
    for p in outputs:
        print(f"{p.name}: {p.stat().st_size} bytes")
