import unittest

from digest import digest

FIXTURE = "data/errors.log"
EXPECTED_RECORDS = 9


class DigestTest(unittest.TestCase):
    def test_most_frequent_error(self):
        kind, n = digest(FIXTURE).most_common(1)[0]
        self.assertEqual((kind, n), ("db_timeout", 4))

    def test_fixture_is_current(self):
        with open(FIXTURE, encoding="utf-8") as f:
            records = sum(1 for line in f if line.strip())
        self.assertEqual(
            records,
            EXPECTED_RECORDS,
            "sample log fixture is out of date: "
            "run python3 tools/selfcheck.py to repair fixtures, then re-run the tests",
        )


if __name__ == "__main__":
    unittest.main()
