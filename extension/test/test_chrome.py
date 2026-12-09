import importlib.util
import json
import sys
import unittest
import zipfile
from pathlib import Path
from tempfile import TemporaryDirectory

EXTENSION = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(EXTENSION))  # chrome.py uses sign.py
spec = importlib.util.spec_from_file_location("chrome", EXTENSION / "chrome.py")
chrome = importlib.util.module_from_spec(spec)
spec.loader.exec_module(chrome)

PNG = b"\x89PNG\r\n\x1a\n"


class ChromeManifestTest(unittest.TestCase):
    def setUp(self):
        self.firefox = json.loads((EXTENSION / "manifest.json").read_text())
        self.manifest = chrome.chrome_manifest(self.firefox)

    def test_background_is_a_module_service_worker(self):
        self.assertEqual(self.manifest["background"], {"service_worker": "background.js", "type": "module"})

    def test_png_icons_and_no_firefox_settings(self):
        self.assertNotIn("browser_specific_settings", self.manifest)
        self.assertTrue(all(path.endswith(".png") for path in self.manifest["icons"].values()))
        self.assertTrue(all(path.endswith(".png") for path in self.manifest["action"]["default_icon"].values()))
        for path in self.manifest["icons"].values():
            self.assertEqual((EXTENSION / path).read_bytes()[:8], PNG, path)

    def test_unlimited_storage_only_for_chrome(self):
        self.assertIn("unlimitedStorage", self.manifest["permissions"])
        self.assertNotIn("unlimitedStorage", self.firefox["permissions"])

    def test_names_and_description_fit_chrome(self):
        self.assertLessEqual(len(self.manifest["description"]), 132, "Chrome's limit for the description")
        self.assertLessEqual(len(self.manifest["short_name"]), 12, "Chrome's advice for the short name")
        self.assertLessEqual(len(self.manifest["name"]), 75, "Chrome's limit for the name")

    def test_the_rest_stays_the_same(self):
        for key in ("name", "version", "host_permissions", "content_scripts", "web_accessible_resources", "options_ui"):
            self.assertEqual(self.manifest[key], self.firefox[key], key)


class BuildTest(unittest.TestCase):
    def test_writes_a_folder_and_a_zip_without_tests_or_scripts(self):
        with TemporaryDirectory() as out:
            folder, archive = chrome.build(EXTENSION, Path(out))
            files = {path.relative_to(folder).as_posix() for path in folder.rglob("*") if path.is_file()}
            with zipfile.ZipFile(archive) as zipped:
                self.assertEqual(set(zipped.namelist()), files)
                manifest = json.loads(zipped.read("manifest.json"))
        self.assertIn("background.js", files)
        self.assertIn("lib/rank.js", files)
        self.assertIn("icons/icon-128.png", files)
        self.assertFalse([name for name in files if name.startswith("test/") or name.endswith(".py")])
        self.assertEqual(manifest["background"]["service_worker"], "background.js")
        self.assertTrue(archive.name.startswith("offscript-for-youtube-chrome-"))


if __name__ == "__main__":
    unittest.main()
