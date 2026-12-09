import importlib.util
import json
import sys
import unittest
from contextlib import redirect_stdout
from io import StringIO
from pathlib import Path
from unittest import mock

EXTENSION = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(EXTENSION))  # release.py uses sign.py
import sign  # noqa: E402

spec = importlib.util.spec_from_file_location("release", EXTENSION / "release.py")
release = importlib.util.module_from_spec(spec)
spec.loader.exec_module(release)
release.SCREENSHOT_PAUSE = 0  # no waiting in tests


class FakeAmo:
    """Records each request, and answers like the add-on site."""

    def __init__(self, existing=False):
        self.calls = []
        self.existing = existing

    def call(self, method, path, data=None, kind="application/json"):
        self.calls.append((method, path, kind.split(";")[0]))
        if path == "/addons/upload/":
            return json.dumps({"uuid": "u1"}).encode()
        if path.endswith("/previews/"):
            return json.dumps({"id": len(self.calls)}).encode()
        return b"{}"

    def json(self, method, path, payload=None):
        self.calls.append((method, path, payload))
        if path.startswith("/addons/upload/"):
            return {"uuid": "u1", "processed": True, "valid": True}
        if method == "GET" and not self.existing:
            raise sign.SignError(f"GET {path}: HTTP 404: not found")
        return {"slug": "offscript-for-youtube"}


class ReleaseTest(unittest.TestCase):
    def test_the_listing_is_complete(self):
        listing = release.load_listing()
        self.assertLessEqual(len(listing["summary"]), 132, "the summary also serves as Chrome's short description")
        self.assertIn("not affiliated", listing["description"])
        self.assertIn("Nothing to the developer", listing["privacy_policy"])
        self.assertEqual(listing["license"], "MIT")
        self.assertEqual(len(listing["screenshots"]), 4)

    def test_without_submit_nothing_is_sent(self):
        with redirect_stdout(StringIO()) as out:
            self.assertEqual(release.main([]), 0)
        self.assertIn("Nothing was sent", out.getvalue())
        self.assertIn("offscript@aade.sh", out.getvalue())

    def test_the_first_submission_creates_the_listed_add_on_with_its_listing(self):
        amo = FakeAmo()
        with redirect_stdout(StringIO()):
            result = release.submit(amo)
        self.assertIn("Created the public add-on", result)
        self.assertEqual(amo.calls[0][:2], ("POST", "/addons/upload/"))
        put = next(call for call in amo.calls if call[0] == "PUT")
        body = put[2]
        self.assertEqual(body["categories"], {"firefox": ["photos-music-videos", "feeds-news-blogging"]})
        self.assertEqual(body["version"]["license"], "MIT")
        self.assertEqual(body["version"]["upload"], "u1")
        self.assertEqual(body["name"], {"en-US": "Offscript for YouTube"})
        paths = [call[1] for call in amo.calls]
        self.assertIn("/addons/addon/offscript@aade.sh/eula_policy/", paths)
        previews = [call for call in amo.calls if call[1].endswith("/previews/")]
        self.assertEqual([call[2] for call in previews], ["multipart/form-data"] * 4)
        patches = [call for call in amo.calls if "/previews/" in call[1] and call[0] == "PATCH"]
        self.assertEqual([call[2]["position"] for call in patches], [0, 1, 2, 3])
        last_upload = max(i for i, call in enumerate(amo.calls) if call[1].endswith("/previews/"))
        first_caption = min(i for i, call in enumerate(amo.calls) if "/previews/" in call[1] and call[0] == "PATCH")
        self.assertLess(last_upload, first_caption, "captions come after all uploads, so Mozilla's resizing cannot wipe them")

    def test_the_upload_is_listed(self):
        with mock.patch.object(sign, "multipart", wraps=sign.multipart) as form, redirect_stdout(StringIO()):
            release.submit(FakeAmo(existing=True))
        self.assertEqual(form.call_args_list[0].args[0], {"channel": "listed"})

    def test_a_later_submission_adds_a_version_only(self):
        amo = FakeAmo(existing=True)
        with redirect_stdout(StringIO()):
            result = release.submit(amo)
        self.assertIn("Submitted version", result)
        self.assertFalse([call for call in amo.calls if call[0] in ("PUT", "PATCH")])
        post = [call for call in amo.calls if call[1].endswith("/versions/")]
        self.assertEqual(post[0][2]["release_notes"], {"en-US": "First public release."})


if __name__ == "__main__":
    unittest.main()
