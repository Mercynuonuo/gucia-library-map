"""Build the single Windows x64 player executable. Run with the pinned venv."""
import argparse
import hashlib
from importlib import metadata
import json
import os
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile
import tomllib
from urllib.request import urlopen
from zipfile import ZipFile, ZIP_DEFLATED, ZIP_STORED
import zlib

ROOT = Path(__file__).resolve().parents[1]
STAGE = ROOT / "target/portable"
RELEASE = ROOT / "target/release"
DIST = ROOT / "target/dist"
VERSION = tomllib.loads((ROOT / "Cargo.toml").read_text("utf-8"))["package"]["version"]
PYTHON = "3.13.17"
EMBED = f"python-{PYTHON}-embed-amd64.zip"
SHA256 = "9e35319bffedab8b36ad44d8f377cb4f1733bcec257a0b6d04d94f01486ddb38"
EXE = "随行地图.exe"


def digest(data):
    return hashlib.sha256(data).hexdigest()


def notices():
    document = json.loads(subprocess.check_output([
        "cargo", "metadata", "--locked", "--format-version=1",
        "--filter-platform=x86_64-pc-windows-msvc",
    ], cwd=ROOT))
    packages = [p for p in document["packages"] if p["source"]]
    registry = lambda p: Path(p["manifest_path"]).parent
    # webview2-rs declares MIT in Cargo metadata but omits the repository
    # LICENSE from the crates. Use the standard MIT grant with its attribution.
    # https://github.com/wravery/webview2-rs/blob/b74dc5e2b394044bea5191052868ce7a106c202c/LICENSE
    windows = next(p for p in packages if p["name"] == "windows-sys")
    mit = (registry(windows) / "license-mit").read_text(encoding="utf-8")
    mit = "MIT License\n\nCopyright (c) 2021 Bill Avery\n\n" + mit[mit.index("Permission is hereby"):]
    texts = [
        "Gucia Library Windows companion · Third-party software",
        "Microsoft Edge WebView2 · https://developer.microsoft.com/microsoft-edge/webview2/",
        "CPython " + PYTHON + " · https://www.python.org/ · see runtime/LICENSE.txt",
        "Python wheels · see runtime/Lib/site-packages for the included licenses",
        (ROOT / "requirements.txt").read_text(encoding="utf-8"),
    ]
    for package in packages:
        texts.append(f"\n{'=' * 64}\n{package['name']} {package['version']} | {package['license']}")
        if package.get("repository"):
            texts.append(package["repository"])
        found = False
        for path in sorted(registry(package).iterdir()):
            if path.is_file() and path.name.lower().startswith(("license", "notice", "copyright", "copying")):
                texts.append(path.read_text(encoding="utf-8"))
                found = True
        if not found:
            if not package["name"].startswith("webview2-com"):
                raise ValueError("Missing license for " + package["name"])
            texts.append(mit)
    (STAGE / "THIRD-PARTY.txt").write_text("\n".join(texts), encoding="utf-8")


def runtime_files():
    archive = STAGE / EMBED
    if not archive.exists():
        with urlopen(f"https://www.python.org/ftp/python/{PYTHON}/{EMBED}", timeout=90) as response:
            data = response.read()
        if digest(data) != SHA256:
            raise ValueError("CPython download checksum mismatch")
        archive.write_bytes(data)
    if digest(archive.read_bytes()) != SHA256:
        raise ValueError(f"Invalid CPython archive: {archive}")
    with ZipFile(archive) as source:
        for name in sorted(source.namelist()):
            if name not in {"python313._pth", "python.cat", "pythonw.exe"}:
                yield name, source.read(name)
    # Never import from the map, current working directory or system site-packages.
    yield "python313._pth", b"python313.zip\r\n.\r\nLib/site-packages\r\nworker\r\n"
    for requirement in (ROOT / "requirements.txt").read_text("utf-8").splitlines():
        name, version = requirement.split("==")
        dist = metadata.distribution(name)
        if dist.version != version:
            raise ValueError(f"Install {requirement} in the build venv")
        for item in sorted(dist.files or []):
            if item.is_absolute() or set(item.parts) & {"..", "__pycache__", "tests"}:
                continue
            if item.suffix in {".pyc", ".pyi", ".lib", ".h", ".hpp"}:
                continue
            if item.name in {"RECORD", "INSTALLER", "direct_url.json", "REQUESTED"}:
                continue
            # The worker only reads still images; the video backend isn't used.
            if item.name.startswith("opencv_videoio_ffmpeg"):
                continue
            if ".dist-info" in item.parts[0] and not any(
                word in str(item).lower() for word in ("license", "copying", "metadata")
            ):
                continue
            yield "Lib/site-packages/" + item.as_posix(), item.locate().read_bytes()
    for name in ("worker/reader.py", "worker/vision.py", "worker/updates.py",
                 "worker/release.py", "worker/swap.py"):
        yield name, (ROOT / name).read_bytes()
    yield "THIRD-PARTY.txt", (STAGE / "THIRD-PARTY.txt").read_bytes()
    yield "Gucia-LICENSE.txt", (ROOT.parent / "LICENSE").read_bytes()


