"""Submit a public (listed) version of the extension to Mozilla's add-on site.

    python3 extension/release.py            # checks the listing and shows it; sends nothing
    python3 extension/release.py --submit   # uploads, and submits it for Mozilla's review

The listing comes from docs/store/: listing.json (name, summary, categories, license,
links, release notes, screenshots with captions), description.txt, and PRIVACY.md.

The first submission creates the public add-on (the ID in manifest.json) with its listing,
privacy policy, and screenshots. Later submissions add a new version with the release
notes; edit the listing itself on the add-on site. Mozilla reviews public versions; once
approved, the add-on is on addons.mozilla.org. Raise "version" in manifest.json first, as
for sign.py.
"""

from __future__ import annotations

import json
import sys
import time
from pathlib import Path

from sign import HERE, Amo, SignError, multipart, package, read_keys, upload

STORE = HERE.parent / "docs" / "store"
SITE = "https://addons.mozilla.org"
# Mozilla resizes each screenshot after the upload and then saves it again, which wipes a
# caption set too soon. So captions are set after all uploads and this pause.
SCREENSHOT_PAUSE = 20


def en(text: str) -> dict:
    return {"en-US": text}


def load_listing(store: Path = STORE) -> dict:
    listing = json.loads((store / "listing.json").read_text(encoding="utf-8"))
    listing["description"] = (store / listing["description_file"]).read_text(encoding="utf-8").strip()
    listing["privacy_policy"] = (store / listing["privacy_policy_file"]).read_text(encoding="utf-8").strip()
    for shot in listing["screenshots"]:
        if not (store / shot["file"]).is_file():
            raise SignError(f"Missing screenshot: {shot['file']}")
    return listing


def version_body(listing: dict, upload_uuid: str) -> dict:
    return {"upload": upload_uuid, "license": listing["license"], "release_notes": en(listing["release_notes"])}


def addon_body(listing: dict, upload_uuid: str) -> dict:
    """A new public add-on, with its first version."""
    return {
        "name": en(listing["name"]),
        "summary": en(listing["summary"]),
        "description": en(listing["description"]),
        "homepage": en(listing["homepage"]),
        "categories": listing["categories"],
        "version": version_body(listing, upload_uuid),
    }


def exists(amo: Amo, guid: str) -> bool:
    try:
        amo.json("GET", f"/addons/addon/{guid}/")
    except SignError as error:
        if "HTTP 404" in str(error):
            return False
        raise
    return True


def submit(amo: Amo, folder: Path = HERE, store: Path = STORE) -> str:
    """Upload and submit. Returns what was done, in words."""
    manifest = json.loads((folder / "manifest.json").read_text(encoding="utf-8"))
    guid, version = manifest["browser_specific_settings"]["gecko"]["id"], manifest["version"]
    listing = load_listing(store)
    checked = upload(amo, f"{guid}-{version}.xpi", package(folder), channel="listed")
    if exists(amo, guid):
        amo.json("POST", f"/addons/addon/{guid}/versions/", version_body(listing, checked["uuid"]))
        return f"Submitted version {version} for review."
    created = amo.json("PUT", f"/addons/addon/{guid}/", addon_body(listing, checked["uuid"]))
    add_extras(amo, guid, listing, store)
    return f"Created the public add-on {created.get('slug', guid)} with version {version}; it is waiting for review."


def add_extras(amo: Amo, guid: str, listing: dict, store: Path) -> None:
    """What the first submission cannot carry: support link, privacy policy, screenshots."""
    amo.json("PATCH", f"/addons/addon/{guid}/", {"support_url": en(listing["support_url"])})
    amo.json("PATCH", f"/addons/addon/{guid}/eula_policy/", {"privacy_policy": en(listing["privacy_policy"])})
    ids = [add_screenshot(amo, guid, store / shot["file"]) for shot in listing["screenshots"]]
    time.sleep(SCREENSHOT_PAUSE)
    for position, (preview, shot) in enumerate(zip(ids, listing["screenshots"])):
        amo.json("PATCH", f"/addons/addon/{guid}/previews/{preview}/", {"caption": en(shot["caption"]), "position": position})


def add_screenshot(amo: Amo, guid: str, path: Path) -> int:
    body, kind = multipart({}, path.name, path.read_bytes(), field="image", kind="image/png")
    return json.loads(amo.call("POST", f"/addons/addon/{guid}/previews/", body, kind))["id"]


def preview(folder: Path = HERE, store: Path = STORE) -> str:
    """What --submit would send, in words."""
    manifest = json.loads((folder / "manifest.json").read_text(encoding="utf-8"))
    listing = load_listing(store)
    lines = [
        f"Add-on: {manifest['browser_specific_settings']['gecko']['id']} version {manifest['version']} (listed)",
        f"Name: {listing['name']}",
        f"Summary ({len(listing['summary'])} characters): {listing['summary']}",
        f"Categories: {', '.join(listing['categories']['firefox'])}; license: {listing['license']}",
        f"Homepage: {listing['homepage']}; support: {listing['support_url']}",
        f"Description: {len(listing['description'])} characters; privacy policy: {len(listing['privacy_policy'])} characters",
        *[f"Screenshot {i + 1}: {shot['file']}: {shot['caption']}" for i, shot in enumerate(listing["screenshots"])],
        f"Release notes: {listing['release_notes']}",
    ]
    return "\n".join(lines)


def main(argv: list[str] | None = None) -> int:
    args = sys.argv[1:] if argv is None else argv
    try:
        if "--submit" not in args:
            print(preview())
            print("\nNothing was sent. To submit this for Mozilla's review: python3 extension/release.py --submit")
            return 0
        print(submit(Amo(*read_keys())))
    except (SignError, OSError, KeyError, ValueError) as error:
        print(f"Could not submit: {error}")
        return 1
    print(f"Follow it at {SITE}/developers/addons")
    return 0


if __name__ == "__main__":
    sys.exit(main())
