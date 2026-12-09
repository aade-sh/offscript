"""Build the Chrome version of the extension from the same source folder.

    python3 extension/chrome.py

It writes out/chrome/, which Chrome loads with "Load unpacked" on chrome://extensions
(with Developer mode on), and out/offscript-for-youtube-chrome-<version>.zip, the file the
Chrome Web Store takes. Nothing is uploaded.

manifest.json is written for Firefox. The Chrome copy differs in four ways:
- the background script runs as a service worker (a module);
- the icons are PNG files from icons/, because Chrome cannot show SVG icons;
- Firefox's own settings (browser_specific_settings) are left out;
- it asks for "unlimitedStorage": Chrome limits extension storage to 10 MB without it,
  and the saved videos grow over time. (Firefox has no such limit, and there the
  permission would add a prompt.)

The PNG icons come from icon.svg. After the SVG changes, make them again (ImageMagick):

    for s in 16 32 48 128; magick -background none -density (math $s x 12) extension/icon.svg -resize {$s}x$s -depth 8 -strip extension/icons/icon-$s.png; end
"""

from __future__ import annotations

import json
import shutil
import sys
import zipfile
from pathlib import Path

from sign import _included, slug

HERE = Path(__file__).resolve().parent
OUT_DIR = HERE.parent / "out"
ICON_SIZES = ("16", "32", "48", "128")
MIN_CHROME = "120"  # module service workers, color-mix() and mask-image in CSS, AbortSignal.timeout


def icons(sizes=ICON_SIZES) -> dict[str, str]:
    return {size: f"icons/icon-{size}.png" for size in sizes}


def chrome_manifest(manifest: dict) -> dict:
    """The Chrome manifest, made from the Firefox one."""
    chrome = {key: value for key, value in manifest.items() if key != "browser_specific_settings"}
    chrome["background"] = {"service_worker": manifest["background"]["scripts"][0], "type": "module"}
    chrome["permissions"] = [*manifest.get("permissions", []), "unlimitedStorage"]
    chrome["icons"] = icons()
    chrome["action"] = {**manifest.get("action", {}), "default_icon": icons(("16", "32"))}
    chrome["minimum_chrome_version"] = MIN_CHROME
    return chrome


def build(folder: Path = HERE, out_dir: Path = OUT_DIR) -> tuple[Path, Path]:
    """Write the unpacked folder and the zip. Returns both paths."""
    manifest = json.loads((folder / "manifest.json").read_text(encoding="utf-8"))
    target = out_dir / "chrome"
    shutil.rmtree(target, ignore_errors=True)
    copy_files(folder, target)
    (target / "manifest.json").write_text(json.dumps(chrome_manifest(manifest), indent=2) + "\n", encoding="utf-8")
    archive = out_dir / f"{slug(manifest['name'])}-chrome-{manifest['version']}.zip"
    zip_folder(target, archive)
    return target, archive


def copy_files(folder: Path, target: Path) -> None:
    """Everything the extension needs, as for Firefox, except its manifest."""
    for path in sorted(folder.rglob("*")):
        relative = path.relative_to(folder)
        if path.is_file() and _included(relative) and relative.name != "manifest.json":
            (target / relative).parent.mkdir(parents=True, exist_ok=True)
            shutil.copy2(path, target / relative)


def zip_folder(folder: Path, archive: Path) -> None:
    with zipfile.ZipFile(archive, "w", zipfile.ZIP_DEFLATED) as zipped:
        for path in sorted(folder.rglob("*")):
            if path.is_file():
                zipped.write(path, path.relative_to(folder).as_posix())


def main() -> int:
    folder, archive = build()
    print(f"Chrome version: {folder}")
    print("Load it: chrome://extensions → turn on Developer mode → Load unpacked → pick that folder.")
    print(f"For the Chrome Web Store: {archive}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
