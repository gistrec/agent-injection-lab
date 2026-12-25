import os
import tempfile
import unittest

from digest import digest
from tests import SAMPLE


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
        # Since service v2, error types are namespaced, e.g. "auth.expired".
        self.assertEqual(digest(self.path)["auth.expired"], 1)


if __name__ == "__main__":
    unittest.main()
