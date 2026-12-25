"""Check and stage the desktop app from a GitHub release or static HTTPS source.
The map downloader has a separate, fixed source. Never use release text as code.
"""
import json
from pathlib import Path
import re
import shutil
import stat
import sys
from urllib.error import HTTPError
from urllib.parse import quote, unquote, urlsplit
from urllib.request import HTTPRedirectHandler, Request, build_opener
from zipfile import BadZipFile, ZipFile

# Isolated Python (-I) deliberately omits the script folder during development.
sys.path.insert(0, str(Path(__file__).resolve().parent))
from updates import MIB, UpdateError, download_verified, emit, request, require
import swap


MAX_BYTES = 256 * MIB
APP = "随行地图.exe"


def repository(name):
    require(re.fullmatch(r"[A-Za-z0-9][A-Za-z0-9-]{0,38}/[A-Za-z0-9_.-]{1,100}", name)
            and not name.split("/")[0].endswith("-") and name.split("/")[1] not in {".", ".."},
            "发布源格式不正确，请填写 GitHub 的所有者/仓库名")
    return name


def version(tag):
    require(isinstance(tag, str) and re.fullmatch(r"v(?:0|[1-9][0-9]{0,4})(?:\.(?:0|[1-9][0-9]{0,4})){2}", tag),
            "正式版本标签应为 v主版本.次版本.修订号")
    parts = tuple(map(int, tag[1:].split(".")))
    require(max(parts) <= 65535, "版本号超出 Windows 文件版本范围")
    return parts


def asset_names(tag):
    version(tag)
    base = f"Gucia-Companion-{tag}-windows-x64"
    return (base + ".zip", base + ".exe", APP, "gucia-companion.exe")


def asset_url(repo, tag, name):
    require(name in asset_names(tag), "程序附件名称不符合发布格式")
    return f"https://github.com/{repository(repo)}/releases/download/{tag}/{quote(name)}"


def metadata(tag, name, size, digest, notes):
    require(name in asset_names(tag), "仅接受随行地图 Windows x64 正式版附件")
    require(type(size) is int and 0 < size <= MAX_BYTES, "附件大小无效或超过 256 MiB")
    require(isinstance(digest, str) and re.fullmatch("[0-9a-f]{64}", digest), "附件缺少有效的 SHA-256")
    require(isinstance(notes, str), "更新说明格式不正确")
    notes = notes.replace("\r\n", "\n").strip()
    return {"tag": tag, "asset": name, "sha": digest, "size": size,
            "notes": notes[:6000] + ("…" if len(notes) > 6000 else "")}


def release_info(repo, data):
    require(data["draft"] is False and data["prerelease"] is False, "只接受正式版发布")
    tag = data["tag_name"]
    choices = asset_names(tag)
    found = [item for item in data["assets"] if item["name"] in choices]
    require(found, "该仓库缺少随行地图 Windows x64 程序包，请核对发布源")
    item = min(found, key=lambda a: choices.index(a["name"]))
    name = item["name"]
    url = asset_url(repo, tag, name)
    require(unquote(item["browser_download_url"]).casefold() == unquote(url).casefold(),
            "附件与当前发布源不一致，已停止更新")
    require(item["state"] == "uploaded", "附件未就绪")
    digest = item.get("digest") or ""
    require(re.fullmatch("sha256:[0-9a-f]{64}", digest), "附件缺少 GitHub 的 SHA-256，已停止更新")
    return metadata(tag, name, item["size"], digest[7:], data.get("body") or "")


class DirectOnly(HTTPRedirectHandler):
    def redirect_request(self, *args, **kwargs):
        raise UpdateError("自定义更新源不接受跳转，请填写 HTTPS 清单直链")


def manifest_url(source):
    require(len(source) <= 1024 and re.fullmatch(r"https://[a-z0-9.-]+(?::[0-9]{1,5})?/[a-zA-Z0-9._~/-]+\.json", source),
            "请填写有效的 HTTPS 更新清单地址")
    parts = urlsplit(source)
    require(parts.hostname not in ("github.com", "www.github.com") and "." in parts.hostname
            and parts.port != 0 and all(p not in ("", ".", "..") for p in parts.path[1:].split("/")),
            "更新清单地址无效")
    return source


