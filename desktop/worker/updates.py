"""Public Gucia Web releases only. No game state, profile or executable updates."""
from concurrent.futures import ThreadPoolExecutor, as_completed
import hashlib
from http.client import IncompleteRead
import json
import os
from pathlib import Path
import re
import shutil
import stat
import tempfile
import sys
from urllib.error import HTTPError
from urllib.parse import quote, urlsplit
from urllib.request import HTTPRedirectHandler, Request, build_opener
from zipfile import BadZipFile, ZipFile


REPO = "Mercynuonuo/gucia-library-map"
LATEST = f"https://api.github.com/repos/{REPO}/releases/latest"
HOSTS = {"raw.githubusercontent.com", "api.github.com", "github.com", "release-assets.githubusercontent.com",
         "objects.githubusercontent.com", "github-releases.githubusercontent.com"}
MIB = 1024 * 1024
MAX_ARCHIVE = 512 * MIB
MAX_FILES = 20000
MAX_UNPACKED = 1024 * MIB
REQUIRED = ("index.html", "main.js", "data.js", "app-utils.js", "progress.js",
            "assets/map.webp", "assets/icons/icon_character_head_1016.png")
VERSION = r"v[0-9]{1,6}\.[0-9]{1,6}\.[0-9]{1,6}"


class UpdateError(Exception):
    """Only fixed, player-facing messages should cross the process boundary."""


def require(condition, message="原作者的网页包格式有变化，请手动选择完整的地图目录"):
    if not condition:
        raise UpdateError(message)


def emit(**fields):
    print(json.dumps(fields, ensure_ascii=False), flush=True)


def check_url(url):
    parsed = urlsplit(url)
    require(parsed.scheme == "https" and parsed.netloc in HOSTS,
            "下载地址不是 GitHub 的官方发布地址，已停止更新")


