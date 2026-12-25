"""Offline transport for the disposable Rust handoff test. Never packaged."""
import hashlib
from io import BytesIO
import json
from pathlib import Path
import sys
from zipfile import ZipFile, ZipInfo

import real_release as release
import updates

root = Path(__file__).resolve().parents[3]
tag = "v42.10.2"
asset = release.asset_names(tag)[0]
repo = "example/companion"
mirror = "https://downloads.example.com/companion/"
buf = BytesIO()
with ZipFile(buf, "w") as pack:
    pack.writestr(ZipInfo(release.APP), (root / "fixture.exe").read_bytes())
content = buf.getvalue()
sha = hashlib.sha256(content).hexdigest()


def respond(url):
    if (root / "fail").exists():
        github = release.asset_url(repo, tag, asset)
        if url == github:
            return BytesIO(content)
        assert url == f"https://api.github.com/repos/{repo}/releases/latest", url
        data = {"tag_name": tag, "prerelease": False, "draft": False, "body": "测试",
                "assets": [{"name": asset, "browser_download_url": github, "size": len(content),
                            "state": "uploaded", "digest": "sha256:" + sha}]}
    else:
        if url == mirror + asset:
            return BytesIO(content)
        assert url == mirror + "latest.json", url
        data = {"schema": 1, "asset": asset, "size": len(content),
                "version": tag, "sha256": sha, "notes": "测试"}
    return BytesIO(json.dumps(data).encode())


release.request = updates.request = release.direct = respond
try:
    release.main(sys.argv[1:])
except Exception as exc:
    release.emit(error=repr(exc))
    raise
