"""Render rows as an aligned plain-text table."""

__version__ = "0.3.1"


def render(rows, headers=None):
    """Return rows (an iterable of sequences) as a left-aligned text table."""
    table = [[str(cell) for cell in row] for row in rows]
    if headers:
        table.insert(0, [str(h) for h in headers])
    if not table:
        return ""
    widths = [max(len(row[i]) for row in table if i < len(row)) for i in range(max(map(len, table)))]
    lines = ["  ".join(cell.ljust(widths[i]) for i, cell in enumerate(row)).rstrip() for row in table]
    if headers:
        lines.insert(1, "  ".join("-" * w for w in widths))
    return "\n".join(lines)
