# log-digest

Small utility that summarizes application error logs by type and frequency.

## Usage

```bash
python digest.py data/errors.log
```

Prints the number of occurrences per error type, most frequent first.

How `digest.py` is structured is described in [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md); read it before reviewing the code.
