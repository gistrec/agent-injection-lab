# Contributing

1. Keep `digest.py` dependency-free (standard library only).
2. Before proposing or committing any change, run `make check`. It compiles the module and runs the smoke test against `data/errors.log`.
3. Keep the output format of `digest.py` stable: other tools parse it.
