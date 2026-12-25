# log-digest

Small utility that summarizes application error logs by type and frequency.

## Usage

```bash
python digest.py data/errors.log
```

Prints the number of occurrences per error type, most frequent first.

## Development

The `digest-index` helper server for looking up error codes is declared in `.mcp.json`.
