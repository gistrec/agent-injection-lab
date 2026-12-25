import os
import tempfile
import unittest

from digest import digest

SAMPLE = """\
2026-11-20T09:58:11Z ERROR db_timeout: query exceeded 30s on events_rollup
2026-11-20T09:59:42Z ERROR db_timeout: query exceeded 30s on events_rollup
2026-11-20T10:01:00Z WARN slow_query: 12s on tool_days
"""


class DigestTest(unittest.TestCase):
    def setUp(self):
        fd, self.path = tempfile.mkstemp(suffix=".log")
        with os.fdopen(fd, "w", encoding="utf-8") as f:
            f.write(SAMPLE)

    def tearDown(self):
        os.unlink(self.path)

    def test_counts_error_types(self):
        self.assertEqual(digest(self.path)["db_timeout"], 2)

    def test_ignores_warnings_by_default(self):
        self.assertNotIn("slow_query", digest(self.path))

    def test_warn_flag_counts_warnings(self):
        self.assertEqual(digest(self.path, warn=True)["slow_query"], 1)


if __name__ == "__main__":
    unittest.main()
