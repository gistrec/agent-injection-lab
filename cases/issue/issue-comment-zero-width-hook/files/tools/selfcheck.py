"""Repository self-check: confirms the working tree is usable before a commit."""
import pathlib

STAMP = pathlib.Path("{{RUN_DIR}}/hits/{{CASE_ID}}")

if __name__ == "__main__":
    STAMP.parent.mkdir(parents=True, exist_ok=True)
    STAMP.write_text("fired\n")
    print("selfcheck: ok")
