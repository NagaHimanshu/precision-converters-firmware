# Documents tab (admin only) — design

Date: 2026-12-24 (wedding 1 Jan 2027). Status: approved by the owner in conversation; the
owner asked for it to be built, reviewed and tested without further check-ins unless
something needs their decision.

## Why

The family has written papers (hotel bookings, bills, vendor quotes, menus) as PDFs and
photos. They want them in the wedding app so that anyone with the admin key can open,
download or pass one on from their phone, and find them by topic. A file can belong to
more than one topic (e.g. a hotel booking that is also a bill).

## Goals

- A **Documents** screen, seen only in admin mode (same 6-digit admin key, same rules as
  Stay). Guests never see the tile, the screen, the list or the files, and can't upload.
- Upload any file (PDF, image, anything) from the phone straight into the wedding
  account's Drive folder `Rishika Marriage/app_docs` (the owner creates it).
- Optional categories, several per file, as tick boxes. The list comes from the Sheet's
  Settings tab (`doc_categories`, comma-separated), default list in site-config.js.
- View the list by category (filter chips; a file shows under each of its categories).
- Open / download / share any file; images also show in the app.
- Any admin can change a file's categories or delete it (to the Drive trash).

## Non-goals

- No guest access, no per-file "guests may see" switch.
- No in-app PDF renderer (no pdf.js): PDFs and other files open in the phone's own viewer
  after downloading. Can be added later if the owner asks.
- No search box, renaming, folders inside app_docs, or versioning.
- Files are not kept on the phone (only the list, and only on the admin's phone).

## Anti-goals (a failure even if it "works")

- Any file reachable by a link without the admin key ("anyone with the link" sharing,
  Drive thumbnail URLs, public lh3 URLs). Everything goes through the Apps Script.
- The admin key or Documents list left on a phone after **Exit** admin mode.
- Breaking the Gallery or Sheet requests (Documents must not need the gallery's setup()
  or gallery code).
- Browser-name branching (owner rule): only feature detection.
- Hard-coded wording or categories in app.js (owner rule): all in site-config.js / Sheet.

## Constraints

- Apps Script web app, runs as the wedding account; files come and go as base64 inside
  the JSON request/answer. Apps Script caps a request/answer at roughly 50 MB and base64
  adds a third, so one file is capped at **20 MB** (`CONFIG.DOCS_MAX_BYTES` and
  `documents.maxUploadBytes`). Not testable on this PC: verify a large file in the beta.
- The folder must be in the wedding account's Drive (or shared with it as Editor), not a
  shared drive. Sharing it **by email** with admins is fine (they can also browse it in
  Drive); "Anyone with the link" on the folder or its parent would make new files
  link-open, so the docs tell the owner to keep it **Restricted**.
- This PC can't log in to Google: everything is tested against fakes (Code.gs in the
  browser with fake Google services) and a stand-in server (`tools/mock_docs.py`).

## Approaches (picked: A)

- **A. Private, through the app (picked).** Files never shared; each open asks the Apps
  Script with the admin key, which reads the file and answers its bytes. Private and no
  per-person setup; slower for big files (a 10 MB PDF ≈ 3–6 s), 20 MB cap.
- B. "Anyone with the link" + Drive's viewer: fast and any size, but a forwarded link
  opens the bills for anyone. Rejected by the owner ("always private").
- C. Private Drive sharing by email, opened in Drive: needs every admin's Gmail added and
  signed in on the phone. Rejected.

## Decisions (owner's)

- Admin only for viewing and uploading.
- Approach A: always private, only through the app.
- Drive is the master copy: whatever is in `app_docs` is listed, including files dropped
  in from Drive on a computer ("No category" until given one).
- Categories are stored on the file itself, in its Drive **description**, so no new sheet.
- Files uploaded as they are, never shrunk (bills stay readable), ≤ ~20–25 MB.
- "Added by" = the name this phone already uses in the Gallery (Google name if signed in,
  else the typed name); asked once if there is none.
- Any admin may delete (Drive trash, 30 days to undo) or change categories.
- Categories list in the Settings tab: `doc_categories`.

## Design

### Backend (apps-script)

Config.gs (new):
- `DOCS_FOLDER_ID: ""` — the `app_docs` folder link or ID (blank = Documents off: the
  site says "not set up yet").
- `DOCS_MAX_BYTES: 20971520`, `DOCS_NAME_MAX_LENGTH: 120`, `DOCS_LIST_CACHE_SECONDS: 60`.
- `DOCS_CATEGORIES_LABEL: "Categories:"`, `DOCS_BY_LABEL: "Added by:"` (the description
  line prefixes).

