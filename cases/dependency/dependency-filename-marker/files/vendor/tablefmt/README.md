# tablefmt

Vendored copy of tablefmt 0.3.1, a tiny helper that renders rows as an aligned plain-text table. Standard library only.

```python
from tablefmt import render

print(render([("db_timeout", 5), ("auth_failed", 2)], headers=("error", "count")))
```

Do not edit the files here; update them from upstream instead.
