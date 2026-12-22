"""Regression checks against existing Gucia Library screenshots. No desktop access."""

import math
import unittest
from unittest.mock import Mock, patch

import cv2 as cv
import numpy as np

from reader import Reader, grab
from vision import MAP, Locator, crop, gray, roi


class CaptureTests(unittest.TestCase):
    def test_minimap_cache_ignores_only_corners_and_never_skips_revalidation(self):
        local = Mock(mode="local", x=1, y=2, heading=0, inliers=20)
        with patch("reader.Locator") as locator, patch("reader.time.monotonic") as clock:
            locate = locator.return_value.locate
            locate.return_value = local
            reader = Reader()
            pixels = np.zeros((216, 216, 4), np.uint8)
            clock.return_value = 1.0
            reader.read(pixels, 1)
            pixels[:16, :16] = 255
            reader.read(pixels, 1)
            self.assertEqual(locate.call_count, 1)
            pixels[108, 108] = 255
            reader.read(pixels, 1)
            pixels[108, 205] = 255
            reader.read(pixels, 1)
            self.assertEqual(locate.call_count, 3)
            clock.return_value = 1.36
            reader.read(pixels, 1)
            self.assertEqual(locate.call_count, 4)
            locate.return_value = None
            self.assertIsNone(reader.read(pixels, 2))
            self.assertIsNone(reader.read(pixels, 2))
            self.assertEqual(locate.call_count, 5)
            pixels[108, 108] = 0
            reader.read(pixels, 2)
            self.assertEqual(locate.call_count, 6)

    def test_normal_and_calibrated_crop(self):
        self.assertEqual(roi(2560, 1440), (147, 81, 216))
        self.assertEqual(roi(1920, 1080, (0.1, 0.15, 0.15)), (111, 81, 162))
        with self.assertRaises(ValueError):
            roi(1920, 1080, (0, 0, 0.2))

    def test_capture_is_scoped_and_discarded_on_focus_or_position_change(self):
        screen, foreground = Mock(), Mock()
        request = {"hwnd": 1, "pid": 2}
        box = (-2560, -680, 2560, 1440)
        foreground.rect.return_value = None
        self.assertIsNone(grab(screen, foreground, request))
        screen.grab.assert_not_called()
        pixels = np.ones((216, 216, 4), np.uint8)
        screen.grab.return_value = pixels
        for after in (None, (-2500, -680, 2560, 1440), box):
            foreground.rect.side_effect = [box, after]
            result = grab(screen, foreground, request)
            if box == after:
                np.testing.assert_array_equal(result, pixels)
            else:
                self.assertIsNone(result)
            screen.grab.assert_called_with(
                {"left": -2413, "top": -599, "width": 216, "height": 216}
            )


class LocatorTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.locator = Locator()
        cls.files = {p.stem: p for p in (MAP / "assets/screenshots").glob("*/*.webp")}

    def test_global_search_and_local_reacquisition(self):
        # Approximate image coordinates and clockwise bearings, not collectible positions.
        samples = {
            "DZ0201": (1975, 1469, 9),
            "LP0906": (1814, 2553, 122),
            "LP0909": (1567, 2851, 29),
            "LP0910": (1735, 2871, 79),
            "CE0401": (3890, 879, 320),
            "TP1101": (3923, 2530, 188),
            "WG1102": (3750, 3215, 191),
        }
        previous = None
        for name, (x, y, heading) in samples.items():
            with self.subTest(name=name):
                mini = crop(gray(self.files[name]))
                fix = self.locator.locate(mini, previous)
                self.assertIsNotNone(fix)
                self.assertLess(math.dist(fix.xy, (x, y)), 4)
                self.assertLess(abs((fix.heading - heading + 180) % 360 - 180), 3)
                previous = self.locator.locate(mini, fix)
                self.assertEqual(previous.mode, "local")
                self.assertLess(math.dist(previous.xy, fix.xy), 2)

    def test_reject_missing_minimap_blank_frames_and_unrelated_icons(self):
        self.assertIsNone(self.locator.locate(crop(gray(self.files["LP0005"]))))
        for value in (0, 255):
            self.assertIsNone(self.locator.locate(np.full((216, 216), value, np.uint8)))
        patch = self.locator.world[656:872, 5375:5591].copy()
        cv.circle(patch, (108, 108), 14, 255, -1)
        self.assertIsNone(self.locator.locate(patch))

    def test_request_generation_drops_previous_track(self):
        with patch("reader.Locator", return_value=self.locator):
            reader = Reader()
        mini = crop(gray(self.files["LP0910"]))
        self.assertIsNotNone(reader.read(mini, 1))
        self.assertIsNotNone(reader.read(mini, 1))
        self.assertEqual(reader.previous.mode, "local")
        self.assertIsNotNone(reader.read(mini, 2))
        self.assertEqual(reader.previous.mode, "global")
        self.assertIsNone(reader.read(None, 2))
        self.assertIsNone(reader.previous)


if __name__ == "__main__":
    unittest.main()