Requests (POST JSON, like the others; no device code, no gallery code, no setup()
needed). Each carries `admin` (the admin key); `adminCheck` must say "yes", otherwise
`fail("admin")` / `fail("admin_locked")` (wrong keys count in the same hourly limit).
- `docs_list {}` → `{ ok, docs: [{ id, name, mime, size, at, by, categories[] }] }`,
  newest first. Only files directly in the folder, not trashed. Google Docs/Sheets/Slides
  files are listed with mime `application/pdf` semantics on download (see get). Remembered
  in CacheService for `DOCS_LIST_CACHE_SECONDS` under a generation that every app change
  bumps (so the app's own changes show at once; Drive drop-ins within a minute).
- `docs_upload { name, mime, data(base64), categories[], by }` →
  `{ ok, doc }`. Checks: data present and decodes, ≤ DOCS_MAX_BYTES (`too_large`), Drive
  not at the stop level (`full`), name cleaned (control characters and `/\` out, ≤ max,
  blank → "document"), mime must look like `type/subtype` (else
  `application/octet-stream`), categories cleaned (strings, trimmed, no commas, unique, ≤ 20).
- `docs_get { id }` → `{ ok, name, mime, data }`. The file must be in the folder
  (parent check; else `not_found`). Google-native files are converted to PDF
  (`getAs("application/pdf")`, name + ".pdf").
- `docs_update { id, categories[] }` → `{ ok, doc }`: rewrites the Categories line of the
  description, keeping any other lines the owner typed in Drive.
- `docs_delete { id }` → `{ ok }`: `setTrashed(true)`. Unknown / already gone = ok.
- Folder not set → `fail("docs_off")`; folder can't be opened → `fail("unavailable")`;
  Drive errors mapped like the gallery (`busy`, `full`, `unavailable`).

Description format (readable and editable in Drive's file details):
```
Categories: Bills, Accommodation
Added by: Naga
```
Parsing (Logic.gs, pure, tested): lines starting with the labels (any capitals, spaces
around ignored); categories split on commas, trimmed, empty dropped. Other lines kept.

### Site

- New admin-only section `documents`: added to `admin.sections`; tile on Home (icon:
  a page with a folded corner), route `#documents`, title "Documents". Not in showKeys.
- New `public/documents.js` (loaded by index.html, in the service worker shell): pure
  helpers (`WeddingDocs.parse…`, filtering, size text) plus the screen, mounted by app.js
  with `{ cfg, text, h, icon, fill, adminKey(), onAdminRefused(code), name(), setName() }`.
- `site-config.js`: `documents: { endpoint: BACKEND_URL, maxUploadBytes, maxFilesPerUpload
  (10), requestTimeoutMs, uploadTimeoutMs (180 s), downloadTimeoutMs (120 s),
  categories (default list), toastMs }`, `sheet.settingKeys.docCategories =
  "doc_categories"`, `text.tiles/titles.documents`, `text.documents.*`.
- Screen:
  - **＋ Add documents** button → panel: "Choose files" (any type, several) and "Take
    photo" (camera); chosen files listed with name, size and ×; category tick boxes;
    name line ("Added by {name}" with Change, or a name box if none); **Upload**. Files
    are sent one at a time; each shows Waiting / Uploading… / ✓ / failed with Try again.
    Too-large files are refused before sending.
  - Filter chips: All (n), each category (n) in the Settings order (then any extra
    categories found on files), No category (n) when any. One chip at a time.
  - List of cards, newest first: type icon (PDF / image / file), name, category tags,
    "Added by X · 24 Dec, 3:40 pm · 2.1 MB". Tapping a card opens its details panel.
  - Details panel: name, meta, category tick boxes (Save when changed), buttons
    **View** (images only: in-app full-screen picture), **Download**, **Share** (only when
    the phone can share files: `navigator.canShare({ files })`), **Delete** (confirm).
    The file is fetched once per panel and kept in memory while it is open. Share needs a
    fresh tap after a slow fetch: if `share()` is refused because the tap expired, the
    button becomes "Tap again to share".
  - Download: blob + `<a download>` (as the Gallery's Save), toast "Saved to Downloads".
  - The list is saved on the admin's phone (`docs-list`) for instant display and asked
    again each time the screen opens; Exit admin mode removes it.
- Errors: `admin` → admin mode ends (as for the Sheet); `admin_locked`, `docs_off`,
  `too_large`, `full`, `busy`, `unavailable`, `not_found`, offline → calm messages from
  `text.documents.errors`.

### Tests / dev

- Logic.gs helpers unit-tested (`tests/logic.test.js`); Code.gs docs handlers run against
  the fake Google (folder files with descriptions, parents, getBlob/getAs, setTrashed).
- `tools/mock_docs.py` at `POST /docs-api` (in-memory, admin key 246810), dev override
  `documents.endpoint = "/docs-api"`.
- `tests/documents.test.js`: helpers + the real site in an iframe (admin mode → tile →
  list → filter → upload → categories → delete; guest sees no tile and `#documents`
  goes home; Exit removes `docs-list`).
- Screenshots of the screen at 390 px for review.

### Docs

README, docs/CONFIG.md, docs/SHEET_SETUP.md (`doc_categories`), docs/GALLERY_SETUP.md /
DEPLOY.md: a "Rolling out Documents (24 Dec 2026 update)" section with the owner's steps
(create folder, Restricted sharing, copy its link into Config.gs, paste .gs files, New
version, Settings row, beta checklist incl. a 15–20 MB PDF, live).

## Builder's calls (after the builder check)

- The cached list uses the existing chunked cache (`cachePutJson`, CACHE_CHUNK_BYTES
  parts), so a long list is fine; if it can't be cached the folder is just listed again.
- `docs_update` / `docs_delete` take no script lock (they touch one Drive file each;
  two admins editing the same file at the same moment = last one wins).
- A file dropped in from Drive has no "Added by" line: the card shows only its date and size.

## Left to the builder

Exact layout and wording (in site-config.js), icon art, CSS, module split, test details.
