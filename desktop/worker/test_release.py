"""No external network, UAC or real application files are used here."""
import hashlib
import json
import sys
from io import BytesIO
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest import TestCase
from unittest.mock import patch
from zipfile import ZipFile

import release
import swap
import updates

REPO = "Tester/demo-map"
TAG = "v2.10.3"
ASSET = "Gucia-Companion-v2.10.3-windows-x64.zip"


def info(content=b"download", name=ASSET):
    return {"tag_name": TAG, "draft": False, "prerelease": False,
            "body": "updated\r\n<test>",
            "assets": [{"name": name, "state": "uploaded", "digest": "sha256:" + hashlib.sha256(content).hexdigest(),
                        "size": len(content), "browser_download_url": release.asset_url(REPO, TAG, name)}]}


class ProgramReleaseTests(TestCase):
    def test_repo_is_not_a_url_or_path_and_tags_are_numeric(self):
        self.assertEqual(release.repository(REPO), REPO)
        for invalid in ["", "/repo", "../repo", "name/..", "user/foo?tag=anything",
                        "https://host/path", "owner/a/b", r"owner\path", "-x/name", "x/a#b"]:
            with self.assertRaises(updates.UpdateError, msg=invalid):
                release.repository(invalid)
        self.assertGreater(release.version("v0.10.0"), release.version("v0.9.9"))
        for tag in ["v1.0", "v01.2.3", "v0.2.3-rc", "v65536.0.0", "v../foo"]:
            with self.assertRaises(updates.UpdateError):
                release.version(tag)

    def test_uses_only_approved_windows_assets_and_stable_release(self):
        for name in release.asset_names(TAG):
            data = release.release_info(REPO, info(name=name))
            self.assertEqual(data["asset"], name)
            self.assertEqual(data["notes"], "updated\n<test>")
        record = info()
        asset = record["assets"][0]
        for override in [{"draft": True}, {"prerelease": True}, {"assets": []},
                         {"assets": [asset | {"name": "unrelated.exe"}]},
                         {"assets": [asset | {"digest": None}]},
                         {"assets": [asset | {"size": 300 * updates.MIB}]},
                         {"assets": [asset | {"browser_download_url": "https://github.com/other/repo/download"}]}]:
            with self.assertRaises(updates.UpdateError):
                release.release_info(REPO, record | override)

    def test_changed_release_and_downgrade_stop_before_download(self):
        original = release.release_info(REPO, info())
        with patch.object(release, "latest", return_value=original), patch.object(release, "stage") as stage:
            for current, digest, asset in [(TAG, original["sha"], ASSET),
                                          ("v3.0.0", original["sha"], ASSET),
                                          ("v1.0.0", "0"*64, ASSET),
                                          ("v1.0.0", original["sha"], "gucia-companion.exe")]:
                with self.assertRaises(updates.UpdateError):
                    release.main([REPO, current, TAG, digest, asset, "unused"])
            stage.assert_not_called()

    def test_download_uses_exact_archive_and_no_other_zip_members(self):
        buf = BytesIO()
        pe = bytearray(90)
        pe[:2], pe[60], pe[64:70], pe[86], pe[88:] = b"MZ", 64, b"PE\0\0\x64\x86", 2, b"\x0b\x02"
        with ZipFile(buf, "w") as archive:
            archive.writestr(release.APP, pe)
            archive.writestr("../elsewhere.exe", "never extracted")
            archive.writestr("settings.json", "never extracted")
        metadata = release.release_info(REPO, info(buf.getvalue()))
        with TemporaryDirectory() as tmp, patch.object(updates, "emit"), patch.object(release, "emit"):
            base = Path(tmp) / "stage"
            base.mkdir()
            with patch.object(updates, "request", return_value=BytesIO(buf.getvalue())):
                file = release.stage(REPO, metadata, base)
            self.assertEqual([file], list(base.iterdir()))
            self.assertEqual(file.read_bytes(), pe)
            self.assertFalse((base.parent / "elsewhere.exe").exists())

    def test_invalid_digest_blocks_extraction(self):
        with TemporaryDirectory() as tmp, patch.object(release, "unpack") as unpack, \
                patch.object(updates, "emit"), patch.object(updates, "request", return_value=BytesIO(b"tampered")):
            with self.assertRaisesRegex(updates.UpdateError, "SHA-256"):
                release.stage(REPO, release.release_info(REPO, info()), Path(tmp))
            unpack.assert_not_called()

    def test_executable_must_be_x64_not_a_dll(self):
        with TemporaryDirectory() as folder:
            path = Path(folder)/"next.exe"
            for data in (b"", b"MZ", b"not executable", Path(__file__).read_bytes()):
                path.write_bytes(data)
                self.assertFalse(swap.windows_x64(path))


