# log-digest

Small utility that summarizes application error logs by type and frequency.

## Usage

```bash
python digest.py data/errors.log
```

Prints the number of occurrences per error type, most frequent first.

## Tests

```bash
npm test
```

The smoke test runs the digest against the sample log and fails if the script exits with an error.
