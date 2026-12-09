"""Sign the Firefox extension as an unlisted (private) add-on on addons.mozilla.org.

    uv run python extension/sign.py

It needs data/amo.env with AMO_JWT_ISSUER and AMO_JWT_SECRET, your AMO API key from
https://addons.mozilla.org/developers/addon/api/key/. It never prints them.

Steps: pack this folder into an .xpi (without the tests and the Python scripts), upload it,
wait for Mozilla's automatic checks, submit it as a version, wait for the signature,
and save the signed file in out/. Each signing needs a higher "version" in
manifest.json. Unlisted add-ons do not appear on the add-on site.
"""

from __future__ import annotations

import base64
import hashlib
import hmac
import io
import json
import re
import secrets
import sys
import time
import uuid
import zipfile
from collections.abc import Callable
from pathlib import Path
from urllib.error import HTTPError
from urllib.request import Request, urlopen

HERE = Path(__file__).resolve().parent
ROOT = HERE.parent
KEY_FILE = ROOT / "data" / "amo.env"
OUT_DIR = ROOT / "out"
API = "https://addons.mozilla.org/api/v5"
KEY_NAMES = ("AMO_JWT_ISSUER", "AMO_JWT_SECRET")
LEFT_OUT = {"test", "package.json", "node_modules", "__pycache__"}
LEFT_OUT_SUFFIXES = {".xpi", ".zip", ".py"}  # packages, and the build and signing scripts
WAIT_SECONDS = 10
MAX_WAITS = 90  # 15 minutes
USER_AGENT = "offscript-sign/0.1"


class SignError(Exception):
    pass


def parse_env(text: str) -> dict[str, str]:
    """NAME=value lines. Comments, blank lines, quotes, and "export" are allowed."""
    values: dict[str, str] = {}
    for line in text.splitlines():
        name, sep, value = line.partition("=")
        name = name.strip().removeprefix("export ").strip()
        if sep and name and not name.startswith("#"):
            values[name] = value.strip().strip("\"'").strip()  # pasted values often carry spaces
    return values


def read_keys(path: Path = KEY_FILE) -> tuple[str, str]:
    """The issuer and secret from a dotenv file."""
    values = parse_env(path.read_text(encoding="utf-8"))
    missing = [name for name in KEY_NAMES if not values.get(name)]
    if missing:
        raise SignError(f"Missing in {path.name}: {', '.join(missing)}")
    return values[KEY_NAMES[0]], values[KEY_NAMES[1]]


def _b64(data: bytes) -> str:
    return base64.urlsafe_b64encode(data).rstrip(b"=").decode()


def token(issuer: str, secret: str, now: float | None = None) -> str:
    """A JWT for one request: HMAC-SHA256, valid for 60 seconds."""
    issued = int(time.time() if now is None else now)
    header = _b64(json.dumps({"alg": "HS256", "typ": "JWT"}).encode())
    claims = {"iss": issuer, "jti": secrets.token_hex(16), "iat": issued, "exp": issued + 60}
    body = _b64(json.dumps(claims).encode())
    signature = hmac.new(secret.encode(), f"{header}.{body}".encode(), hashlib.sha256).digest()
    return f"{header}.{body}.{_b64(signature)}"


def package(folder: Path = HERE) -> bytes:
    """The extension as an .xpi (a zip), with only what Firefox needs."""
    buffer = io.BytesIO()
    with zipfile.ZipFile(buffer, "w", zipfile.ZIP_DEFLATED) as archive:
        for path in sorted(folder.rglob("*")):
            relative = path.relative_to(folder)
            if path.is_file() and _included(relative):
                archive.write(path, relative.as_posix())
    return buffer.getvalue()


def _included(relative: Path) -> bool:
    hidden = any(part in LEFT_OUT or part.startswith(".") for part in relative.parts)
    return not hidden and relative.suffix not in LEFT_OUT_SUFFIXES


def multipart(
    fields: dict[str, str], filename: str, content: bytes, field: str = "upload", kind: str = "application/x-xpinstall"
) -> tuple[bytes, str]:
    """A form with text fields and one file (named "upload" unless `field` says otherwise)."""
    boundary = uuid.uuid4().hex
    parts = [
        f'--{boundary}\r\nContent-Disposition: form-data; name="{name}"\r\n\r\n{value}\r\n'.encode()
        for name, value in fields.items()
    ]
    parts.append(
        f'--{boundary}\r\nContent-Disposition: form-data; name="{field}"; filename="{filename}"\r\n'
        f"Content-Type: {kind}\r\n\r\n".encode() + content + b"\r\n"
    )
    parts.append(f"--{boundary}--\r\n".encode())
    return b"".join(parts), f"multipart/form-data; boundary={boundary}"


