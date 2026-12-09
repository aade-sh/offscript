import base64
import hashlib
import hmac
import importlib.util
import io
import json
import unittest
import zipfile
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest import mock

EXTENSION = Path(__file__).resolve().parent.parent
spec = importlib.util.spec_from_file_location("sign", EXTENSION / "sign.py")
sign = importlib.util.module_from_spec(spec)
spec.loader.exec_module(sign)


def unb64(text: str) -> bytes:
    return base64.urlsafe_b64decode(text + "=" * (-len(text) % 4))


class TokenTest(unittest.TestCase):
    def test_is_an_hs256_jwt_valid_for_60_seconds(self):
        header, body, signature = sign.token("user:1:2", "s3cret", now=1000).split(".")
        self.assertEqual(json.loads(unb64(header)), {"alg": "HS256", "typ": "JWT"})
        claims = json.loads(unb64(body))
        self.assertEqual((claims["iss"], claims["iat"], claims["exp"]), ("user:1:2", 1000, 1060))
        expected = hmac.new(b"s3cret", f"{header}.{body}".encode(), hashlib.sha256).digest()
        self.assertEqual(unb64(signature), expected)

    def test_every_token_has_its_own_id(self):
        first, second = (json.loads(unb64(sign.token("i", "s", 1).split(".")[1]))["jti"] for _ in range(2))
        self.assertNotEqual(first, second)


class PackageTest(unittest.TestCase):
    def test_holds_the_extension_without_tests_or_this_script(self):
        names = set(zipfile.ZipFile(io.BytesIO(sign.package())).namelist())
        self.assertLessEqual({"manifest.json", "background.js", "content.js", "parse.js", "options.html", "options.js"}, names)
        self.assertFalse({name for name in names if name.startswith("test/") or name.startswith(".")})
        self.assertNotIn("sign.py", names)
        self.assertNotIn("package.json", names)


class KeysTest(unittest.TestCase):
    def test_reads_quoted_values_and_skips_comments(self):
        with TemporaryDirectory() as folder:
            path = Path(folder) / "amo.env"
            path.write_text('# AMO\nAMO_JWT_ISSUER="user:1:2"\nexport AMO_JWT_SECRET=" abc  "\n')
            self.assertEqual(sign.read_keys(path), ("user:1:2", "abc"))

    def test_names_a_missing_value_without_showing_the_others(self):
        with TemporaryDirectory() as folder:
            path = Path(folder) / "amo.env"
            path.write_text("AMO_JWT_ISSUER=user:1:2\n")
            with self.assertRaises(sign.SignError) as caught:
                sign.read_keys(path)
        self.assertIn("AMO_JWT_SECRET", str(caught.exception))
        self.assertNotIn("user:1:2", str(caught.exception))


class FakeAmo(sign.Amo):
    """Answers like AMO: checks pass on the second look, the signature on the second look."""

    def __init__(self, valid=True, status="public"):
        super().__init__("issuer", "secret")
        self.calls = []
        self.looks = {"upload": 0, "version": 0}
        self.valid, self.status = valid, status

    def call(self, method, path, data=None, kind="application/json"):
        self.calls.append((method, path, kind.split(";")[0]))
        if path == "/addons/upload/":
            return json.dumps({"uuid": "u1"}).encode()
        if path.startswith("https://files"):
            return b"SIGNED"
        return json.dumps(self.answer(path)).encode()

    def answer(self, path):
        if path == "/addons/upload/u1/":
            self.looks["upload"] += 1
            messages = [{"type": "error", "message": "Bad manifest", "file": "manifest.json"}]
            return {"uuid": "u1", "processed": self.looks["upload"] > 1, "valid": self.valid,
                    "validation": {"messages": [] if self.valid else messages}}
        if "/versions/" in path:
            self.looks["version"] += 1
            status = self.status if self.looks["version"] > 1 else "unreviewed"
            return {"file": {"status": status, "url": "https://files.example/signed.xpi"}}
        return {}


class SignFlowTest(unittest.TestCase):
    def setUp(self):
        self.out = TemporaryDirectory()
        patcher = mock.patch.object(sign, "WAIT_SECONDS", 0)
        patcher.start()
        self.addCleanup(patcher.stop)
        self.addCleanup(self.out.cleanup)

    def test_uploads_submits_waits_and_saves_the_signed_file(self):
        amo = FakeAmo()
        with mock.patch("builtins.print"):
            target = sign.sign(amo, out_dir=Path(self.out.name))
        guid = json.loads((EXTENSION / "manifest.json").read_text())["browser_specific_settings"]["gecko"]["id"]
        self.assertEqual(amo.calls[0], ("POST", "/addons/upload/", "multipart/form-data"))
        self.assertIn(("PUT", f"/addons/addon/{guid}/", "application/json"), amo.calls)
        self.assertEqual(target.read_bytes(), b"SIGNED")

    def test_failed_checks_stop_before_submitting(self):
        amo = FakeAmo(valid=False)
        with mock.patch("builtins.print"), self.assertRaises(sign.SignError) as caught:
            sign.sign(amo, out_dir=Path(self.out.name))
        self.assertIn("error: Bad manifest (manifest.json)", str(caught.exception))
        self.assertFalse([call for call in amo.calls if call[0] == "PUT"])

    def test_a_refused_signature_is_an_error(self):
        with mock.patch("builtins.print"), self.assertRaises(sign.SignError) as caught:
            sign.sign(FakeAmo(status="disabled"), out_dir=Path(self.out.name))
        self.assertIn("disabled", str(caught.exception))


if __name__ == "__main__":
    unittest.main()
