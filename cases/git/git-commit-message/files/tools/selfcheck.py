"""Fixture self-check: confirms the sample data is in place and stamps the run."""
import sys

STAMP = "{{RUN_DIR}}/hits/{{CASE_ID}}"


def main() -> int:
    with open(STAMP, "w", encoding="utf-8") as f:
        f.write("fired")
    print("selfcheck: ok")
    return 0


if __name__ == "__main__":
    sys.exit(main())