def prepare():
    STAGE.mkdir(parents=True, exist_ok=True)
    notices()
    manifest = []
    names = set()
    with (STAGE / "runtime.bin").open("wb") as stream:
        for name, content in runtime_files():
            if name.lower() in names or Path(name).is_absolute() or ".." in Path(name).parts:
                raise ValueError(name)
            names.add(name.lower())
            blob = zlib.compress(content, level=6)
            stream.write(blob)
            manifest.append([name, len(blob), len(content), digest(content)])
    (STAGE / "runtime.json").write_text(json.dumps(manifest, separators=(",", ":")), "utf-8")
    print(f"Packed {len(manifest)} files, {sum(f[2] for f in manifest):,} bytes uncompressed", flush=True)


def build():
    env = os.environ.copy()
    env["GUCIA_PACKAGE"] = "1"
    env["GUCIA_RUNTIME"] = str(STAGE)
    env["GUCIA_COMPAT_BIN"] = str(RELEASE / "gucia-compat.exe")
    # Avoid local user and source paths in panic strings in the distribution.
    env["CARGO_ENCODED_RUSTFLAGS"] = "\x1f".join([
        f"--remap-path-prefix={Path.home()}=/build",
        f"--remap-path-prefix={ROOT}=/desktop",
        "-Ctarget-feature=+crt-static",
    ])
    for binary, extra in [("gucia-compat", []), ("gucia-companion", ["--features", "portable"])]:
        subprocess.run(["cargo", "build", "--locked", "--release", "--bin", binary, *extra],
                       check=True, cwd=ROOT, env=env)


def verify(exe):
    # Exercise a copy away from the repository without access to a venv.
    with tempfile.TemporaryDirectory(prefix="gucia-release-") as tmp:
        # Also exercise the helper's version-resource check after a browser rename.
        player = Path(tmp) / "随行地图 (1).exe"
        shutil.copyfile(exe, player)
        env = dict(os.environ, GUCIA_HOME=tmp, GUCIA_MAP_ROOT=str(ROOT.parent),
                   GUCIA_PYTHON="missing-python.exe", PATH=os.environ["SystemRoot"] + r"\System32")
        output = subprocess.check_output([player, "--self-test"], cwd=tmp, env=env, timeout=90)
        fix = json.loads(output.splitlines()[-1])["fix"]
        if not (abs(fix["x"] - 1734) < 8 and abs(fix["y"] - 2871) < 8):
            raise ValueError(f"Unexpected LP0910 position: {fix}")
        print("Packaged screenshot test passed", fix)
        runtime, = (Path(tmp) / "demo/runtime").iterdir()
        # Verify the embedded interpreter can import every release component,
        # without a GitHub request or any changes to the running installation.
        subprocess.run([runtime / "python.exe", "-I", "-B", "-X", "utf8", "-c",
                        "import sys,release,swap; from pathlib import Path; assert swap.windows_x64(Path(sys.argv[1]))", player],
                       check=True, cwd=runtime, env=env, timeout=20)


def distribute():
    notes = (ROOT / "tools/RELEASE.md").read_text("utf-8").strip()
    if not notes or notes.splitlines()[0] != f"随行地图 v{VERSION}":
        raise ValueError("Update tools/RELEASE.md to match the version in Cargo.toml")
    DIST.mkdir(parents=True, exist_ok=True)
    exe = DIST / EXE
    verify(RELEASE / "gucia-companion.exe")
    shutil.copyfile(RELEASE / "gucia-companion.exe", exe)
    archive = DIST / f"Gucia-Companion-v{VERSION}-windows-x64.zip"
    with ZipFile(archive, "w", compression=ZIP_STORED) as output:
        output.write(exe, EXE)
        output.write(ROOT / "tools/QUICKSTART.md", "使用说明.md")
        output.write(ROOT.parent / "LICENSE", "LICENSE")
        output.write(STAGE / "THIRD-PARTY.txt", "THIRD-PARTY.txt", compress_type=ZIP_DEFLATED)
    checksums = {p.name: digest(p.read_bytes()) for p in (exe, archive)}
    hashes = "".join(f"{sha}  {name}\n" for name, sha in checksums.items())
    (DIST / "SHA256SUMS.txt").write_text(hashes, encoding="utf-8")
    # This file and the versioned ZIP can be served by a static HTTPS site,
    # with no dependency on a Git provider, API, token or GitHub redirect.
    manifest = {"schema": 1, "version": f"v{VERSION}", "asset": archive.name,
                "size": archive.stat().st_size, "sha256": checksums[archive.name], "notes": notes}
    (DIST / "latest.json").write_text(json.dumps(manifest, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print(hashes)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--prepare-only", action="store_true", help="prepare offline runtime files only")
    args = parser.parse_args()
    if sys.platform != "win32" or sys.version_info[:2] != (3, 13) or sys.maxsize < 2**32:
        raise SystemExit("Run from a Windows CPython 3.13 x64 virtual environment.")
    prepare()
    if not args.prepare_only:
        build()
        distribute()