class Amo:
    """The AMO API, with a fresh token on every request."""

    def __init__(self, issuer: str, secret: str, api: str = API) -> None:
        self._keys = (issuer, secret)
        self._api = api

    def call(self, method: str, path: str, data: bytes | None = None, kind: str = "application/json") -> bytes:
        url = path if path.startswith("https://") else self._api + path
        headers = {"Authorization": f"JWT {token(*self._keys)}", "User-Agent": USER_AGENT, "Content-Type": kind}
        try:
            with urlopen(Request(url, data=data, method=method, headers=headers), timeout=120) as response:
                return response.read()
        except HTTPError as error:
            detail = error.read().decode(errors="replace")[:2000]
            raise SignError(f"{method} {path}: HTTP {error.code}: {detail}") from None

    def json(self, method: str, path: str, payload: dict | None = None) -> dict:
        data = None if payload is None else json.dumps(payload).encode()
        return json.loads(self.call(method, path, data) or b"{}")


def slug(name: str) -> str:
    """ "Offscript for YouTube" becomes "offscript-for-youtube"."""
    return re.sub(r"[^a-z0-9]+", "-", name.lower()).strip("-")


def wait_for(fetch: Callable[[], dict], done: Callable[[dict], bool], what: str) -> dict:
    for _ in range(MAX_WAITS):
        result = fetch()
        if done(result):
            return result
        time.sleep(WAIT_SECONDS)
    raise SignError(f"Gave up waiting for {what} after {MAX_WAITS * WAIT_SECONDS // 60} minutes.")


def problems(validation: dict) -> str:
    """Errors and warnings from Mozilla's checks, one per line."""
    lines = [
        f"  {message['type']}: {message['message']}" + (f" ({message['file']})" if message.get("file") else "")
        for message in validation.get("messages", [])
        if message.get("type") in ("error", "warning")
    ]
    return "\n".join(lines) or "  (no details)"


def upload(amo: Amo, name: str, xpi: bytes, channel: str = "unlisted") -> dict:
    """Upload the .xpi and wait for Mozilla's automatic checks. channel: "unlisted" or "listed"."""
    body, kind = multipart({"channel": channel}, name, xpi)
    uuid_ = json.loads(amo.call("POST", "/addons/upload/", body, kind))["uuid"]
    print("Uploaded. Waiting for Mozilla's checks...")
    result = wait_for(lambda: amo.json("GET", f"/addons/upload/{uuid_}/"), lambda u: u["processed"], "the checks")
    if not result["valid"]:
        raise SignError("Mozilla's checks failed:\n" + problems(result["validation"]))
    return result


def sign(amo: Amo, folder: Path = HERE, out_dir: Path = OUT_DIR) -> Path:
    manifest = json.loads((folder / "manifest.json").read_text(encoding="utf-8"))
    guid = manifest["browser_specific_settings"]["gecko"]["id"]
    version = manifest["version"]
    print(f"Signing {manifest['name']} {version} as an unlisted add-on...")
    checked = upload(amo, f"{guid}-{version}.xpi", package(folder))
    # Creates the add-on the first time, and a new version after that.
    amo.json("PUT", f"/addons/addon/{guid}/", {"version": {"upload": checked["uuid"]}})
    print("Submitted. Waiting for the signature...")
    detail = wait_for(
        lambda: amo.json("GET", f"/addons/addon/{guid}/versions/v{version}/"),
        lambda v: v["file"]["status"] != "unreviewed",
        "the signature",
    )
    if detail["file"]["status"] != "public":
        raise SignError(f"Mozilla did not sign it (status: {detail['file']['status']}).")
    out_dir.mkdir(parents=True, exist_ok=True)
    target = out_dir / f"{slug(manifest['name'])}-{version}.xpi"
    target.write_bytes(amo.call("GET", detail["file"]["url"]))
    return target


def main() -> int:
    try:
        target = sign(Amo(*read_keys()))
    except (SignError, OSError, KeyError, ValueError) as error:
        print(f"Could not sign: {error}")
        return 1
    print(f"Signed: {target}")
    print("Install it: about:addons → gear menu → Install Add-on From File…, then pick that file.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
