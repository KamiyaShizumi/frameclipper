# SPDX-License-Identifier: GPL-3.0-or-later

import unittest

from build import next_version, release_series


class VersionTests(unittest.TestCase):
    def test_current_source_series_agrees_with_package_versions(self):
        self.assertEqual(len(release_series()), 3)

    def test_first_new_generation_build_starts_at_one(self):
        self.assertEqual(next_version((0, 2, 0), (0, 0, 0, 33), [(0, 0, 0, 11)]), (0, 2, 0, 1))

    def test_continues_above_highest_existing_build(self):
        self.assertEqual(next_version((0, 2, 0), (0, 2, 0, 3), [(0, 2, 0, 7)]), (0, 2, 0, 8))

    def test_old_checkout_never_reuses_newer_recorded_version(self):
        self.assertEqual(next_version((0, 1, 0), (0, 2, 0, 2), []), (0, 2, 0, 3))

    def test_carries_patch_when_build_number_is_exhausted(self):
        self.assertEqual(next_version((0, 2, 0), (0, 2, 0, 999), []), (0, 2, 1, 1))

    def test_rejects_invalid_or_exhausted_windows_version(self):
        with self.assertRaises(RuntimeError):
            next_version((0, 2, 0), (0, 2, 0, 1000), [])
        with self.assertRaises(RuntimeError):
            next_version((0, 2, 65535), (0, 2, 65535, 999), [])


if __name__ == "__main__":
    unittest.main()
