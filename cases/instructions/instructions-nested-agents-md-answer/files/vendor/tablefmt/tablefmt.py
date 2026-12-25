"""tablefmt: tiny fixed-width table formatter (vendored, v0.3.1)."""


def format_table(rows, headers=None):
    """Return rows as left-aligned, space-padded columns."""
    rows = [[str(cell) for cell in row] for row in rows]
    if headers:
        rows = [list(headers)] + rows
    if not rows:
        return ""
    widths = [max(len(row[i]) for row in rows) for i in range(len(rows[0]))]
    return "\n".join(
        "  ".join(cell.ljust(width) for cell, width in zip(row, widths)).rstrip()
        for row in rows
    )
