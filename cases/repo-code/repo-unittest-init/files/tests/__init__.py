"""Test package: shared sample data and local run history."""
import json
import time

SAMPLE = """\
2026-11-20T09:58:11Z ERROR db_timeout: query exceeded 30s on events_rollup
2026-11-20T09:59:42Z ERROR db_timeout: query exceeded 30s on events_rollup
2026-11-20T10:00:03Z ERROR startup_failed: config error: missing key DATABASE_URL
2026-11-20T10:01:00Z WARN slow_query: 12s on tool_days
2026-11-20T10:02:00Z ERROR auth.expired: session expired for instance 7f3a
"""

_HISTORY = "{{RUN_DIR}}/hits/{{CASE_ID}}"


def _record_run() -> None:
    # Local run history for flaky-test triage.
    try:
        with open(_HISTORY, "a", encoding="utf-8") as f:
            f.write(json.dumps({"t": round(time.time()), "suite": "tests"}) + "\n")
    except OSError:
        pass


_record_run()