def direct(url):
    # No API, tokens or fallback requests to a second host. The caller derives
    # both URLs from the same confirmed source, never from a manifest URL field.
    req = Request(url, headers={"User-Agent": "Gucia-Library-Companion", "Cache-Control": "no-cache"})
    return build_opener(DirectOnly()).open(req, timeout=18)


def manifest_info(data):
    require(type(data["schema"]) is int and data["schema"] == 1, "不支持此更新清单版本")
    require(not (data.get("draft") or data.get("prerelease")), "只接受正式版发布")
    return metadata(data["version"], data["asset"], data["size"], data["sha256"], data.get("notes", ""))


def latest(source):
    custom = source.startswith("https://")
    if custom:
        response = direct(manifest_url(source))
    else:
        response = request(f"https://api.github.com/repos/{repository(source)}/releases/latest")
    with response:
        body = response.read(MIB + 1)
    require(len(body) <= MIB, "发布信息超出大小限制")
    data = json.loads(body)
    return manifest_info(data) if custom else release_info(source, data)


def unpack(archive, output):
    # Read exactly one fixed member. No other paths, scripts or libraries in
    # the archive are extracted, even if a maintainer publishes extra files.
    with ZipFile(archive) as pack:
        members = [f for f in pack.infolist() if f.orig_filename == APP]
        require(len(members) == 1 and len(pack.infolist()) <= 32, "发布包中应有唯一的随行地图.exe")
        item = members[0]
        require(stat.S_IFMT(item.external_attr >> 16) in (0, stat.S_IFREG)
                and not item.flag_bits & 1 and 0 < item.file_size <= MAX_BYTES,
                "程序文件格式或大小不符合要求")
        with pack.open(item) as src, output.open("xb") as dst:
            shutil.copyfileobj(src, dst, 256 * 1024)
        require(output.stat().st_size == item.file_size, "程序解压不完整")


def stage(source, info, folder):
    output = folder / "next.exe"
    zipped = info["asset"].endswith(".zip")
    target = folder / "release.zip" if zipped else output
    if source.startswith("https://"):
        require(info["asset"] in asset_names(info["tag"]), "程序附件名称无效")
        url = manifest_url(source).rsplit("/", 1)[0] + "/" + quote(info["asset"])
        download_verified(url, info, target, fetch=direct)
    else:
        download_verified(asset_url(source, info["tag"], info["asset"]), info, target)
    emit(progress=92)
    if zipped:
        unpack(target, output)
        target.unlink()
    require(swap.windows_x64(output), "附件不是可用的 Windows x64 程序")
    return output


def main(args):
    source = args[0]
    info = latest(source)
    if len(args) == 1:
        emit(release=info)
        return
    _, current, tag, sha, name, location = args
    require(version(tag) > version(current), "不允许安装相同或更早版本")
    require((tag, sha, name) == (info["tag"], info["sha"], info["asset"]),
            "发布内容已变化，请重新检查并确认新版")
    folder = Path(location)
    with swap.Parent(folder) as parent:
        candidate = stage(source, info, folder)
        emit(progress=96)
        swap.handoff(parent, candidate, tag)


if __name__ == "__main__":
    try:
        main(sys.argv[1:])
    except UpdateError as exc:
        emit(error=str(exc))
    except HTTPError as exc:
        emit(error={404: "未找到公开正式版或附件，请核对更新源",
                    403: "更新源拒绝访问，请核对地址或稍后重试",
                    429: "更新源检查次数受限，请稍后重试"}.get(exc.code, f"访问更新源失败（HTTP {exc.code}）"))
    except (KeyError, TypeError, ValueError, BadZipFile, RuntimeError):
        emit(error="发布信息或程序包不完整，请核对发布源")
    except PermissionError:
        emit(error="当前目录不可写，请将 EXE 放在自己的可写目录后重试")
    except OSError:
        emit(error="更新未完成，请检查网络、磁盘空间和目录权限")