class GitHubOnly(HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        check_url(newurl)
        return super().redirect_request(req, fp, code, msg, headers, newurl)


def request(url):
    check_url(url)
    req = Request(url, headers={"User-Agent": "Gucia-Library-Companion",
                                "Accept": "application/vnd.github+json" if url.startswith("https://api.github.com/") else "*/*"})
    return build_opener(GitHubOnly()).open(req, timeout=18)


def download_url(tag):
    require(re.fullmatch(VERSION, tag))
    return f"https://github.com/{REPO}/releases/download/{tag}/Gucia-Library-{tag}-Web.zip"


def release_info(data):
    tag = data["tag_name"]
    require(data["draft"] is False and data["prerelease"] is False)
    url = download_url(tag)
    assets = [a for a in data["assets"] if a["browser_download_url"] == url]
    require(len(assets) == 1, "未找到原作者的正式版 Web.zip，请稍后再试")
    item = assets[0]
    digest = item.get("digest") or ""
    require(re.fullmatch(r"sha256:[0-9a-f]{64}", digest),
            "GitHub 未提供 SHA-256，已停止自动下载")
    require(item["state"] == "uploaded" and 0 < item["size"] <= MAX_ARCHIVE)
    return {"tag": tag, "size": item["size"], "sha": digest[7:]}


def latest():
    with request(LATEST) as response:
        body = response.read(MIB + 1)
        require(len(body) <= MIB)
        return release_info(json.loads(body))


def download(info, target):
    download_verified(download_url(info["tag"]), info, target)


def download_verified(url, info, target, *, fetch=None):
    size = info["size"]
    require(shutil.disk_usage(target.parent).free > size + 32 * MIB, "磁盘空间不足，无法下载更新")
    digest = hashlib.sha256()
    count = 0
    previous = -1
    with (fetch or request)(url) as resp, target.open("xb") as out:
        while block := resp.read(256 * 1024):
            count += len(block)
            require(count <= size, "下载大小不符，更新已取消")
            digest.update(block)
            out.write(block)
            progress = count * 90 // size
            if progress > previous:
                emit(progress=progress)
                previous = progress
    require(count == size and digest.hexdigest() == info["sha"],
            "下载文件 SHA-256 校验未通过，已停止更新")


def safe_parts(entry):
    # Never use extractall or allow archives to write outside the fresh staging folder.
    name = entry.orig_filename
    require(name == entry.filename and ":" not in name and "\\" not in name and "\0" not in name)
    parts = name.removesuffix("/").split("/")
    require(parts[0] == "Gucia-Library-Web")
    require(0 < len(parts) <= 20 and len(name) <= 240)
    for part in parts:
        require(part and not part.startswith(".") and not os.path.isreserved(part))
    mode = stat.S_IFMT(entry.external_attr >> 16)
    require(mode == 0 or mode == (stat.S_IFDIR if entry.is_dir() else stat.S_IFREG))
    if not entry.is_dir():
        require(len(parts) >= 2 and entry.file_size <= 128 * MIB)
        require(parts[-1] in {"LICENSE", "_headers"} or Path(parts[-1]).suffix.lower() in {
            ".html", ".js", ".css", ".json", ".md", ".txt", ".webp", ".png", ".svg",
            ".mp3", ".mp4", ".jpg", ".jpeg", ".woff", ".woff2", ".ico"})
    return parts[1:]


def unpack(archive, dest, tag):
    with ZipFile(archive) as source:
        files = source.infolist()
        size = sum(entry.file_size for entry in files)
        require(0 < len(files) <= MAX_FILES and size <= MAX_UNPACKED)
        require(shutil.disk_usage(dest).free > size + 32 * MIB, "磁盘空间不足，无法解压地图")
        seen = set()
        for entry in files:
            parts = safe_parts(entry)
            path = dest.joinpath(*parts)
            require(path not in seen)
            seen.add(path)
            if entry.is_dir():
                path.mkdir(parents=True, exist_ok=True)
                continue
            path.parent.mkdir(parents=True, exist_ok=True)
            with source.open(entry) as src, path.open("xb") as out:
                shutil.copyfileobj(src, out, 256 * 1024)
            require(path.stat().st_size == entry.file_size)
    validate(dest, tag)


def validate(dest, tag):
    require(all((dest / f).is_file() and (dest / f).stat().st_size for f in REQUIRED))
    require((dest / "index.html").stat().st_size < 4 * MIB)
    html = (dest / "index.html").read_text(encoding="utf-8")
    version = re.search(r"""window\.APP_VERSION\s*=\s*["'](v[\d.]+)(?=[ "'·])""", html)
    require(version and version[1] == tag, "网页版本与发布标签不一致，未切换地图")
    with (dest / "assets/map.webp").open("rb") as f:
        header = f.read(12)
    require(header[:4] == b"RIFF" and header[8:] == b"WEBP")


CATALOG = ".gucia-web.json"
DEFERRED = ("assets/screenshots/", "assets/intro/", "assets/audio/")


def tree(tag):
    require(re.fullmatch(VERSION, tag))
    with request(f"https://api.github.com/repos/{REPO}/git/trees/{tag}?recursive=1") as response:
        body = response.read(8 * MIB + 1)
        require(len(body) <= 8 * MIB)
        data = json.loads(body)
    require(data["truncated"] is False and re.fullmatch("[0-9a-f]{40}", data["sha"]))
    files = {}
    for entry in data["tree"]:
        name = entry["path"]
        if entry["type"] != "blob" or ("/" in name and not name.startswith("assets/")):
            continue
        # A Web release may also contain unrelated project or platform files.
        if "/" not in name and not (name.endswith((".js", ".css", ".md"))
                                    or name in {"index.html", "LICENSE"}):
            continue
        require(entry["mode"] == "100644" and re.fullmatch("[0-9a-f]{40}", entry["sha"]))
        require(safe_name(name) and 0 <= entry["size"] <= 128 * MIB)
        files[name] = [entry["size"], entry["sha"]]
    require(all(key in files for key in REQUIRED) and len(files) <= MAX_FILES)
    require(sum(n for n, _ in files.values()) <= MAX_UNPACKED)
    return data["sha"], files


def safe_name(name):
    return (0 < len(name) <= 220 and ":" not in name and "\\" not in name and "\0" not in name
            and all(p and not p.startswith(".") and not os.path.isreserved(p)
                    for p in name.split("/")))


def fetch_file(dest, commit, name, entry):
    size, oid = entry
    require(safe_name(name) and re.fullmatch("[0-9a-f]{40}", commit)
            and 0 <= size <= 128 * MIB and re.fullmatch("[0-9a-f]{40}", oid))
    target = dest / name
    target.parent.mkdir(parents=True, exist_ok=True)
    require(target.resolve().is_relative_to(dest.resolve()))
    url = f"https://raw.githubusercontent.com/{REPO}/{commit}/{quote(name)}"
    # A reset on just one of the core requests shouldn't discard the whole
    # first launch. Don't retry refusals, rate limits or integrity failures.
    for attempt in range(2):
        try:
            with request(url) as response:
                blob = response.read(size + 1)
            break
        except (OSError, IncompleteRead) as exc:
            if attempt or isinstance(exc, HTTPError) and exc.code < 500:
                raise
    # Git's blob identifier includes the object type and byte length.
    require(len(blob) == size and hashlib.sha1(b"blob %d\0" % size + blob).hexdigest() == oid,
            "网页文件与原版清单不一致，更新已取消")
    with tempfile.NamedTemporaryFile(dir=target.parent, delete=False) as temp:
        temp.write(blob)
    try:
        os.replace(temp.name, target)
    finally:
        Path(temp.name).unlink(missing_ok=True)


def online(dest, tag):
    commit, files = tree(tag)
    core = {k: v for k, v in files.items() if not k.startswith(DEFERRED)}
    total = sum(n for n, _ in core.values())
    require(0 < total <= 64 * MIB and shutil.disk_usage(dest).free >= total + 32 * MIB,
            "基础网页超出大小限制或磁盘空间不足")
    completed = 0
    with ThreadPoolExecutor(max_workers=6) as pool:
        tasks = [pool.submit(fetch_file, dest, commit, name, entry) for name, entry in core.items()]
        try:
            for task in as_completed(tasks):
                task.result()
                completed += 1
                emit(progress=completed * 94 // len(tasks))
        finally:
            for task in tasks:
                task.cancel()
    validate(dest, tag)
    lazy = {k: v for k, v in files.items() if k.startswith(DEFERRED)}
    (dest / CATALOG).write_text(json.dumps({"commit": commit, "files": lazy}), "utf-8")


def media(dest, name):
    require(name.startswith(DEFERRED) and safe_name(name))
    require(name.lower().endswith((".webp", ".png", ".jpg", ".jpeg", ".mp3", ".mp4")))
    catalog = json.loads((dest / CATALOG).read_text("utf-8"))
    fetch_file(dest, catalog["commit"], name, catalog["files"][name])


def main(args):
    if args[0] == "media":
        media(Path(args[1]), args[2])
        return
    # Re-query on confirmation. A cached version is a hint, never a download URL.
    info = latest()
    if args == ["check"]:
        emit(release=info)
        return
    action, tag, sha, path = args
    require(action in ("install", "online") and info["tag"] == tag and info["sha"] == sha,
            "原作者已更新发布内容，请重新检查版本")
    dest = Path(path)
    require(dest.is_absolute() and dest.is_dir() and not any(dest.iterdir()))
    if action == "online":
        online(dest, tag)
        emit(installed=True)
        return
    archive = dest / ".download.zip"
    download(info, archive)
    emit(progress=93)
    unpack(archive, dest, tag)
    archive.unlink()
    emit(installed=True)


if __name__ == "__main__":
    try:
        main(sys.argv[1:])
    except UpdateError as exc:
        emit(error=str(exc))
    except HTTPError as exc:
        emit(error=f"GitHub 暂不可用（HTTP {exc.code}），请稍后重试")
    except (BadZipFile, ValueError, KeyError, TypeError):
        emit(error="网页包或发布信息不完整，当前地图未更换")
    except (PermissionError, FileExistsError):
        emit(error="无法写入独立地图目录，请检查目录权限")
    except (OSError, IncompleteRead):
        emit(error="未能完成地图更新，请检查网络与剩余磁盘空间")
