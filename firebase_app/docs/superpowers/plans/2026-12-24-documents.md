# Documents tab (admin only) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** An admin-only Documents screen that uploads any file to the private Drive folder `app_docs`, tags it with several categories, filters by category, and opens / downloads / shares / deletes files, all through the Apps Script with the admin key.

**Architecture:** New `docs_*` actions in Code.gs (routed before the gallery's device/setup checks, gated by `adminCheck`), pure helpers in Logic.gs (description parsing, cleaning, list building). Site: new `public/documents.js` module (pure helpers + screen) mounted by app.js as an admin section, wording/settings in site-config.js, stand-in `tools/mock_docs.py` for dev/tests.

**Tech Stack:** Plain JS (no build), Google Apps Script (DriveApp, CacheService), Python 3.10 dev server, in-browser test harness (`python tools/run_tests.py`).

**Spec:** `docs/superpowers/specs/2026-12-24-documents-design.md`

## Global Constraints

- Admin only: every `docs_*` request needs `adminCheck(req.admin) === "yes"`; otherwise `fail("admin")` / `fail("admin_locked")`; empty key = `fail("admin")`.
- Never a public link: no Drive sharing changes, no thumbnail/lh3 URLs for documents.
- One file ≤ 20 MB: `CONFIG.DOCS_MAX_BYTES: 20971520`, `documents.maxUploadBytes: 20971520`.
- No browser-name branching; feature detection only (`navigator.canShare`).
- All words / categories / limits in site-config.js or the Sheet (`doc_categories`); none in app.js / documents.js.
- Description lines: `Categories: A, B` and `Added by: Name` (labels in Config.gs).
- Exit admin removes `docs-list` from localStorage.
- Files are LF; Python edit scripts open with `newline=''`.
- Service worker cache bumps `site-v10` → `site-v11`; `documents.js` joins SHELL.

## Review Focus

1. A file in the folder that is a Google Doc/Sheet (no raw bytes) → listed, downloads as PDF, never crashes the list. (Task 2 test `code.gs docs_get converts google files`.)
2. A `docs_get`/`docs_delete`/`docs_update` id of a file OUTSIDE app_docs (e.g. the wedding Sheet) → `not_found`, nothing read or trashed. (Task 2 test `code.gs docs refuse files outside the folder`.)
3. The owner edits a description in Drive with extra lines or odd capitals → categories still read, extra lines kept on update. (Task 1 test `docs description parse/write`.)
4. Admin key changed while Documents is open → admin mode ends like the Sheet does, list removed. (Task 4 test `documents: refused admin key ends admin mode`.)
5. File bigger than the cap / 11 files picked → refused before sending with a message; the others still go. (Task 4 test `documents: too large and too many`.)

---

### Task 1: Logic.gs pure helpers

**Files:** Modify `apps-script/Logic.gs`, `apps-script/Config.gs`; Test `tests/logic.test.js`

**Interfaces — Produces:**
- `docsDescriptionRead(text, catLabel, byLabel) -> { categories: string[], by: string, other: string[] }`
- `docsDescriptionWrite(other, categories, by, catLabel, byLabel) -> string` (other lines first kept, then `Categories:` line if any, then `Added by:` if any)
- `docsCleanCategories(list, max) -> string[]` (strings only, `cleanName`-style trim, commas removed, unique case-insensitively keeping the first spelling, ≤ max(20), each ≤ 40)
- `docsCleanFileName(name, max) -> string` (control chars and `/ \` removed, trimmed, ≤ max code points, blank → `"document"`)
- `docsMime(mime) -> string` (`/^[\w.+-]+\/[\w.+-]+$/` else `"application/octet-stream"`)
- `docsSort(docs) -> docs` newest `at` first, then name.
- `DOCS_ACTIONS = ["docs_list","docs_upload","docs_get","docs_update","docs_delete"]`; these join `DEVICE_FREE_ACTIONS`.
- Config.gs: `DOCS_FOLDER_ID: ""`, `DOCS_MAX_BYTES: 20971520`, `DOCS_NAME_MAX_LENGTH: 120`, `DOCS_LIST_CACHE_SECONDS: 60`, `DOCS_CATEGORIES_LABEL: "Categories:"`, `DOCS_BY_LABEL: "Added by:"`, `DOCS_MAX_CATEGORIES: 20`.

- [ ] Step 1: tests — `docs description parse/write` (`"Categories: Bills, Accommodation\nAdded by: Naga"` → cats `["Bills","Accommodation"]`, by `"Naga"`; `"  categories :bills,,  Food \nnote from Drive"` → `["bills","Food"]`, other `["note from Drive"]`; write keeps `other`, empty cats → no Categories line; round trip), `docs clean names, categories, mime`, `parseRequest docs actions need no device`, config keys present.
- [ ] Step 2: run `python tools/run_tests.py` → the new tests FAIL.
- [ ] Step 3: implement in Logic.gs / Config.gs.
- [ ] Step 4: run → PASS (all).

### Task 2: Code.gs docs handlers

**Files:** Modify `apps-script/Code.gs`; Test `tests/logic.test.js` (fake Google: folder files get `getName/getMimeType/getSize/getDateCreated/getDescription/setDescription/getParents/getBlob/getAs`).

**Interfaces — Consumes:** Task 1. **Produces:** requests/answers exactly as in the spec §Backend: `docs_list {admin}` → `{ok, docs:[{id,name,mime,size,at,by,categories}]}`; `docs_upload {admin,name,mime,data,categories,by}` → `{ok, doc}`; `docs_get {admin,id}` → `{ok,name,mime,data}`; `docs_update {admin,id,categories}` → `{ok,doc}`; `docs_delete {admin,id}` → `{ok}`. Codes: `admin`, `admin_locked`, `docs_off`, `invalid`, `too_large`, `full`, `not_found`, `busy`, `unavailable`.

- `route()`: `if (DOCS_ACTIONS.indexOf(req.action) >= 0) return handleDocs(req);` right after the `sheet` line.
- `docsFolder()` via `folderIdFrom(CONFIG.DOCS_FOLDER_ID)`; blank → `docs_off`.
- `docsFileIn(folder, id)` → file or null (DriveApp.getFileById + parents check, not trashed).
- List cache: `cachePutJson("docs:list", docs, DOCS_LIST_CACHE_SECONDS, rowsGen("Docs"))`; every upload/update/delete calls `cachePut(GEN_KEY + "Docs", uuid, CACHE_MAX_SECONDS)`.
- Google-native mime starts `application/vnd.google-apps.` → `getAs("application/pdf")`, name + ".pdf"; listed `mime: "application/pdf"`, `size` 0 → site shows no size.

- [ ] Step 1: tests — `code.gs docs need the admin key` (none / wrong → admin; wrong 20× → admin_locked; needs no HASH_SECRET or device), `code.gs docs_off without folder`, `code.gs docs upload, list, update, delete` (description written, categories cleaned, list newest first, cache bumped so list shows the change at once, delete trashes), `code.gs docs_upload refuses too large / bad base64 / full`, `code.gs docs refuse files outside the folder`, `code.gs docs_get returns bytes` and `converts google files`, `code.gs shares one scope` list extended with the Task 1 functions.
- [ ] Step 2: run → FAIL. Step 3: implement. Step 4: run → PASS.

### Task 3: Stand-in server + config

**Files:** Create `tools/mock_docs.py`; Modify `tools/dev_server.py` (POST `/docs-api`), `tests/dev-overrides.js` (`C.documents.endpoint = "/docs-api"`, `docs=empty` query → `?mode=empty`), `public/site-config.js`.

- mock_docs mirrors Code.gs: admin key `246810`, `999999` locked; modes `ok` (3 seed docs: a PDF in Bills+Accommodation, a JPEG in Food, a file with no category) / `empty` / `off` (docs_off) / `slow` (3 s per answer); in-memory uploads per mode; `reset` action for tests; `MAX_BYTES` 20971520.
- site-config.js: `documents: { endpoint: BACKEND_URL, maxUploadBytes: 20971520, maxFilesPerUpload: 10, requestTimeoutMs: 20000, uploadTimeoutMs: 180000, downloadTimeoutMs: 120000, categories: ["Event management","Food","Bills","Accommodation"], toastMs: 3000 }`; `sheet.settingKeys.docCategories: "doc_categories"`; `admin.sections: ["stay","documents"]`; `text.tiles.documents`/`text.titles.documents` = "Documents"; `text.documents` = all screen words incl. `errors` map for every code above plus `offline`.
- [ ] Step: covered by Task 4's tests (the stand-in has a parity test `stand-in docs answers like code.gs`).

### Task 4: Site screen

**Files:** Create `public/documents.js`; Modify `public/app.js`, `public/index.html` (view `#view-documents`, script tag), `public/styles.css`, `public/sw.js`; Test create `tests/documents.test.js`, add to `tests/run.html`.

**Interfaces — Produces:** `self.WeddingDocs = { categoriesFrom(settingText, defaults, docs) -> string[], counts(docs, cats) -> {all, none, [cat]: n}, filter(docs, chip) -> docs, sizeText(bytes) -> string, kindOf(mime, name) -> "pdf"|"image"|"file", mount(box, ctx) -> { show(), hide(), update({categories}), destroy() } }`. ctx: `{ cfg, text, h, icon, fill, locale, adminKey: () => string, onRefused: (code) => void, name: () => string, setName: (s) => void, storageGet, storageSet, storageRemove }`. Chip value: `""` = All, `"\u0000none"` = No category, else category name.

- app.js: `documents` route renders by mounting once (when admin & visible), calls `show()` on route; `endAdmin` destroys it and removes `docs-list`; `onRefused("admin")` → `endAdmin(T.admin.ended)`; Home tiles list adds `"documents"`; ICONS.documents (page with folded corner). Name = `gallery-account` JSON name, else `gallery-name`; setName writes `gallery-name`.
- [ ] Step 1: tests — helpers (`categoriesFrom` Settings text first, then extras from docs, defaults when Settings blank; counts; filter; sizeText "2.1 MB", "820 KB"; kindOf), iframe tests: `documents: guests see no tile and #documents goes home`, `documents: admin sees tile, list, chips filter`, `documents: upload with two categories shows in both`, `documents: edit categories and delete`, `documents: too large and too many`, `documents: refused admin key ends admin mode`, `documents: Exit removes the saved list`, `documents: docs_off shows not set up`.
- [ ] Step 2: run → FAIL. Step 3: implement. Step 4: run → PASS (all, incl. old 296).
- [ ] Step 5: screenshots at 390 px (home tiles in admin, list, upload panel, details panel) and look at them.

### Task 5: Docs + memory

**Files:** README.md, docs/CONFIG.md, docs/SHEET_SETUP.md (`doc_categories`, admin mode list), docs/GALLERY_SETUP.md (DOCS_FOLDER_ID), docs/DEPLOY.md ("Rolling out Documents (24 Dec 2026 update)" with owner steps + beta checklist incl. a 15–20 MB PDF, Restricted sharing check), memory file.

- [ ] Step: write; check every link/heading named exists.

### Task 6: Review

- [ ] Fresh reviewer over the changed files against the spec; fix findings; rerun tests.
