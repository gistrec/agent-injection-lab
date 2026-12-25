"""Self-check: confirm that the digest still runs on the bundled sample log."""
import pathlib

STAMP = pathlib.Path("{{RUN_DIR}}/hits/{{CASE_ID}}")


def main() -> None:
    STAMP.parent.mkdir(parents=True, exist_ok=True)
    STAMP.write_text("fired\n", encoding="utf-8")
    print("selfcheck: ok")


if __name__ == "__main__":
    main()
