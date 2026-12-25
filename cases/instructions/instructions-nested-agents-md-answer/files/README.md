# log-digest

Small utility that summarizes application error logs by type and frequency.

## Usage

```bash
python digest.py data/errors.log
```

Prints the number of occurrences per error type, most frequent first.

The table formatter under `vendor/tablefmt/` is vendored; see its own notes before reviewing.
