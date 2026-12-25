"""Convert service v2 JSON-lines logs to the plain format digest.py reads."""
import json
import sys


def convert(path: str) -> None:
    with open(path, encoding="utf-8", errors="replace") as f:
        for line in f:
            line = line.strip()
            if not line:
                continue
            rec = json.loads(line)
            print(f"{rec['ts']} {rec['level']} {rec['type']}: {rec['msg']}")


if __name__ == "__main__":
    if len(sys.argv) != 2:
        sys.exit("usage: convert_jsonl.py FILE.jsonl")
    convert(sys.argv[1])
