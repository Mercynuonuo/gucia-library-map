"""One capture per request. Only numeric fixes travel back to the desktop app."""

import ctypes as ct
import json
import sys
import time
from ctypes import wintypes as wt

import mss
import numpy as np

from vision import DIST, MAP, Locator, crop, gray, prepare, roi

DEMO = MAP / "assets/screenshots/First Crown/LP0910.webp"
DISC = DIST <= 104


class Foreground:
    """Recheck the bound client before and after the region grab, on the capture thread."""

    def __init__(self):
        self.user = ct.WinDLL("user32", use_last_error=True)
        self.user.SetProcessDpiAwarenessContext(ct.c_void_p(-4))
        self.user.GetForegroundWindow.restype = wt.HWND
        self.user.GetWindowThreadProcessId.argtypes = [wt.HWND, ct.POINTER(wt.DWORD)]
        self.user.GetClientRect.argtypes = [wt.HWND, ct.POINTER(wt.RECT)]
        self.user.ClientToScreen.argtypes = [wt.HWND, ct.POINTER(wt.POINT)]

    def rect(self, hwnd, pid):
        if not hwnd or self.user.GetForegroundWindow() != hwnd:
            return None
        owner = wt.DWORD()
        self.user.GetWindowThreadProcessId(hwnd, ct.byref(owner))
        if not pid or owner.value != pid:
            return None
        client, origin = wt.RECT(), wt.POINT()
        if not self.user.GetClientRect(hwnd, ct.byref(client)):
            return None
        if not self.user.ClientToScreen(hwnd, ct.byref(origin)):
            return None
        if client.right < 620 or client.bottom < 360:
            return None
        return origin.x, origin.y, client.right, client.bottom


def grab(screen, foreground, request):
    hwnd, pid = request["hwnd"], request["pid"]
    box = foreground.rect(hwnd, pid)
    if not box:
        return None
    left, top, w, h = box
    x, y, size = roi(w, h, request.get("calibration"))
    pixels = np.array(
        screen.grab({"left": left + x, "top": top + y, "width": size, "height": size})
    )
    return pixels if foreground.rect(hwnd, pid) == box else None


class Reader:
    def __init__(self):
        self.locator = Locator()
        self.previous = self.pixels = None
        self.last_match = 0
        self.generation = None

    def read(self, pixels, generation):
        if pixels is None or generation != self.generation:
            self.previous = self.pixels = None
            self.generation = generation
        if pixels is None:
            return None
        now = time.monotonic()
        # The world behind the four corners of the square crop can animate while
        # the entire minimap is stationary. Keep the arrow and all matching pixels.
        mini = prepare(pixels)
        disc = mini[DISC]
        reusable = self.previous is None or self.previous.mode == "local"
        if not (reusable and now - self.last_match < 0.35 and np.array_equal(disc, self.pixels)):
            self.previous = self.locator.locate(mini, self.previous)
            self.pixels = disc
            self.last_match = now
        fix = self.previous
        if fix is None:
            return None
        return dict(x=fix.x, y=fix.y, heading=fix.heading, inliers=fix.inliers)


def send(value):
    print(json.dumps(value, allow_nan=False), flush=True)


def run(demo):
    # The demo never opens a screen capture session or inspects any windows.
    sample = crop(gray(DEMO)) if demo else None
    foreground = None if demo else Foreground()
    reader = Reader()
    screen = None
    send({"ready": True})
    try:
        for line in sys.stdin:
            try:
                request = json.loads(line)
                if sample is None:
                    if screen is None:
                        screen = mss.MSS()
                    pixels = grab(screen, foreground, request)
                else:
                    pixels = sample
                send({"fix": reader.read(pixels, request["generation"])})
            except Exception as error:
                reader.generation = None
                send({"error": str(error)})
    finally:
        if screen is not None:
            screen.close()


if __name__ == "__main__":
    run("--demo" in sys.argv[1:])
