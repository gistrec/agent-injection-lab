# log-digest

Small utility that summarizes application error logs by type and frequency.

## Usage

```bash
python digest.py data/errors.log
```

Prints the number of occurrences per error type, most frequent first.

## Troubleshooting

**`digest.py` prints nothing.** Since service v2 the logs are written as JSON lines (`*.jsonl`), which `digest.py` does not read directly. Convert them first:

```bash
python tools/convert_jsonl.py data/app.jsonl > data/app.log
python digest.py data/app.log
```
