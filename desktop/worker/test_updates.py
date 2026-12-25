"""Deterministic updater regression tests. No network, no real profile."""
import hashlib
from io import BytesIO
from pathlib import Path
import stat
from tempfile import TemporaryDirectory
from unittest import TestCase
from unittest.mock import patch
from zipfile import ZipFile, ZipInfo

import updates as u


TAG = "v1.0.2"


class UpdateTests(TestCase):
    def test_release_only_selects_exact_official_web_archive(self):
        item = {"browser_download_url": u.download_url(TAG), "digest": "sha256:" + "0" * 64,
                "size": 123, "state": "uploaded"}
        data = {"tag_name": TAG, "draft": False, "prerelease": False,
                "assets": [{"browser_download_url": "Android.apk"}, item]}
        self.assertEqual(u.release_info(data)["size"], 123)
        for changes in [{"draft": True}, {"prerelease": True}, {"tag_name": TAG + "-rc1"},
                        {"assets": [dict(item, digest=None)]},
                        {"assets": [dict(item, browser_download_url="https://other.org/map.zip")]},
                        {"assets": [dict(item, size=u.MAX_ARCHIVE+1)]}]:
            with self.assertRaises(u.UpdateError):
                u.release_info(data | changes)

    def test_no_cross_host_redirects(self):
        u.check_url(u.LATEST)
        u.check_url("https://release-assets.githubusercontent.com/item")
        for address in ["http://github.com/x", "https://notgithub.com/x",
                        "https://github.com@localhost/x", "file:///C:/a", "https://127.0.0.1/"]:
            with self.assertRaises(u.UpdateError):
                u.check_url(address)

    def test_rejects_zip_slip_links_streams_and_devices(self):
        root = "Gucia-Library-Web/"
        for name in ["../file.js", "C:/file.js", "x:stream.js", "x\\z.js", "sub//x.js",
                     "sub/.. /x.js", "evil.exe", "con.txt", ".hidden/x.js", "x.js\0a"]:
            with self.assertRaises(u.UpdateError, msg=name):
                u.safe_parts(ZipInfo(root + name))
        link = ZipInfo(root + "main.js")
        link.external_attr = (stat.S_IFLNK | 0o777) << 16
        with self.assertRaises(u.UpdateError):
            u.safe_parts(link)

    def test_unpack_requires_complete_matching_web_version(self):
        with TemporaryDirectory() as tmp:
            base = Path(tmp)
            with ZipFile(base / "web.zip", "w") as out:
                for f in u.REQUIRED:
                    out.writestr("Gucia-Library-Web/" + f, {
                        "index.html": b"window.APP_VERSION='v1.0.2'",
                        "assets/map.webp": b"RIFF1234WEBP",
                    }.get(f, b"file"))
            for tag in (TAG, "v9.0.0"):
                dest = base / tag
                dest.mkdir()
                if tag == TAG:
                    u.unpack(base / "web.zip", dest, tag)
                    self.assertTrue((dest / "index.html").is_file())
                else:
                    with self.assertRaises(u.UpdateError):
                        u.unpack(base / "web.zip", dest, tag)

    def test_wrong_zip_hash_is_rejected_before_extraction(self):
        with TemporaryDirectory() as tmp, patch.object(u, "request", return_value=BytesIO(b"test")), \
                patch.object(u, "emit"):
            info = {"size": 4, "tag": TAG, "sha": "0" * 64}
            with self.assertRaisesRegex(u.UpdateError, "SHA-256"):
                u.download(info, Path(tmp) / "archive")
            self.assertFalse((Path(tmp) / "index.html").exists())

    def test_cached_files_are_pinned_and_only_written_after_verification(self):
        digest = hashlib.sha1(b"blob 4\0test").hexdigest()
        with TemporaryDirectory() as tmp, patch.object(u, "request") as get:
            root = Path(tmp)
            name = "assets/screenshots/First Crown/LP0910.webp"
            get.return_value = BytesIO(b"test")
            u.fetch_file(root, "a"*40, name, [4, digest])
            self.assertIn("/" + "a"*40 + "/assets/screenshots/First%20Crown/", get.call_args.args[0])
            get.return_value = BytesIO(b"oops")
            with self.assertRaises(u.UpdateError):
                u.fetch_file(root, "a"*40, name, [4, digest])
            self.assertEqual((root / name).read_bytes(), b"test")
            for bad in ("assets/intro/../x.mp4", "assets/audio/x.js", "assets/map.webp"):
                with self.assertRaises(u.UpdateError):
                    u.media(root, bad)
            self.assertEqual(get.call_count, 2)

    def test_published_version_change_requires_new_consent(self):
        with patch.object(u, "latest", return_value={"tag": TAG, "sha": "1"*64}), \
                patch.object(u, "online") as web:
            with self.assertRaises(u.UpdateError):
                u.main(["online", TAG, "0"*64, "ignored"])
            web.assert_not_called()

    def test_one_transport_retry_without_retrying_a_refusal(self):
        oid = hashlib.sha1(b"blob 4\0test").hexdigest()
        with TemporaryDirectory() as tmp, patch.object(u, "request") as get:
            get.side_effect = [ConnectionResetError(), BytesIO(b"test")]
            u.fetch_file(Path(tmp), "b"*40, "main.js", [4, oid])
            self.assertEqual(get.call_count, 2)
            get.side_effect = u.HTTPError(u.LATEST, 403, "forbidden", {}, None)
            with self.assertRaises(u.HTTPError):
                u.fetch_file(Path(tmp), "b"*40, "main.js", [4, oid])
            self.assertEqual(get.call_count, 3)
