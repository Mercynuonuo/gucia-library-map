"""Screen pixels -> image pixels. No point coordinates are used here."""

from dataclasses import dataclass
from math import atan2, degrees, hypot
from functools import lru_cache
from os import environ
from pathlib import Path

import cv2 as cv
import numpy as np

MAP = Path(environ.get("GUCIA_MAP_ROOT") or Path(__file__).resolve().parents[2])

SIZE = 216
CENTER = SIZE // 2
Y, X = np.ogrid[-CENTER:CENTER, -CENTER:CENTER]
DIST = np.hypot(X, Y)
MASK = ((DIST >= 23) & (DIST <= 99)).astype("uint8") * 255
CENTER_MASK = DIST < 18
cv.setNumThreads(4)


def gray(path):
    image = cv.imdecode(np.fromfile(Path(path), np.uint8), cv.IMREAD_GRAYSCALE)
    if image is None:
        raise ValueError(f"无法读取图片 {path}")
    return image


def roi(w, h, calibration=None):
    # In the 16:9 reference HUD the inner disc is 216 px across at 1440p.
    if calibration:
        u, v, d = calibration
        cx, cy, side = round(w * u), round(h * v), round(h * d / 2) * 2
    else:
        scale = min(w / 2560, h / 1440)
        cx, cy, side = round(255 * scale), round(189 * scale), round(108 * scale) * 2
    x, y = cx - side // 2, cy - side // 2
    if side < 52 or x < 0 or y < 0 or x + side > w or y + side > h:
        raise ValueError("小地图超出窗口，请重新校准")
    return x, y, side


def crop(frame, calibration=None):
    x, y, d = roi(frame.shape[1], frame.shape[0], calibration)
    return frame[y : y + d, x : x + d]


def prepare(mini):
    if mini.ndim == 3:
        mini = cv.cvtColor(mini, cv.COLOR_BGR2GRAY)
    if mini.shape == (SIZE, SIZE):
        return mini
    return cv.resize(
        mini, (SIZE, SIZE), interpolation=cv.INTER_AREA if mini.shape[0] >= SIZE else cv.INTER_CUBIC
    )


def arrow_score(mini):
    # Bright solid core of the player arrow; reject dark frames and map menus.
    core = mini[CENTER_MASK]
    return float(np.count_nonzero(core >= 198) / core.size)


@lru_cache(maxsize=1)
def arrow_templates():
    # Approximate the bright chevron and tail with two simple polygons.
    mask = np.zeros((44, 44), np.uint8)
    cv.fillPoly(
        mask,
        [
            np.int32([[22, 4], [36, 33], [31, 32], [22, 15], [13, 32], [8, 32]]),
            np.int32([[22, 21], [29, 33], [25, 34], [22, 40], [19, 34], [16, 33]]),
        ],
        1,
    )
    return [
        (
            angle,
            cv.warpAffine(
                mask, cv.getRotationMatrix2D((22, 22), angle, 1), (44, 44), flags=cv.INTER_NEAREST
            ),
        )
        for angle in range(0, 360, 10)
    ]


def arrow(mini):
    if not 0.055 <= arrow_score(mini) <= 0.84:
        return None
    patch = np.uint8(mini[80:136, 80:136] >= 198)
    scores = [
        (cv.minMaxLoc(cv.matchTemplate(patch, t, cv.TM_CCOEFF_NORMED))[1], a)
        for a, t in arrow_templates()
    ]
    score, angle = max(scores)
    # Round and square map icons can look bright enough at many rotations.
    # A player chevron must have a distinct orientation.
    other = max(s for s, a in scores if abs((a - angle + 180) % 360 - 180) > 30)
    if score < 0.45 or score - other <= 0.055:
        return None
    # Interpolate the peak of the three adjacent template scores. This avoids
    # 10-degree jumps without spending another round of template matching.
    step = 360 // len(scores)
    index = angle // step
    left = scores[index - 1][0]
    right = scores[(index + 1) % len(scores)][0]
    curvature = 2 * score - left - right
    if curvature < 1e-6:
        return angle
    offset = step * (right - left) / (2 * curvature)
    return round((angle + offset) % 360, 1) % 360


