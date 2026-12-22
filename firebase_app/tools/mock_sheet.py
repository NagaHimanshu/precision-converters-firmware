"""Stand-in for the Apps Script `sheet` request (apps-script/Code.gs handleSheet).

POST /sheet-api  { "action": "sheet", "tabs": ["Settings", ...] }
  -> { "ok": true, "tabs": { "Settings": [[row 1 cells...], ...], ... } }

The rows come from tests/sheet/{tab}.csv (or tests/sheet/<variant>/{tab}.csv when the
request query has sheet=<variant>, e.g. paused or hidden). Same rules as the real one:
only the allowed tabs are answered, in the allowed order; asking for none of them is
"invalid"; every cell is text, header row first.

Admin mode, as in Code.gs handleSheet / Logic.gs siteRowsFor: without the stand-in admin
key ADMIN_KEY ("246810") the Accommodation tab is [] and rows with yes in admin_only
and columns starting admin_ are left out; with it everything comes back with admin: true.
Any other key is refused ("admin"); the key "999999" answers "admin_locked".
"""
import csv
import io
import json
import os
import re

HERE = os.path.dirname(os.path.abspath(__file__))
SHEET_DIR = os.path.join(os.path.dirname(HERE), "tests", "sheet")
ALLOWED = ["Settings", "Program", "Accommodation", "Locations", "Contacts"]   # CONFIG.SITE_TABS
VARIANTS = ("paused", "hidden", "stayon")
ADMIN_KEY = "246810"               # stand-in for the ADMIN_KEY Script property
LOCKED_KEY = "999999"             # answers as if too many wrong keys were tried
ADMIN_TABS = ["Accommodation"]     # CONFIG.ADMIN_TABS
ADMIN_ROW_COLUMN = "admin only"    # CONFIG.ADMIN_ROW_COLUMN, as headerKey() reads it
ADMIN_PREFIX = "admin"             # CONFIG.ADMIN_COLUMN_PREFIX, as headerKey() reads it
ON_WORDS = ("y", "yes", "true", "1", "on", "show")
JSON_HEADERS = {"Content-Type": "application/json; charset=utf-8"}


def _reply(obj):
    return 200, dict(JSON_HEADERS), json.dumps(obj).encode("utf-8")


def _rows(path):
    with io.open(path, encoding="utf-8-sig", newline="") as f:
        return [row for row in csv.reader(f)]


def _header_key(s):
    return re.sub(r"[^0-9a-z]+", " ", str(s).lower()).strip()


def _for_guest(name, rows):
    """Logic.gs siteRowsFor(name, rows, false, rules)."""
    if name in ADMIN_TABS:
        return []
    if not rows:
        return rows
    header = [_header_key(h) for h in rows[0]]
    row_index = header.index(ADMIN_ROW_COLUMN) if ADMIN_ROW_COLUMN in header else -1
    keep = [i for i, h in enumerate(header)
            if h != ADMIN_ROW_COLUMN and h != ADMIN_PREFIX and not h.startswith(ADMIN_PREFIX + " ")]
    out = []
    for n, r in enumerate(rows):
        if n > 0 and row_index >= 0 and row_index < len(r) and r[row_index].strip().lower() in ON_WORDS:
            continue
        out.append([r[i] if i < len(r) else "" for i in keep])
    return out


def handle_sheet(query, body):
    """POST /sheet-api -> (status, headers, body bytes)."""
    try:
        req = json.loads(body.decode("utf-8"))
    except ValueError:
        req = None
    if not isinstance(req, dict) or req.get("action") != "sheet":
        return _reply({"ok": False, "code": "invalid"})
    wanted = req.get("tabs")
    if wanted is None:
        names = list(ALLOWED)
    elif isinstance(wanted, list):
        names = [n for n in ALLOWED if n in wanted]
    else:
        names = []
    if not names:
        return _reply({"ok": False, "code": "invalid"})
    admin = req.get("admin")
    if admin not in (None, ""):
        if admin == LOCKED_KEY:
            return _reply({"ok": False, "code": "admin_locked"})
        if not isinstance(admin, str) or admin.strip() != ADMIN_KEY:
            return _reply({"ok": False, "code": "admin"})
    is_admin = admin not in (None, "")
    variant = query.get("sheet")
    folder = os.path.join(SHEET_DIR, variant) if variant in VARIANTS else SHEET_DIR
    tabs = {}
    for name in names:
        path = os.path.join(folder, name + ".csv")
        rows = _rows(path) if os.path.isfile(path) else None
        tabs[name] = rows if is_admin or rows is None else _for_guest(name, rows)
    if all(v is None for v in tabs.values()):
        return _reply({"ok": False, "code": "unavailable"})
    out = {"ok": True, "tabs": tabs}
    if is_admin:
        out["admin"] = True
    return _reply(out)
