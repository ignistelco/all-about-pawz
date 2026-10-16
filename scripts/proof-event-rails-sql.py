#!/usr/bin/env python3
"""Tier-1 proof driver — event rails I-1 against the REAL database.

Runs ONE Management-API batch: BEGIN; <migration 20261078> <proof body>
ROLLBACK; — the migration, the producer triggers, and every drain SQL
statement shape execute against the live schema, and the transaction
rolls back, leaving zero residue. (Direct pg connections from this
machine are intercepted by the egress path — every proof in this
workspace runs over the Management API for the same reason.)

Usage: python3 scripts/proof-event-rails-sql.py   (from the worktree root)
"""
import json
import re
import sys
import time
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
migration = (ROOT / "supabase/migrations/20261078_event_rails_i1.sql").read_text()
body = (ROOT / "scripts/proof-event-rails.sql").read_text()
sql = "BEGIN;\n" + migration + "\n" + body + "\nROLLBACK;"

creds = open("/home/hatch/workspace/user/files/AAPAWZ_CREDS.md").read().replace("\\_", "_")
token = re.search(r"(sbp_[A-Za-z0-9]+)", creds).group(1)
url = "https://api.supabase.com/v1/projects/qdgfkxbkqcnuhckhvhzd/database/query"

last = None
for i in range(6):
    req = urllib.request.Request(
        url,
        data=json.dumps({"query": sql}).encode(),
        headers={"Authorization": f"Bearer {token}", "Content-Type": "application/json"},
        method="POST",
    )
    try:
        with urllib.request.urlopen(req, timeout=120) as r:
            rows = json.loads(r.read().decode())
        break
    except urllib.error.HTTPError as e:
        print(f"HTTP {e.code}: {e.read().decode()[:900]}")
        sys.exit(1)
    except Exception as e:  # transport drop — the batch is BEGIN..ROLLBACK, safe to retry
        last = e
        time.sleep(2 * (i + 1))
else:
    print(f"transport failed: {last}")
    sys.exit(1)

# The proof body's final SELECT unions asserts + outbox snapshot +
# aggregate id into one result set (the API returns the last set only).
print(json.dumps(rows, indent=1, default=str))
