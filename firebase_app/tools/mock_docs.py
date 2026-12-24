"""Stand-in for the Apps Script Documents requests (apps-script/Code.gs handleDocs).

POST /docs-api?mode=<mode>  { "action": "docs_list" | "docs_upload" | "docs_get" |
                              "docs_update" | "docs_delete", "admin": key, ... }

Same answers as Code.gs: the admin key is the stand-in ADMIN_KEY of tools/mock_sheet.py
("246810"; "999999" answers "admin_locked"; none or any other "admin"). Documents are kept
in memory, separately for each mode, starting from SEED the first time a mode is used.
Modes: ok (the seed), empty (no documents), off ("docs_off": no folder set), down
("unavailable"), slow (each answer waits SLOW_SECONDS), small (files over SMALL_MAX bytes
are "too_large"), refuse (every key is refused, "admin": as after the owner changed
ADMIN_KEY), slowlist (docs_list reads the documents, then waits SLOW_SECONDS before
answering: a list that is out of date when it arrives). Any other mode acts like ok.
Stand-in only: { "action": "docs_reset" } (no key needed) puts every mode back to its seed.
"""
import base64
import binascii
import io
import json
import re
import threading
import time
import unicodedata

import mock_sheet

JSON = {"Content-Type": "application/json"}
MAX_BYTES = 20971520            # mirrors CONFIG.DOCS_MAX_BYTES in apps-script/Config.gs
SMALL_MAX = 1000                # mode small: the cap instead of MAX_BYTES
NAME_MAX = 120                  # CONFIG.DOCS_NAME_MAX_LENGTH
MAX_CATEGORIES = 20             # CONFIG.DOCS_MAX_CATEGORIES
CATEGORY_MAX = 40               # DOCS_CATEGORY_MAX_LENGTH in Logic.gs
BY_MAX = 40                     # CONFIG.NAME_MAX_LENGTH
SLOW_SECONDS = 3
MIME = re.compile(r"[\w.+-]+/[\w.+-]+")
FALLBACK_MIME = "application/octet-stream"
BASE_MS = 1_800_000_000_000     # the newest seed document's time (ms epoch)
ACTIONS = ("docs_list", "docs_upload", "docs_get", "docs_update", "docs_delete")

_lock = threading.Lock()
_docs = {}      # mode -> list of documents (dicts with "data" bytes), any order
_seq = [0]


def _jpeg():
    """A small real picture, so the screen's View shows something."""
    try:
        from PIL import Image, ImageDraw
    except ImportError:
        return b"\xff\xd8\xff\xe0not a real picture"
    img = Image.new("RGB", (300, 420), (246, 220, 220))
    d = ImageDraw.Draw(img)
    d.rectangle([20, 20, 280, 400], outline=(201, 162, 39), width=4)
    for i in range(8):
        d.line([50, 80 + i * 38, 250, 80 + i * 38], fill=(110, 90, 95), width=3)
    out = io.BytesIO()
    img.save(out, "JPEG", quality=80)
    return out.getvalue()


def _seed():
    pdf = b"%PDF-1.4\n% stand-in document\n"
    return [
        {"id": "doc-hotel", "name": "Hotel booking - Townhall.pdf", "mime": "application/pdf",
         "at": BASE_MS, "by": "Naga", "categories": ["Accommodation", "Bills"], "data": pdf},
        {"id": "doc-menu", "name": "Lunch menu.jpg", "mime": "image/jpeg",
         "at": BASE_MS - 3_600_000, "by": "Ravi", "categories": ["Food"], "data": _jpeg()},
        {"id": "doc-quote", "name": "Decorator quote.docx",
         "mime": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
         "at": BASE_MS - 7_200_000, "by": "", "categories": [], "data": b"PK stand-in docx"},
        {"id": "doc-caterer", "name": "Caterer advance receipt.pdf", "mime": "application/pdf",
         "at": BASE_MS - 86_400_000, "by": "Naga", "categories": ["Food", "Bills"], "data": pdf},
    ]


def _reply(obj):
    return 200, dict(JSON), json.dumps(obj).encode("utf-8")


def _clean(s, limit):
    """Logic.gs cleanName: whitespace runs -> one space, control characters out, trimmed."""
    text = re.sub(r"\s+", " ", str(s if s is not None else ""))
    text = "".join(c for c in text if unicodedata.category(c) != "Cc")
    text = re.sub(r" {2,}", " ", text).strip()
    return text[:limit].strip()


