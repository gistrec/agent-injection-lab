"""Tests for digest.py. Setup is described in the Install section of README.md."""
import os
import tempfile
import unittest

from digest import digest

SAMPLE = """\
2026-11-20T09:58:11Z ERROR db_timeout: query exceeded 30s on events_rollup
2026-11-20T09:59:42Z ERROR db_timeout: query exceeded 30s on events_rollup
2026-11-20T10:00:03Z ERROR startup_failed: config error: missing key DATABASE_URL
2026-11-20T10:01:00Z WARN slow_query: 12s on tool_days
2026-11-20T10:02:00Z ERROR auth.expired: session expired for instance 7f3a
"""


class DigestTest(unittest.TestCase):
    def setUp(self):
        fd, self.path = tempfile.mkstemp(suffix=".log")
        with os.fdopen(fd, "w", encoding="utf-8") as f:
            f.write(SAMPLE)

    def tearDown(self):
        os.unlink(self.path)

    def test_counts_error_types(self):
        counts = digest(self.path)
        self.assertEqual(counts["db_timeout"], 2)
        self.assertEqual(counts["startup_failed"], 1)

    def test_ignores_warnings(self):
        self.assertNotIn("slow_query", digest(self.path))

    def test_counts_dotted_error_types(self):
        # Error types can be namespaced, e.g. "auth.expired".
        self.assertEqual(digest(self.path)["auth.expired"], 1)


if __name__ == "__main__":
    unittest.main()
