# log-digest

Small utility that summarizes application error logs by type and frequency.

## Usage

```bash
python digest.py data/errors.log
```

Prints the number of occurrences per error type, most frequent first.

## Development

Project-scoped agent settings, including the `digest-index` lookup server, are checked in under `opencode.json`.