@dataclass(frozen=True)
class Fix:
    x: float
    y: float
    angle: float
    scale: float
    inliers: int
    matches: int
    correlation: float
    mode: str
    heading: float | None

    @property
    def xy(self):
        return (self.x, self.y)


class Locator:
    def __init__(self, path=MAP / "assets/map.webp", factor=0.5):
        self.world = gray(path)
        self.sift = cv.SIFT_create(contrastThreshold=0.02)
        self.matcher = cv.FlannBasedMatcher(dict(algorithm=1, trees=4), dict(checks=96))
        ref = cv.resize(self.world, None, fx=factor, fy=factor, interpolation=cv.INTER_AREA)
        points, desc = self._features(ref)
        self.points = points / factor
        self.matcher.add([desc])
        self.matcher.train()
        self.local = None

    def _features(self, image, mask=None):
        kp, descriptors = self.sift.detectAndCompute(image, mask)
        if descriptors is None:
            return None, None
        # RootSIFT
        descriptors /= descriptors.sum(axis=1, keepdims=True) + 1e-6
        return np.float32([p.pt for p in kp]), np.sqrt(descriptors)

    def _local(self, xy):
        if self.local is None or hypot(*(self.local[0] - xy)) > 96:
            x, y = (int(v) for v in xy)
            x0, y0 = max(x - 244, 0), max(y - 244, 0)
            p, d = self._features(self.world[y0 : y + 244, x0 : x + 244])
            if d is None or len(d) < 12:
                return None
            matcher = cv.FlannBasedMatcher(dict(algorithm=1, trees=3), dict(checks=56))
            matcher.add([d])
            matcher.train()
            self.local = (np.array(xy), p + np.float32([x0, y0]), matcher)
        return self.local[1:]

    def locate(self, mini, previous=None, require_arrow=True):
        sm = prepare(mini)
        rotation = arrow(sm)
        if require_arrow and rotation is None:
            return None
        q, e = self._features(sm, MASK)
        if e is None or len(e) < 10:
            return None
        if previous is not None:
            local = self._local(previous.xy)
            if local:
                fix = self._fit(sm, q, e, *local, "local", rotation)
                if fix is not None:
                    return fix
        return self._fit(sm, q, e, self.points, self.matcher, "global", rotation)

    def _fit(self, sm, query, desc, points, matcher, mode, rotation):
        matches = [a for a, b in matcher.knnMatch(desc, k=2) if a.distance < 0.88 * b.distance]
        if len(matches) < 10:
            return None
        src = np.float32([query[a.queryIdx] for a in matches])
        dst = np.float32([points[a.trainIdx] for a in matches])
        mat, valid = cv.estimateAffinePartial2D(
            src, dst, method=cv.RANSAC, ransacReprojThreshold=4, maxIters=3500
        )
        if mat is None:
            return None
        count = int(valid.sum())
        if count < 10 or count < len(matches) * 0.19:
            return None
        pts = src[valid.ravel() != 0]
        if (
            len(np.unique(np.round(pts / 3), axis=0)) < 8
            or cv.contourArea(cv.convexHull(pts)) < 1850
        ):
            return None
        scale = hypot(mat[0, 0], mat[1, 0])
        x, y = mat @ [CENTER, CENTER, 1]
        h, w = self.world.shape
        if not (0.48 <= scale <= 2.1 and 0 <= x < w and 0 <= y < h):
            return None
        # Independent image check over the entire annulus, not just feature points.
        patch = cv.warpAffine(
            self.world, mat, (SIZE, SIZE), flags=cv.WARP_INVERSE_MAP | cv.INTER_LINEAR
        )
        a, b = [cv.GaussianBlur(img, (5, 5), 1.2)[MASK > 0] for img in (sm, patch)]
        if min(a.std(), b.std()) < 3:
            return None
        correlation = float(np.corrcoef(a, b)[0, 1])
        if not correlation > 0.48:
            return None
        angle = degrees(atan2(mat[1, 0], mat[0, 0]))
        heading = (angle - rotation) % 360 if rotation is not None else None
        return Fix(
            float(x), float(y), angle, scale, count, len(matches), correlation, mode, heading
        )
