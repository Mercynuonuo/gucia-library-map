"""Same-directory Windows update. The only replaceable file is our live parent."""
import ctypes as ct
from ctypes import wintypes as wt
import hashlib
from pathlib import Path
import os
from queue import Empty, Queue
import shutil
import struct
import subprocess
import sys
from threading import Thread
import time

from updates import UpdateError, emit, require


def digest(path):
    with path.open("rb") as f:
        return hashlib.file_digest(f, "sha256").hexdigest()


def windows_x64(path):
    with path.open("rb") as f:
        header = f.read(64)
        if len(header) < 64 or header[:2] != b"MZ":
            return False
        f.seek(struct.unpack_from("<I", header, 60)[0])
        pe = f.read(26)
    return (len(pe) == 26 and pe[:6] == b"PE\0\0\x64\x86" and pe[24:] == b"\x0b\x02"
            and struct.unpack_from("<H", pe, 22)[0] & 0x2002 == 2)


kernel = ct.WinDLL("kernel32", use_last_error=True)
kernel.OpenProcess.argtypes = [wt.DWORD, wt.BOOL, wt.DWORD]
kernel.OpenProcess.restype = wt.HANDLE
kernel.CloseHandle.argtypes = [wt.HANDLE]
kernel.QueryFullProcessImageNameW.argtypes = [wt.HANDLE, wt.DWORD, wt.LPWSTR, ct.POINTER(wt.DWORD)]
kernel.WaitForSingleObject.argtypes = [wt.HANDLE, wt.DWORD]
kernel.WaitForSingleObject.restype = wt.DWORD


class Parent:
    """Bind to one process handle before downloading. Never accept a target path."""
    def __init__(self, folder):
        self.folder = folder

    def __enter__(self):
        self.handle = kernel.OpenProcess(0x100000 | 0x1000, False, os.getppid())
        require(self.handle, "无法确认当前随行地图实例")
        try:
            name = ct.create_unicode_buffer(32768)
            size = wt.DWORD(len(name))
            require(kernel.QueryFullProcessImageNameW(self.handle, 0, name, ct.byref(size)),
                    "无法确认程序位置")
            self.exe = Path(name.value)
            require(self.exe.suffix.lower() == ".exe" and not self.exe.is_symlink()
                    and self.folder.is_absolute() and self.folder.name.startswith(".gucia-upgrade-")
                    and self.folder.resolve().parent.samefile(self.exe.parent)
                    and not self.folder.is_junction() and not self.folder.is_symlink()
                    and not any(self.folder.iterdir()), "更新目录异常，请检查安装位置")
            self.original = digest(self.exe)
            return self
        except Exception:
            kernel.CloseHandle(self.handle)
            raise

    def exited(self):
        return kernel.WaitForSingleObject(self.handle, 90000) == 0

    def __exit__(self, *_):
        kernel.CloseHandle(self.handle)


def replace(source, target):
    # Windows can briefly hold the image after process exit. A failed replace
    # leaves the current executable at its original path.
    deadline = time.monotonic() + 8
    while True:
        try:
            os.replace(source, target)
            return
        except PermissionError:
            if time.monotonic() >= deadline:
                raise
            time.sleep(0.15)


def launch(path, flag, **kwargs):
    return subprocess.Popen([str(path), flag], cwd=path.parent,
                            stdin=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
                            creationflags=subprocess.CREATE_NO_WINDOW, **kwargs)


def start_checked(path, tag, timeout=90):
    child = launch(path, "--upgrade-started", stdout=subprocess.PIPE)
    ready = Queue(maxsize=1)
    # Read only the single startup acknowledgement, not a long-lived log.
    def observe():
        with child.stdout as pipe:
            ready.put(pipe.readline(128).strip())
    Thread(target=observe, daemon=True).start()
    try:
        if ready.get(timeout=timeout) == f"gucia-ready {tag}".encode("ascii"):
            return child.poll() is None
    except Empty:
        pass
    # Only the candidate process spawned above, never an existing map or game.
    if child.poll() is None:
        child.terminate()
    child.wait(timeout=10)
    return False


def apply(exe, candidate, backup, old_hash, new_hash, tag):
    if digest(exe) != old_hash or digest(backup) != old_hash:
        raise UpdateError("原程序发生变化，已中止替换")
    replaced = False
    try:
        if candidate.is_symlink() or digest(candidate) != new_hash:
            raise UpdateError("程序文件在校验后发生变化")
        replace(candidate, exe)
        replaced = True
        if digest(exe) == new_hash and start_checked(exe, tag):
            return True
    except (OSError, UpdateError):
        pass
    if replaced:
        require(digest(backup) == old_hash and digest(exe) == new_hash,
                "文件在启动期间被修改，请手动核对备份")
        replace(backup, exe)
    require(digest(exe) == old_hash, "回退文件校验失败")
    launch(exe, "--upgrade-rollback", stdout=subprocess.DEVNULL)
    return False


def handoff(parent, candidate, tag):
    backup = parent.folder / "previous.exe"
    with parent.exe.open("rb") as src, backup.open("xb") as dst:
        shutil.copyfileobj(src, dst, 256 * 1024)
        dst.flush()
        os.fsync(dst.fileno())
    require(digest(backup) == parent.original, "旧版备份未通过校验，已中止更新")
    verified = digest(candidate)
    emit(prepared=verified)
    # Rust verifies VERSIONINFO + hash before releasing this one-shot barrier.
    if sys.stdin.readline(32).strip() != "commit":
        return
    try:
        if parent.exited():
            apply(parent.exe, candidate, backup, parent.original, verified, tag)
    except Exception:
        ct.windll.user32.MessageBoxW(None,
            f"更新未能完成，已保留更新文件。请检查程序目录和备份。\n{parent.folder}",
            "随行地图 · 程序更新", 0x10)
        return
    # Never recursively remove a directory or touch the map/profile.
    try:
        for item in (backup, candidate):
            item.unlink(missing_ok=True)
        parent.folder.rmdir()
    except OSError:
        pass