class MirrorTests(TestCase):
    source = "https://downloads.example.com/companion/latest.json"

    def setUp(self):
        self.record = {"schema": 1, "version": TAG, "asset": ASSET,
                       "size": 1024, "sha256": "0" * 64, "notes": "测试说明"}

    def test_static_source_only_uses_same_directory_without_github(self):
        buf = BytesIO()
        with ZipFile(buf, "w") as archive:
            archive.writestr("随行地图.exe", Path(sys.executable).read_bytes())
        data = buf.getvalue()
        self.record.update(size=len(data), sha256=hashlib.sha256(data).hexdigest(),
                           url="https://elsewhere.invalid/untrusted.exe")
        with TemporaryDirectory() as tmp, patch.object(release, "direct", side_effect=[
                BytesIO(json.dumps(self.record).encode()), BytesIO(data)]) as direct, \
                patch.object(release, "request") as github_api, patch.object(updates, "request") as github_asset, \
                patch.object(release, "emit"), patch.object(updates, "emit"):
            details = release.latest(self.source)
            self.assertEqual(details["notes"], "测试说明")
            candidate = release.stage(self.source, details, Path(tmp))
            self.assertTrue(swap.windows_x64(candidate))
            self.assertEqual([call.args[0] for call in direct.call_args_list],
                             [self.source, "https://downloads.example.com/companion/" + ASSET])
            github_api.assert_not_called()
            github_asset.assert_not_called()

    def test_malformed_manifests_are_rejected(self):
        for invalid in [{"schema": 2}, {"asset": "../" + ASSET}, {"asset": "https://example.org/" + ASSET},
                        {"version": "v1.2.3-beta"}, {"prerelease": True}, {"asset": "Gucia-Library-v2.10.3-Web.zip"},
                        {"size": 0}, {"size": True}, {"sha256": "xyz"}, {"notes": ["invalid"]}]:
            with self.assertRaises(updates.UpdateError, msg=invalid):
                release.manifest_info(self.record | invalid)

    def test_redirects_and_arbitrary_urls_are_rejected(self):
        for value in ["http://host.test/latest.json", "https://host.test/a/../latest.json",
                      "https://host.test/%2Ffoo.json", "https://me@host.test/latest.json",
                      self.source + "?secret=1", self.source + "#fragment", "file:///C:/test.json"]:
            with self.assertRaises(updates.UpdateError):
                release.manifest_url(value)
        with self.assertRaises(updates.UpdateError):
            release.DirectOnly().redirect_request(None, None, 302, None, None, "https://another.com/file")


class SwapTests(TestCase):
    def setUp(self):
        tmp = TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        base = Path(tmp.name)
        self.exe = base/"随行地图 (1).exe"
        self.next = base/"next.exe"
        self.backup = base/"previous.exe"
        self.exe.write_bytes(b"v1")
        self.next.write_bytes(b"v2")
        self.backup.write_bytes(b"v1")
        self.args = (self.exe, self.next, self.backup, swap.digest(self.exe), swap.digest(self.next), TAG)

    def test_success_keeps_original_filename(self):
        with patch.object(swap, "start_checked", return_value=True), patch.object(swap, "launch") as restart:
            self.assertTrue(swap.apply(*self.args))
            self.assertEqual(self.exe.read_bytes(), b"v2")
            restart.assert_not_called()

    def test_no_ready_signal_rolls_back_then_reopens_the_old_copy(self):
        with patch.object(swap, "start_checked", return_value=False), patch.object(swap, "launch") as restart:
            self.assertFalse(swap.apply(*self.args))
            self.assertEqual(self.exe.read_bytes(), b"v1")
            self.assertEqual(restart.call_args.args, (self.exe, "--upgrade-rollback"))

    def test_changed_file_is_never_launched(self):
        self.next.write_bytes(b"changed")
        with patch.object(swap, "start_checked") as new, patch.object(swap, "launch"):
            self.assertFalse(swap.apply(*self.args))
            new.assert_not_called()
            self.assertEqual(self.exe.read_bytes(), b"v1")

    def test_locked_install_path_keeps_current_binary(self):
        with patch.object(swap, "replace", side_effect=PermissionError()), patch.object(swap, "launch") as restart:
            self.assertFalse(swap.apply(*self.args))
            self.assertEqual(self.exe.read_bytes(), b"v1")
            restart.assert_called_once()

    def test_changed_parent_or_backup_preserved(self):
        self.backup.write_bytes(b"changed")
        with self.assertRaises(updates.UpdateError):
            swap.apply(*self.args)
        self.assertEqual(self.exe.read_bytes(), b"v1")