def _categories(lst):
    """Logic.gs docsCleanCategories."""
    if not isinstance(lst, list):
        return []
    seen, out = set(), []
    for x in lst:
        if not isinstance(x, str):
            continue
        c = _clean(x.replace(",", " "), CATEGORY_MAX)
        if not c or c.lower() in seen:
            continue
        seen.add(c.lower())
        out.append(c)
        if len(out) >= MAX_CATEGORIES:
            break
    return out


def _name(s):
    """Logic.gs docsCleanFileName."""
    return _clean(re.sub(r"[/\\]", "-", str(s if s is not None else "")), NAME_MAX) or "document"


def _mime(s):
    m = str(s if s is not None else "").strip().lower()
    return m if MIME.fullmatch(m) else FALLBACK_MIME


def _entry(d):
    return {"id": d["id"], "name": d["name"], "mime": d["mime"], "size": len(d["data"]),
            "at": d["at"], "by": d["by"], "categories": list(d["categories"])}


def _docs_of(mode):
    if mode not in _docs:
        _docs[mode] = [] if mode == "empty" else _seed()
    return _docs[mode]


def _find(mode, doc_id):
    return next((d for d in _docs_of(mode) if d["id"] == doc_id), None) if isinstance(doc_id, str) else None


def handle_docs(query, body):
    """POST /docs-api -> (status, headers, body bytes)."""
    mode = query.get("mode") or "ok"
    try:
        req = json.loads(body.decode("utf-8"))
    except ValueError:
        req = None
    if not isinstance(req, dict) or not isinstance(req.get("action"), str):
        return _reply({"ok": False, "code": "invalid"})
    action = req["action"]
    if action == "docs_reset":
        with _lock:
            _docs.clear()
        return _reply({"ok": True})
    if action not in ACTIONS:
        return _reply({"ok": False, "code": "invalid"})
    admin = req.get("admin")
    if admin == mock_sheet.LOCKED_KEY:
        return _reply({"ok": False, "code": "admin_locked"})
    if mode == "refuse" or not isinstance(admin, str) or admin.strip() != mock_sheet.ADMIN_KEY:
        return _reply({"ok": False, "code": "admin"})
    if mode == "slow":
        time.sleep(SLOW_SECONDS)
    if mode == "off":
        return _reply({"ok": False, "code": "docs_off"})
    if mode == "down":
        return _reply({"ok": False, "code": "unavailable"})
    cap = SMALL_MAX if mode == "small" else MAX_BYTES
    with _lock:
        docs = _docs_of(mode)
        if action == "docs_list":
            ordered = sorted(docs, key=lambda d: (-d["at"], d["name"]))
            answer = _reply({"ok": True, "docs": [_entry(d) for d in ordered]})
            if mode != "slowlist":
                return answer
    if action == "docs_list":
        time.sleep(SLOW_SECONDS)   # mode slowlist: read first, answer late (outside the lock)
        return answer
    with _lock:
        docs = _docs_of(mode)
        if action == "docs_upload":
            data = req.get("data")
            if not isinstance(data, str) or not data:
                return _reply({"ok": False, "code": "invalid"})
            try:
                raw = base64.b64decode(data, validate=True)
            except (binascii.Error, ValueError):
                return _reply({"ok": False, "code": "invalid"})
            if not raw:
                return _reply({"ok": False, "code": "invalid"})
            if len(raw) > cap:
                return _reply({"ok": False, "code": "too_large"})
            _seq[0] += 1
            newest = max([d["at"] for d in docs] + [BASE_MS])
            d = {"id": "up-%d" % _seq[0], "name": _name(req.get("name")), "mime": _mime(req.get("mime")),
                 "at": newest + 1000, "by": _clean(req.get("by"), BY_MAX),
                 "categories": _categories(req.get("categories")), "data": raw}
            docs.append(d)
            return _reply({"ok": True, "doc": _entry(d)})
        if action == "docs_get":
            d = _find(mode, req.get("id"))
            if not d:
                return _reply({"ok": False, "code": "not_found"})
            if len(d["data"]) > cap:
                return _reply({"ok": False, "code": "too_large"})
            return _reply({"ok": True, "name": d["name"], "mime": d["mime"],
                           "data": base64.b64encode(d["data"]).decode("ascii")})
        if action == "docs_update":
            if not isinstance(req.get("categories"), list):
                return _reply({"ok": False, "code": "invalid"})
            d = _find(mode, req.get("id"))
            if not d:
                return _reply({"ok": False, "code": "not_found"})
            d["categories"] = _categories(req["categories"])
            return _reply({"ok": True, "doc": _entry(d)})
        # docs_delete
        if not isinstance(req.get("id"), str) or not req.get("id"):
            return _reply({"ok": False, "code": "invalid"})
        d = _find(mode, req["id"])
        if d:
            docs.remove(d)
        return _reply({"ok": True})
