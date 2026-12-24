/* Gallery backend: the web app (Google Apps Script).

   What is here: doPost (every request from the site: the wedding Sheet's tabs and the
   Gallery), doGet (a health check), the request handlers, small adapters around Google's services (Sheets, Drive, cache, lock, mail,
   script properties), and setup(), which the owner runs once from the editor.
   The rules themselves live in Logic.gs (no Google services, tested in the browser);
   the settings live in Config.gs (private).

   The owner pastes Config.gs, Logic.gs, Code.gs and appsscript.json into the Apps Script
   editor of the wedding account and deploys it as a web app (execute as me, anyone).

   Every request answers JSON: { ok: true, ... } or { ok: false, code }, never an error
   page. Reads need no lock; every write runs under the script lock.

   All .gs files share one global scope and Apps Script may load them in any order:
   nothing at the top level here may use Logic.gs or Config.gs names or call a Google
   service. */

// Script Properties (set by setup()).
const PROP_SECRET = "HASH_SECRET";       // the salt for hash(); never logged, never in code
const PROP_FOLDER = "FOLDER_ID";         // photos folder made by setup()
const PROP_DATA_SHEET = "DATA_SHEET_ID"; // private data spreadsheet made by setup()
const PROP_LAST_WARN = "lastWarnDate";   // day the "storage nearly full" email was last sent
// Script Properties the owner types in by hand (Project Settings > Script properties). They
// are read on every request, so a change works at once (no new version needed).
const PROP_ADMIN_KEY = "ADMIN_KEY";      // admin mode's key; blank = admin mode off
const PROP_GALLERY_KEY = "GALLERY_KEY";  // the gallery code(s), comma-separated; blank = no code
// Cache keys.
const ROWS_KEY = "rows:";                // + tab: "rows:{tab}:n" (head), "rows:{tab}:{i}" (parts)
const GEN_KEY = "gen:";                  // + tab: changes on every write to that tab (see readRows)
const WARM_TABS = ["Photos", "Hearts", "Devices"];   // the lists every request reads
const SITE_KEY = "site:";                // + tab: the wedding Sheet tab as remembered rows (see readSiteTab)
const SITE_GEN = "site";                 // their one fixed "generation": they simply expire (SITE_CACHE_SECONDS)
const UPLOADS_OPEN_KEY = "settings:uploadsOpen";
const ADMIN_TRIES_KEY = "tries:admin";   // wrong admin keys this hour (all phones together)
const CODE_TRIES_KEY = "tries:code:";    // + device hash: wrong gallery codes this hour
const TRIES_SECONDS = 3600;              // how long wrong tries are counted
const CODE_TRIES_ALL_KEY = "tries:code:all";   // wrong gallery codes this hour, all phones together
const CODE_OK_KEY = "code:ok:";          // + device hash: the gallery code let this phone in lately
const CODE_OK_SECONDS = 21600;           // how long "lately" is (6 hours, the cache's longest)
const TRIES_LOCK_WAIT_MS = 3000;         // waiting for the lock to count a wrong try
const STORAGE_KEY = "storage:numbers";   // JSON { used, limit } in bytes
// What Drive's "storage full" error is remembered as: 100% used.
const DRIVE_FULL = { used: 1, limit: 1 };
// The only kind of photo accepted (from the site <-> backend contract).
const JPEG_MIME = "image/jpeg";
const MS_PER_HOUR = 3600000;
const MS_PER_SECOND = 1000;
// Apps Script stops any run (a request or the trigger) after 6 minutes.
const MAX_RUN_MS = 360000;
// Drive search for the files in a folder that are not in the trash.
const LIVE_FILES_QUERY = "trashed = false";
const BYTES_PER_GB = 1073741824;
// Utilities.formatDate patterns: photo file names, and the day for "once a day".
const FILE_STAMP_FORMAT = "yyyyMMdd-HHmmss";
const DAY_FORMAT = "yyyy-MM-dd";
// Longest time Apps Script's cache keeps anything, in seconds.
const CACHE_MAX_SECONDS = 21600;
// Every hash starts with a letter, so a sheet cell never begins with "-" (read as a formula).
const HASH_PREFIX = "h";
// The function the time trigger runs.
const SYNC_FUNCTION = "syncDeletions";
// Google account IDs are hashed as "g:" + ID (never kept as they are).
const ACCOUNT_PREFIX = "g:";
const HTTP_OK = 200;
// Documents: the folder's list in the cache, and the "tab" name of its generation (see
// readRows: every change made through the app gives the list a new one).
const DOCS_LIST_KEY = "docs:list";
const DOCS_GEN = "Docs";
// Config.gs settings the Documents need (an older Config.gs without them = Documents off).
const DOCS_SETTINGS = ["DOCS_FOLDER_ID", "DOCS_MAX_BYTES", "DOCS_NAME_MAX_LENGTH", "DOCS_MAX_CATEGORIES",
  "DOCS_LIST_CACHE_SECONDS", "DOCS_CATEGORIES_LABEL", "DOCS_BY_LABEL"];

// Things looked up once per request (Apps Script starts fresh for every request).
const EXEC = { props: null, spreadsheet: null, wedding: null, dirty: {} };

/* ---------- web app entry points ---------- */

function doGet() {
  return reply({ ok: true, service: "gallery" });
}

function doPost(e) {
  try {
    return reply(route(e && e.postData ? e.postData.contents : null));
  } catch (err) {
    console.error("Gallery request failed:", err && err.stack ? err.stack : String(err));
    return reply(fail("unavailable"));
  }
}

function reply(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}

function route(body) {
  const req = parseRequest(body);
  if (!req) return fail("invalid");
  // The site's wedding data needs neither a phone code nor the gallery's setup().
  if (req.action === "sheet") return handleSheet(req);
  // The Documents screen (admin only) needs the admin key, not a phone code or setup().
  if (DOCS_ACTIONS.indexOf(req.action) >= 0) return handleDocs(req);
  const handler = handlerFor(req.action);
  if (!handler) return fail("invalid");
  const missing = missingSetup();
  if (missing) {
    console.error("Gallery is not set up (" + missing + " missing): run setup() once in the Apps Script editor.");
    return fail("unavailable");
  }
  const deviceHash = hash(req.device);
  const refused = galleryCodeRefusal(req.key, deviceHash);
  if (refused) return fail(refused);
  return handler(req, viewerOf(deviceHash));
}

// "" when the gallery may be used: no code is set (GALLERY_KEY blank) or the request's
// code is one of them. Otherwise "key" (no code, or a wrong one), "tries" (too many wrong
// codes this hour: from this phone, or from all phones together, see below) or "busy"
// (a wrong code that couldn't be counted just now). A request with no code at all (a
// phone that hasn't been given the code yet) is not counted as a wrong try.
//
// Against guessing: the phone code is made up by the phone, so someone guessing can send
// a new one with every guess. Wrong codes are therefore also counted for all phones
// together; past GALLERY_TRIES_ALL_PER_HOUR only phones the code already let in (in the
// last CODE_OK_SECONDS) get in, every other phone is told "tries" whatever it sends, until
// an hour passes with fewer wrong codes. Wrong codes are counted under the lock, so
// guesses sent at the same moment all count.
function galleryCodeRefusal(given, deviceHash) {
  const stored = prop(PROP_GALLERY_KEY);
  if (!stored.trim()) return "";
  const triesKey = CODE_TRIES_KEY + deviceHash;
  if ((Number(cacheGet(triesKey)) || 0) >= CONFIG.GALLERY_TRIES_PER_HOUR) return "tries";
  const okKey = CODE_OK_KEY + deviceHash;
  const known = cacheGet(okKey) === "1";
  const allCap = CONFIG.GALLERY_TRIES_ALL_PER_HOUR;   // missing (an older Config.gs) = no such cap
  const tooMany = () => allCap > 0 && (Number(cacheGet(CODE_TRIES_ALL_KEY)) || 0) >= allCap;
  if (!known && tooMany()) return "tries";
  if (galleryCodeOk(given, stored)) {
    if (!known) cachePut(okKey, "1", CODE_OK_SECONDS);
    return "";
  }
  if (!keyText(given)) return "key";
  return countWrongTry(() => {
    const tries = Number(cacheGet(triesKey)) || 0;   // again, under the lock
    if (tries >= CONFIG.GALLERY_TRIES_PER_HOUR || (!known && tooMany())) return "tries";
    cachePut(triesKey, String(tries + 1), TRIES_SECONDS);
    cachePut(CODE_TRIES_ALL_KEY, String((Number(cacheGet(CODE_TRIES_ALL_KEY)) || 0) + 1), TRIES_SECONDS);
    return "key";
  });
}

// The admin key sent with a Sheet request: "" (none sent: a guest), "yes" (right key),
// "admin" (wrong key, or admin mode is off), "admin_locked" (too many wrong keys this
// hour, from any phone: even the right key waits for the hour to end) or "busy" (a wrong
// key that couldn't be counted just now).
function adminCheck(given) {
  if (given === undefined || given === null || given === "") return "";
  const locked = () => (Number(cacheGet(ADMIN_TRIES_KEY)) || 0) >= CONFIG.ADMIN_TRIES_PER_HOUR;
  if (locked()) return "admin_locked";
  if (adminKeyOk(given, prop(PROP_ADMIN_KEY))) return "yes";
  return countWrongTry(() => {
    if (locked()) return "admin_locked";   // again, under the lock
    cachePut(ADMIN_TRIES_KEY, String((Number(cacheGet(ADMIN_TRIES_KEY)) || 0) + 1), TRIES_SECONDS);
    return "admin";
  });
}

// Runs count() (reads and raises a wrong-tries counter, gives the answer) under the script
// lock, so that guesses sent at the same moment can't all read the same count. Lock not
// had in time = "busy": the guess is neither counted nor answered.
function countWrongTry(count) {
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(TRIES_LOCK_WAIT_MS)) return "busy";
  try {
    return count();
  } finally {
    lock.releaseLock();
  }
}

function handlerFor(action) {
  const handlers = {
    list: handleList,
    heart: handleHeart,
    upload: handleUpload,
    delete: handleDelete,
    link: handleLink,
    unlink: handleUnlink,
  };
  return Object.prototype.hasOwnProperty.call(handlers, action) ? handlers[action] : null;
}

/* ---------- handlers ---------- */

// { tabs?, admin? } -> { ok, tabs: { name: rows }, admin? }: the wedding Sheet's tabs (only
// those on CONFIG.SITE_TABS) as rows of text, header row first. A tab that can't be read is
// null, so the site keeps its saved copy of that one. Guests get no admin-only tabs (an
// empty [] instead), rows or columns (siteRowsFor); a request with the right admin key
// gets everything and admin: true. A wrong admin key is refused as a whole ("admin" /
// "admin_locked"), so the admin's phone keeps what it has. Nothing is written.
function handleSheet(req) {
  const wanted = siteTabsWanted(req.tabs, CONFIG.SITE_TABS);
  if (!wanted) return fail("invalid");
  const admin = adminCheck(req.admin);
  if (admin !== "" && admin !== "yes") return fail(admin);   // admin, admin_locked or busy
  const isAdmin = admin === "yes";
  const rules = {
    adminTabs: CONFIG.ADMIN_TABS || [],
    rowColumn: CONFIG.ADMIN_ROW_COLUMN || "",
    columnPrefix: CONFIG.ADMIN_COLUMN_PREFIX || "",
  };
  const tabs = {};
  let any = false;
  wanted.forEach((name) => {
    // A guest's admin-only tab isn't even read.
    const hidden = !isAdmin && rules.adminTabs.indexOf(name) >= 0;
    const rows = hidden ? [] : readSiteTab(name);
    tabs[name] = rows ? siteRowsFor(name, rows, isAdmin, rules) : null;
    if (rows && !hidden) any = true;
  });
  if (!any) return fail("unavailable");
  const out = { ok: true, tabs: tabs };
  if (isAdmin) out.admin = true;
  return out;
}

// One tab of the wedding Sheet as rows of text, from the cache when it has them; null if
// the tab can't be read. Rows are remembered for SITE_CACHE_SECONDS.
function readSiteTab(name) {
  const hit = cacheGetJson(SITE_KEY + name, SITE_GEN);
  if (hit) return hit;
  try {
    if (!EXEC.wedding) EXEC.wedding = SpreadsheetApp.openById(CONFIG.WEDDING_SHEET_ID);
    const sheet = EXEC.wedding.getSheetByName(name);
    if (!sheet) throw new Error("tab " + name + " not found");
    // Display values: the text exactly as the Sheet shows it (dates, numbers, phone numbers).
    const rows = siteRows(sheet.getDataRange().getDisplayValues());
    cachePutJson(SITE_KEY + name, rows, CONFIG.SITE_CACHE_SECONDS, SITE_GEN);
    return rows;
  } catch (err) {
    console.warn("Wedding Sheet tab " + name + " unreadable:", String(err));
    return null;
  }
}

// { cursor?, limit, mine? } -> one page of photos, newest first, plus the album's state.
function handleList(req, viewer) {
  const limit = Number(req.limit);
  if (!(limit >= 1)) return fail("invalid");
  let photos = buildPhotos(readRows("Photos"), readRows("Hearts"), viewer);
  if (req.mine === true) photos = photos.filter((p) => p.mine);
  const page = pageOf(photos, req.cursor, limit, CONFIG.PAGE_SIZE_MAX);
  return {
    ok: true,
    photos: page.photos,
    next: page.next,
    total: photos.length,
    uploadsOpen: uploadsOpen(),
    full: albumFull(),
    account: viewer.accountHash ? { name: viewer.name || "" } : null,
  };
}

// { id, on } -> this phone's heart on that photo is on / off. Safe to repeat.
function handleHeart(req, viewer) {
  if (typeof req.id !== "string" || !req.id || typeof req.on !== "boolean") return fail("invalid");
  if (!readRows("Photos").some((r) => r.id === req.id && !r.deleted)) return fail("invalid");
  return withLock(() => {
    const hearts = readRows("Hearts", true);
    const change = applyHeart(hearts, req.id, viewer.deviceHash, req.on);
    let count = hearts.filter((h) => h.id === req.id).length;
    if (change.add) {
      addRow("Hearts", { id: req.id, deviceHash: viewer.deviceHash, at: Date.now() });
      count++;
    }
    if (change.removeIndex >= 0) {
      removeRow("Hearts", hearts[change.removeIndex].row);
      count--;
    }
    return { ok: true, hearts: count, hearted: req.on };
  });
}

// { name, mime, data (base64 JPEG) } -> the new photo. Cheap checks first. The file is
// made outside the lock (a Drive write takes seconds; hearts must not wait for it); only
// its row is added under the lock.
function handleUpload(req, viewer) {
  if (!uploadsOpen()) return fail("paused");
  const storage = storageNow();
  const level = storageLevel(storage);
  if (level === "stop") {
    maybeWarnOwner(storage);
    return fail("full");
  }
  if (level === "warn") maybeWarnOwner(storage);

  if (req.mime !== JPEG_MIME || typeof req.data !== "string" || !req.data) return fail("invalid");
  let bytes;
  try {
    bytes = Utilities.base64Decode(req.data);
  } catch (err) {
    return fail("invalid");
  }
  if (bytes.length > CONFIG.MAX_PHOTO_BYTES) return fail("too_large");
  if (!isJpeg(bytes)) return fail("invalid");

  const now = Date.now();
  if (countRecent(readRows("Photos"), viewer.deviceHash, now - MS_PER_HOUR) >= CONFIG.RATE_LIMIT_PER_HOUR) {
    return fail("rate_limited");
  }

  const folder = photosFolder();
  const fileName = photoFileName(Utilities.formatDate(new Date(now), timeZone(), FILE_STAMP_FORMAT), Utilities.getUuid());
  const blob = Utilities.newBlob(bytes, JPEG_MIME, fileName);
  const row = {
    id: "", at: now, by: uploaderName(req, viewer),
    deviceHash: viewer.deviceHash, accountHash: viewer.accountHash || "", deleted: false,
  };
  let file;
  try {
    file = folder.createFile(blob);
  } catch (err) {
    const code = driveErrorCode(err && err.message);
    if (!code) throw err;
    console.warn("Gallery: Drive refused the photo (" + code + "):", String(err));
    if (code === "full") {
      // Remembered for a while, so lists show the album full and other uploads stop early.
      cachePut(STORAGE_KEY, JSON.stringify(DRIVE_FULL), CONFIG.STORAGE_CACHE_SECONDS);
      maybeWarnOwner(storage && storage.limit > 0 ? { used: storage.limit, limit: storage.limit } : null);
    }
    return fail(code);
  }
  row.id = file.getId();
  let saved = false;
  try {
    return withLock(() => {
      addRow("Photos", row);
      saved = true;
      return { ok: true, photo: buildPhotos([row], [], viewer)[0] };
    });
  } finally {
    // No row (lock busy, or the write failed) = never shown: move the file to the trash.
    // (Trashed files still count against Drive storage until the trash is emptied.)
    if (!saved) {
      try {
        file.setTrashed(true);
      } catch (e) {
        console.warn("Gallery: could not trash " + row.id + ":", String(e));
      }
    }
  }
}

// { id } -> the photo is in the Drive trash (the owner can still get it back for 30 days)
// and gone from everyone's gallery. Safe to repeat: an unknown or already deleted photo
// is done. Only the phone that added it, or a phone linked to the same Google account,
// may delete it. The Drive call runs outside the lock; only the row is changed under it.
function handleDelete(req, viewer) {
  if (typeof req.id !== "string" || !req.id) return fail("invalid");
  const row = photoRowOf(req.id);
  // Hidden by the sync is not enough: deleting makes it permanent (the file may come back).
  if (!row || row.deleted === true) return { ok: true };
  if (!canDelete(row, viewer)) return fail("forbidden");
  try {
    DriveApp.getFileById(req.id).setTrashed(true);
  } catch (err) {
    const message = err && err.message;
    if (!driveNotFound(message)) {
      console.warn("Gallery: could not trash " + req.id + ":", String(err));
      return fail(driveErrorCode(message) === "busy" ? "busy" : "unavailable");
    }
    // Already deleted for good in Drive: only the row is left to mark.
  }
  return withLock(() => {
    const fresh = readRows("Photos", true).find((r) => r.id === req.id);
    if (fresh && fresh.deleted !== true) setDeleted(fresh.row, true);
    return { ok: true };
  });
}

// { idToken } -> this phone is linked to the Google account the token is for: from now on
// every request from it acts as that account (Photos by me, delete, the name on uploads),
// and its photos not yet on an account join it. The token is checked with Google first,
// outside the lock; nothing from it is trusted unless checkTokenInfo() accepts it. Only a
// hash of the account ID and the cleaned display name are kept (never the email, the
// raw ID or the token; the token is never logged). Blank GOOGLE_CLIENT_ID = sign-in off.
// linked = how many of this phone's photos still in the gallery joined the account.
function handleLink(req, viewer) {
  if (typeof req.idToken !== "string" || !req.idToken) return fail("invalid");
  if (!CONFIG.GOOGLE_CLIENT_ID) {
    console.warn("Gallery sign-in refused: CONFIG.GOOGLE_CLIENT_ID is blank.");
    return fail("signin_failed");
  }
  const who = checkTokenInfo(googleTokenInfo(req.idToken), CONFIG.GOOGLE_CLIENT_ID, Math.floor(Date.now() / MS_PER_SECOND));
  if (!who) return fail("signin_failed");
  const account = { accountHash: hash(ACCOUNT_PREFIX + who.sub), name: cleanName(who.name, CONFIG.NAME_MAX_LENGTH) };
  return withLock(() => {
    const device = readRows("Devices", true).find((d) => d.deviceHash === viewer.deviceHash);
    if (device) {
      setCell("Devices", device.row, "accountHash", account.accountHash);
      setCell("Devices", device.row, "name", cellText(account.name));
      setCell("Devices", device.row, "linkedAt", Date.now());
    } else {
      addRow("Devices", { deviceHash: viewer.deviceHash, accountHash: account.accountHash, name: account.name, linkedAt: Date.now() });
    }
    let linked = 0;
    readRows("Photos", true).forEach((r) => {
      if (r.deviceHash !== viewer.deviceHash || r.accountHash) return;
      setCell("Photos", r.row, "accountHash", account.accountHash);
      if (!r.deleted) linked++;
    });
    return { ok: true, account: { name: account.name }, linked: linked };
  });
}

// {} -> this phone is no longer linked to a Google account. Its photos keep their
// account, so they stay "mine" on the account's other phones. Safe to repeat.
function handleUnlink(req, viewer) {
  return withLock(() => {
    const device = readRows("Devices", true).find((d) => d.deviceHash === viewer.deviceHash);
    if (device && (device.accountHash || device.name)) {
      setCell("Devices", device.row, "accountHash", "");
      setCell("Devices", device.row, "name", "");
    }
    return { ok: true };
  });
}

// Google's answer about a sign-in token (an object), or null when Google can't be asked
// or doesn't accept it. Nothing logged here may contain the token.
function googleTokenInfo(token) {
  let res;
  try {
    // In a POST body, not the address: addresses can end up in logs.
    res = UrlFetchApp.fetch(CONFIG.TOKENINFO_URL, { method: "post", payload: { id_token: token }, muteHttpExceptions: true });
  } catch (err) {
    console.warn("Gallery sign-in: could not ask Google about the token (" + (err && err.name ? err.name : "error") + ").");
    return null;
  }
  const status = res.getResponseCode();
  if (status !== HTTP_OK) {
    console.warn("Gallery sign-in: Google did not accept the token (HTTP " + status + ").");
    return null;
  }
  try {
    const info = JSON.parse(res.getContentText());
    return info && typeof info === "object" && !Array.isArray(info) ? info : null;
  } catch (err) {
    console.warn("Gallery sign-in: Google's answer was not JSON.");
    return null;
  }
}

// A photo's row, or null. The cache may not have a photo added a moment ago: then the sheet.
function photoRowOf(id) {
  const find = (rows) => rows.find((r) => r.id === id) || null;
  return find(readRows("Photos")) || find(readRows("Photos", true));
}

// The name shown on a photo: the linked Google account's, else what the guest typed.
function uploaderName(req, viewer) {
  const typed = typeof req.name === "string" ? req.name : "";
  return cleanName(viewer.accountHash && viewer.name ? viewer.name : typed, CONFIG.NAME_MAX_LENGTH);
}

function photosFolder() {
  const id = folderIdFrom(CONFIG.DRIVE_FOLDER_ID) || prop(PROP_FOLDER);
  if (!id) throw new Error("FOLDER_ID missing: run setup() once in the Apps Script editor");
  return DriveApp.getFolderById(id);
}

function timeZone() {
  return CONFIG.TIME_ZONE || Session.getScriptTimeZone();
}

/* ---------- documents (admin only) ---------- */

// docs_list / docs_upload / docs_get / docs_update / docs_delete, each with the admin key
// (`admin`). The files live in the Drive folder CONFIG.DOCS_FOLDER_ID and are never shared:
// their bytes only ever travel inside these answers. A file's categories and who added it
// are kept in its Drive description (docsDescriptionRead / docsDescriptionWrite), so files
// dropped into the folder in Drive are listed too.
function handleDocs(req) {
  const admin = adminCheck(req.admin);
  if (admin !== "yes") return fail(admin === "admin_locked" || admin === "busy" ? admin : "admin");
  const missing = DOCS_SETTINGS.filter((k) => CONFIG[k] === undefined);
  if (missing.length) {
    console.error("Documents are off: Config.gs has no " + missing.join(", ") + " (copy the Documents part of Config.gs).");
    return fail("docs_off");
  }
  const id = folderIdFrom(CONFIG.DOCS_FOLDER_ID);
  if (!id) return fail("docs_off");
  let folder;
  try {
    folder = DriveApp.getFolderById(id);
  } catch (err) {
    console.error("Documents folder (CONFIG.DOCS_FOLDER_ID) can't be opened:", String(err));
    return fail("unavailable");
  }
  const handlers = { docs_list: docsList, docs_upload: docsUpload, docs_get: docsGet, docs_update: docsUpdate, docs_delete: docsDelete };
  try {
    return handlers[req.action](req, folder);
  } catch (err) {
    const code = driveErrorCode(err && err.message);
    if (!code) throw err;
    console.warn("Documents: Drive refused (" + code + "):", String(err));
    return fail(code);
  }
}

// {} -> { docs: [{ id, name, mime, size, at, by, categories }] }, newest first: the files
// directly in the folder (not in the trash). Remembered for DOCS_LIST_CACHE_SECONDS.
function docsList(req, folder) {
  const gen = rowsGen(DOCS_GEN);
  const hit = cacheGetJson(DOCS_LIST_KEY, gen);
  if (hit) return { ok: true, docs: hit };
  const docs = [];
  const it = folder.searchFiles(LIVE_FILES_QUERY);
  while (it.hasNext()) {
    const entry = docsEntry(docsFileFacts(it.next()), CONFIG.DOCS_CATEGORIES_LABEL, CONFIG.DOCS_BY_LABEL);
    if (entry) docs.push(entry);
  }
  const sorted = docsSort(docs);
  cachePutJson(DOCS_LIST_KEY, sorted, CONFIG.DOCS_LIST_CACHE_SECONDS, gen);
  return { ok: true, docs: sorted };
}

// { name, mime, data (base64), categories, by } -> { doc }: the file, exactly as sent, in
// the folder. Refused: no data ("invalid"), over DOCS_MAX_BYTES ("too_large"), Drive full.
function docsUpload(req, folder) {
  if (typeof req.data !== "string" || !req.data) return fail("invalid");
  // base64 is 4 characters per 3 bytes: a much longer text is too large before decoding it.
  if (req.data.length > Math.ceil(CONFIG.DOCS_MAX_BYTES / 3) * 4 + 4) return fail("too_large");
  let bytes;
  try {
    bytes = Utilities.base64Decode(req.data);
  } catch (err) {
    return fail("invalid");
  }
  if (!bytes.length) return fail("invalid");
  if (bytes.length > CONFIG.DOCS_MAX_BYTES) return fail("too_large");
  const storage = storageNow();
  const level = storageLevel(storage);
  if (level === "stop") {
    maybeWarnOwner(storage);
    return fail("full");
  }
  if (level === "warn") maybeWarnOwner(storage);
  const name = docsCleanFileName(req.name, CONFIG.DOCS_NAME_MAX_LENGTH);
  const categories = docsCleanCategories(req.categories, CONFIG.DOCS_MAX_CATEGORIES);
  const by = cleanName(req.by, CONFIG.NAME_MAX_LENGTH);
  const file = folder.createFile(Utilities.newBlob(bytes, docsMime(req.mime), name));
  try {
    file.setDescription(docsDescriptionWrite([], categories, by, CONFIG.DOCS_CATEGORIES_LABEL, CONFIG.DOCS_BY_LABEL));
  } catch (err) {
    // Half done: don't leave a file without its categories behind.
    try {
      file.setTrashed(true);
    } catch (e) {
      console.warn("Documents: could not trash " + file.getId() + ":", String(e));
    }
    throw err;
  }
  docsChanged();
  return { ok: true, doc: docsEntry(docsFileFacts(file), CONFIG.DOCS_CATEGORIES_LABEL, CONFIG.DOCS_BY_LABEL) };
}

// { id } -> { name, mime, data (base64) }: one file of the folder (Google's own files as
// PDF). A file elsewhere in Drive, or gone, is "not_found"; one over DOCS_MAX_BYTES (put
// in by hand in Drive) is "too_large": it can only be opened in Drive.
function docsGet(req, folder) {
  const file = docsFileIn(folder, req.id);
  if (!file) return fail("not_found");
  const entry = docsEntry(docsFileFacts(file), CONFIG.DOCS_CATEGORIES_LABEL, CONFIG.DOCS_BY_LABEL);
  if (!entry) return fail("not_found");
  if (entry.size > CONFIG.DOCS_MAX_BYTES) return fail("too_large");
  const blob = docsIsGoogleFile(file.getMimeType()) ? file.getAs(PDF_MIME) : file.getBlob();
  return { ok: true, name: entry.name, mime: entry.mime, data: Utilities.base64Encode(blob.getBytes()) };
}

// { id, categories } -> { doc }: the file's categories are now these (its other
// description lines, and who added it, stay).
function docsUpdate(req, folder) {
  if (!Array.isArray(req.categories)) return fail("invalid");
  const file = docsFileIn(folder, req.id);
  if (!file) return fail("not_found");
  const labels = [CONFIG.DOCS_CATEGORIES_LABEL, CONFIG.DOCS_BY_LABEL];
  const d = docsDescriptionRead(file.getDescription() || "", labels[0], labels[1]);
  const categories = docsCleanCategories(req.categories, CONFIG.DOCS_MAX_CATEGORIES);
  file.setDescription(docsDescriptionWrite(d.other, categories, d.by, labels[0], labels[1]));
  docsChanged();
  return { ok: true, doc: docsEntry(docsFileFacts(file), labels[0], labels[1]) };
}

// { id } -> the file is in the Drive trash (30 days to get it back). Safe to repeat; a
// file that isn't in the folder is left alone.
function docsDelete(req, folder) {
  if (typeof req.id !== "string" || !req.id) return fail("invalid");
  const file = docsFileIn(folder, req.id);
  if (file) {
    file.setTrashed(true);
    docsChanged();
  }
  return { ok: true };
}

// The file with this id if it is in the folder and not in the trash, else null.
function docsFileIn(folder, id) {
  if (typeof id !== "string" || !id) return null;
  let file;
  try {
    file = DriveApp.getFileById(id);
  } catch (err) {
    if (driveNotFound(err && err.message)) return null;
    throw err;
  }
  if (file.isTrashed()) return null;
  const want = folder.getId();
  const parents = file.getParents();
  while (parents.hasNext()) {
    if (parents.next().getId() === want) return file;
  }
  return null;
}

// What docsEntry needs to know about a Drive file.
function docsFileFacts(file) {
  const created = file.getDateCreated();
  return {
    id: file.getId(), name: file.getName(), mime: file.getMimeType(), size: file.getSize(),
    at: created ? created.getTime() : 0, description: file.getDescription() || "",
  };
}

// A change made through the app: the remembered list is not used again.
function docsChanged() {
  cachePut(GEN_KEY + DOCS_GEN, Utilities.getUuid(), CACHE_MAX_SECONDS);
}

/* ---------- who is asking ---------- */

// HMAC of a value with the secret salt: the same phone always gets the same hash, and
// nobody can work back from the hash to the phone's code.
function hash(value) {
  const secret = prop(PROP_SECRET);
  if (!secret) throw new Error("HASH_SECRET missing: run setup() once in the Apps Script editor");
  const bytes = Utilities.computeHmacSha256Signature(String(value), secret);
  return HASH_PREFIX + Utilities.base64EncodeWebSafe(bytes).replace(/=+$/, "");
}

// The phone, and the Google account it is linked to (if any).
function viewerOf(deviceHash) {
  const d = readRows("Devices").find((r) => r.deviceHash === deviceHash);
  const accountHash = d && d.accountHash ? d.accountHash : null;
  return { deviceHash: deviceHash, accountHash: accountHash, name: accountHash ? d.name : null };
}

/* ---------- album state ---------- */

// The pause switch in the wedding Sheet. Any problem reading it = open (a settings glitch
// must never block guests; the switch is only for pausing on purpose).
function uploadsOpen() {
  const hit = cacheGet(UPLOADS_OPEN_KEY);
  if (hit === "open" || hit === "paused") return hit === "open";
  try {
    const sheet = SpreadsheetApp.openById(CONFIG.WEDDING_SHEET_ID).getSheetByName(CONFIG.SETTINGS_TAB);
    if (!sheet) throw new Error("tab " + CONFIG.SETTINGS_TAB + " not found");
    const open = uploadsOpenFrom(sheet.getDataRange().getValues(), CONFIG.UPLOADS_KEY);
    cachePut(UPLOADS_OPEN_KEY, open ? "open" : "paused", CONFIG.SETTINGS_CACHE_SECONDS);
    return open;
  } catch (err) {
    // Remembered too, so a broken WEDDING_SHEET_ID is not opened on every request.
    console.warn("Gallery settings unreadable; uploads stay open:", String(err));
    cachePut(UPLOADS_OPEN_KEY, "open", CONFIG.SETTINGS_CACHE_SECONDS);
    return true;
  }
}

// Drive storage { used, limit } in bytes, remembered for STORAGE_CACHE_SECONDS; null if
// Drive can't say (then nothing is stopped: a real "full" error from Drive still is).
function storageNow() {
  const hit = cacheGet(STORAGE_KEY);
  if (hit) {
    try {
      const s = JSON.parse(hit);
      if (s && typeof s.used === "number" && typeof s.limit === "number") return s;
    } catch (err) {
      // not ours: ask Drive below
    }
  }
  try {
    const s = { used: DriveApp.getStorageUsed(), limit: DriveApp.getStorageLimit() };
    cachePut(STORAGE_KEY, JSON.stringify(s), CONFIG.STORAGE_CACHE_SECONDS);
    return s;
  } catch (err) {
    console.warn("Gallery storage check failed:", String(err));
    return null;
  }
}

// "ok", "warn" or "stop" for storageNow()'s answer.
function storageLevel(s) {
  return s ? storageState(s.used, s.limit, CONFIG.STORAGE_WARN_PERCENT, CONFIG.STORAGE_STOP_PERCENT) : "ok";
}

// Drive storage at the stop level.
function albumFull() {
  return storageLevel(storageNow()) === "stop";
}

// Emails the owner that storage is (nearly) full, at most once a calendar day (TIME_ZONE).
// s = storageNow()'s { used, limit }, or null = Drive said full but no sizes are known.
// Never fails the upload: any problem is only logged. A failed email is not retried that day.
function maybeWarnOwner(s) {
  try {
    const today = Utilities.formatDate(new Date(), timeZone(), DAY_FORMAT);
    const props = PropertiesService.getScriptProperties();
    if (props.getProperty(PROP_LAST_WARN) === today) return;
    // Claim the day under the lock, so two uploads at once send one email. Lock taken =
    // skip; a later upload sends it.
    const lock = LockService.getScriptLock();
    if (!lock.tryLock(0)) return;
    try {
      if (props.getProperty(PROP_LAST_WARN) === today) return;
      props.setProperty(PROP_LAST_WARN, today);
    } finally {
      lock.releaseLock();
    }
    const known = !!(s && s.limit > 0);
    const values = {
      percent: known ? Math.floor((s.used / s.limit) * 100) : 100,
      used: known ? (s.used / BYTES_PER_GB).toFixed(1) : "?",
      limit: known ? (s.limit / BYTES_PER_GB).toFixed(1) : "?",
      stop: CONFIG.STORAGE_STOP_PERCENT,
    };
    MailApp.sendEmail(CONFIG.OWNER_EMAIL, fillText(CONFIG.WARN_MAIL_SUBJECT, values), fillText(CONFIG.WARN_MAIL_BODY, values));
  } catch (err) {
    console.warn("Gallery storage warning email not sent:", String(err));
  }
}

/* ---------- setup state ---------- */

function prop(name) {
  if (!EXEC.props) EXEC.props = PropertiesService.getScriptProperties().getProperties();
  return EXEC.props[name] || "";
}

function dataSheetId() {
  return CONFIG.DATA_SHEET_ID || prop(PROP_DATA_SHEET);
}

// Name of the first thing setup() should have made but didn't, or "".
function missingSetup() {
  if (!prop(PROP_SECRET)) return PROP_SECRET;
  if (!dataSheetId()) return PROP_DATA_SHEET;
  return "";
}

/* ---------- data spreadsheet ---------- */

function dataTab(name) {
  if (!EXEC.spreadsheet) EXEC.spreadsheet = SpreadsheetApp.openById(dataSheetId());
  const sheet = EXEC.spreadsheet.getSheetByName(name);
  if (!sheet) throw new Error("Tab " + name + " missing in the gallery data spreadsheet: run setup() again");
  return sheet;
}

// All rows of a tab as objects (see SHEET_TABS), from the cache when it has them.
// fresh = read the sheet itself (under the lock, before a change).
// Each tab has a generation in the cache that every write changes (after flushing it).
// The generation is looked up before the sheet is read and the rows are remembered under
// it, and remembered rows are only used while it is still the tab's generation. So a read
// that overlaps a write never brings the old rows back, however long they are kept.
function readRows(name, fresh) {
  const gen = rowsGen(name);
  if (!fresh) {
    const hit = cacheGetJson(ROWS_KEY + name, gen);
    if (hit) return hit;
  }
  const rows = rowObjects(dataTab(name).getDataRange().getValues(), SHEET_TABS[name]);
  cachePutJson(ROWS_KEY + name, rows, CONFIG.LIST_CACHE_SECONDS, gen);
  return rows;
}

// The tab's current generation (a new one if the cache has none).
function rowsGen(name) {
  const hit = cacheGet(GEN_KEY + name);
  if (hit) return hit;
  const gen = Utilities.getUuid();
  cachePut(GEN_KEY + name, gen, CACHE_MAX_SECONDS);
  return gen;
}

// Writes: only inside withLock(), which clears the cache of changed tabs afterwards.
function addRow(name, obj) {
  dataTab(name).appendRow(rowValues(obj, SHEET_TABS[name]));
  EXEC.dirty[name] = true;
}

function removeRow(name, rowNumber) {
  dataTab(name).deleteRow(rowNumber);
  EXEC.dirty[name] = true;
}

function setCell(name, rowNumber, column, value) {
  const col = Object.keys(SHEET_TABS[name]).indexOf(column) + 1;
  if (col < 1) throw new Error("No column " + column + " in tab " + name);
  dataTab(name).getRange(rowNumber, col).setValue(value);
  EXEC.dirty[name] = true;
}

// Photo rows are only ever marked, never removed: true = deleted for good (the owner can
// undo it in the sheet), SYNC_HIDDEN = hidden by the Drive sync, false = shown.
function setDeleted(rowNumber, mark) {
  setCell("Photos", rowNumber, "deleted", mark);
}

function invalidate(name) {
  cachePut(GEN_KEY + name, Utilities.getUuid(), CACHE_MAX_SECONDS);   // rows read before this write: never used
  cacheRemove(ROWS_KEY + name + ":n");   // without its head, the parts are never used
}

// Runs fn under the script lock; "busy" if another change holds it for too long.
// Changes are flushed and the cache cleared before the lock is released, so the next
// request sees them.
function withLock(fn) {
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(CONFIG.LOCK_WAIT_MS)) return fail("busy");
  try {
    return fn();
  } finally {
    try {
      SpreadsheetApp.flush();
    } finally {
      Object.keys(EXEC.dirty).forEach(invalidate);
      EXEC.dirty = {};
      lock.releaseLock();
    }
  }
}

/* ---------- cache (best effort: any cache problem just means reading the sheet) ---------- */

function cacheTtl(seconds) {
  return Math.min(Math.floor(Number(seconds) || 0), CACHE_MAX_SECONDS);
}

function cacheGet(key) {
  try {
    return CacheService.getScriptCache().get(key);
  } catch (err) {
    console.warn("Gallery cache read failed:", String(err));
    return null;
  }
}

function cachePut(key, value, seconds) {
  const ttl = cacheTtl(seconds);
  if (ttl < 1) return;
  try {
    CacheService.getScriptCache().put(key, value, ttl);
  } catch (err) {
    console.warn("Gallery cache write failed:", String(err));
  }
}

function cacheRemove(key) {
  try {
    CacheService.getScriptCache().remove(key);
  } catch (err) {
    console.warn("Gallery cache remove failed:", String(err));
  }
}

// A value too big for one cache entry, stored as parts of at most CACHE_CHUNK_BYTES,
// stamped with generation `gen` (see readRows).
function cachePutJson(key, value, seconds, gen) {
  const ttl = cacheTtl(seconds);
  if (ttl < 1) return;
  try {
    const cut = toCacheParts(asciiJson(value), CONFIG.CACHE_CHUNK_BYTES, genStamp(gen, Utilities.getUuid()));
    const parts = {};
    cut.parts.forEach((p, i) => { parts[key + ":" + i] = p; });
    const cache = CacheService.getScriptCache();
    cache.putAll(parts, ttl);
    cache.put(key + ":n", cut.head, ttl);   // head last: it is only there when all parts are
  } catch (err) {
    console.warn("Gallery cache write failed:", String(err));
  }
}

// The value, or null when missing, broken, or written in another generation than `gen`.
function cacheGetJson(key, gen) {
  try {
    const cache = CacheService.getScriptCache();
    const head = cache.get(key + ":n");
    if (!headInGen(head, gen)) return null;
    const n = cachePartCount(head);
    if (!n) return null;
    const keys = [];
    for (let i = 0; i < n; i++) keys.push(key + ":" + i);
    const got = cache.getAll(keys);
    const text = fromCacheParts(head, keys.map((k) => got[k]));
    return text === null ? null : JSON.parse(text);
  } catch (err) {
    console.warn("Gallery cache read failed:", String(err));
    return null;
  }
}

/* ---------- time trigger ---------- */

// Run by the time trigger every SYNC_MINUTES: the Drive sync (syncNow), then the lists
// guests' requests read are read again and remembered (warmCache), so those requests
// rarely have to wait for the spreadsheet. Never throws.
function syncDeletions() {
  syncNow();
  warmCache();
}

// The photo, heart and device lists read fresh and remembered for LIST_CACHE_SECONDS, and
// the pause switch and Drive storage looked up if they aren't remembered. Problems are
// only logged: guests' requests then just read the sheet themselves.
function warmCache() {
  try {
    if (missingSetup()) return;
    WARM_TABS.forEach((name) => {
      try {
        readRows(name, true);
      } catch (err) {
        console.warn("Gallery cache warm-up skipped " + name + ":", String(err));
      }
    });
    uploadsOpen();
    storageNow();
  } catch (err) {
    console.warn("Gallery cache warm-up failed:", String(err));
  }
}

// Photos deleted or trashed directly in Drive
// leave the gallery (their rows are marked SYNC_HIDDEN), and come back if their file is
// back (restored from the trash). This also tidies a photo whose file was trashed but
// whose row could not be written. Emptying the whole folder (clearing test photos before
// launch) hides every photo. Drive is listed outside the lock; a listing that fails or
// takes longer than SYNC_MAX_SECONDS is never used, and anything the sync hides it undoes
// on a later run once the files are listed again. Photos deleted in the app (or set TRUE
// in the sheet) stay deleted. Never throws: problems are only logged (Executions in the editor).
function syncNow() {
  try {
    const missing = missingSetup();
    if (missing) {
      console.warn("Gallery sync skipped: " + missing + " missing; run setup() once in the Apps Script editor.");
      return;
    }
    const started = Date.now();
    const live = liveFileIds(started);
    if (!live) return;
    // A row younger than the longest run may belong to an upload whose file was made
    // after the folder was listed: left for the next run.
    const before = started - MAX_RUN_MS;
    const seen = syncChanges(readRows("Photos"), live, before);
    if (!seen.hide.length && !seen.show.length) return;
    const r = withLock(() => {
      const c = syncChanges(readRows("Photos", true), live, before);
      c.hide.forEach((row) => setDeleted(row.row, SYNC_HIDDEN));
      c.show.forEach((row) => setDeleted(row.row, false));
      return { ok: true, hidden: c.hide.length, shown: c.show.length };
    });
    if (!r.ok) {
      console.warn("Gallery sync: another change held the lock; the next run tries again.");
      return;
    }
    console.log("Gallery sync: " + r.hidden + " photo(s) gone from Drive hidden, " + r.shown + " back in Drive shown again.");
  } catch (err) {
    console.error("Gallery sync failed:", err && err.stack ? err.stack : String(err));
  }
}

// Ids of the photos folder's files that are not in the trash, or null when listing took
// longer than SYNC_MAX_SECONDS (part of the list would make the rest look deleted).
function liveFileIds(started) {
  const limitMs = CONFIG.SYNC_MAX_SECONDS * MS_PER_SECOND;
  const ids = new Set();
  const it = photosFolder().searchFiles(LIVE_FILES_QUERY);
  while (it.hasNext()) {
    ids.add(it.next().getId());
    if (Date.now() - started >= limitMs) {
      console.warn("Gallery sync: listing the photos folder took longer than CONFIG.SYNC_MAX_SECONDS (" +
        CONFIG.SYNC_MAX_SECONDS + "); nothing changed, the next run tries again.");
      return null;
    }
  }
  return ids;
}

/* ---------- setup (run once by the owner; safe to run again) ---------- */

// Makes (or finds again) the photos folder, the private data spreadsheet, the hash
// secret and the time trigger, then logs the links. Run from the editor: select
// "setup" and press Run. Nothing already there is replaced or emptied.
function setup() {
  const props = PropertiesService.getScriptProperties();
  const folder = setupFolder(props);
  const ss = setupDataSheet(props);
  if (props.getProperty(PROP_SECRET)) {
    Logger.log("Hash secret: already set, kept.");
  } else {
    props.setProperty(PROP_SECRET, newSecret());
    Logger.log("Hash secret: created and kept in Script Properties (do not share or change it).");
  }
  const minutes = setupTrigger();
  EXEC.props = null;
  Logger.log("Photos folder: " + folder.getUrl() + " (id " + folder.getId() + ")");
  Logger.log("Private data spreadsheet: " + ss.getUrl() + " (id " + ss.getId() + ")");
  Logger.log("Photos deleted in Drive leave the gallery within " + minutes + " minutes.");
  Logger.log("Setup done.");
}

function setupFolder(props) {
  let folder = null;
  const configured = String(CONFIG.DRIVE_FOLDER_ID).trim() !== "";
  const id = folderIdFrom(CONFIG.DRIVE_FOLDER_ID) || (configured ? "" : props.getProperty(PROP_FOLDER));
  if (configured && !id) {
    throw new Error("CONFIG.DRIVE_FOLDER_ID is not a Drive folder link or ID: " + CONFIG.DRIVE_FOLDER_ID);
  }
  if (id) {
    try {
      folder = DriveApp.getFolderById(id);
      if (folder.isTrashed()) folder = null;
    } catch (err) {
      folder = null;
    }
    if (!folder && configured) {
      throw new Error("CONFIG.DRIVE_FOLDER_ID (" + id + ") is not a folder this account can use.");
    }
  }
  if (!folder) folder = firstLive(DriveApp.getFoldersByName(CONFIG.FOLDER_NAME), null);
  if (!folder) {
    folder = DriveApp.createFolder(CONFIG.FOLDER_NAME);
    Logger.log("Created the photos folder \"" + CONFIG.FOLDER_NAME + "\".");
  }
  // Anyone with the link can view: the site shows Drive's thumbnails without sign-in.
  folder.setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW);
  props.setProperty(PROP_FOLDER, folder.getId());
  return folder;
}

// The data spreadsheet stays in My Drive, never in the photos folder (that one is
// viewable by anyone with its link).
function setupDataSheet(props) {
  let ss = null;
  let created = false;
  const id = CONFIG.DATA_SHEET_ID || props.getProperty(PROP_DATA_SHEET);
  if (id) {
    try {
      ss = DriveApp.getFileById(id).isTrashed() ? null : SpreadsheetApp.openById(id);
    } catch (err) {
      ss = null;
    }
    if (!ss && CONFIG.DATA_SHEET_ID) {
      throw new Error("CONFIG.DATA_SHEET_ID (" + id + ") is not a spreadsheet this account can use.");
    }
  }
  if (!ss) {
    const file = firstLive(DriveApp.getFilesByName(CONFIG.DATA_SHEET_NAME), MimeType.GOOGLE_SHEETS);
    if (file) ss = SpreadsheetApp.openById(file.getId());
  }
  if (!ss) {
    ss = SpreadsheetApp.create(CONFIG.DATA_SHEET_NAME);
    created = true;
    Logger.log("Created the data spreadsheet \"" + CONFIG.DATA_SHEET_NAME + "\".");
  }
  Object.keys(SHEET_TABS).forEach((name) => setupTab(ss, name, Object.keys(SHEET_TABS[name])));
  if (created) {
    // A new spreadsheet comes with an empty first tab; only ours are wanted.
    ss.getSheets().forEach((s) => {
      if (!Object.prototype.hasOwnProperty.call(SHEET_TABS, s.getName())) ss.deleteSheet(s);
    });
  }
  props.setProperty(PROP_DATA_SHEET, ss.getId());
  return ss;
}

function setupTab(ss, name, columns) {
  const sheet = ss.getSheetByName(name) || ss.insertSheet(name);
  if (sheet.getLastRow() === 0) {
    sheet.getRange(1, 1, 1, columns.length).setValues([columns]).setFontWeight("bold");
    sheet.setFrozenRows(1);
  } else {
    const header = sheet.getDataRange().getValues()[0].slice(0, columns.length).map(String);
    if (header.join(",") !== columns.join(",")) {
      Logger.log("Warning: the first row of tab " + name + " should be: " + columns.join(", ") + ".");
    }
  }
  // Text columns as plain text, so Sheets never turns an id or a name into a number,
  // date or formula.
  columns.forEach((col, i) => {
    const kind = SHEET_TABS[name][col];
    if (kind === "text" || kind === "typed") sheet.getRange(1, i + 1, sheet.getMaxRows(), 1).setNumberFormat("@");
  });
}

// Replaces any earlier trigger, so changing SYNC_MINUTES and running setup() again works.
function setupTrigger() {
  const t = triggerMinutes(CONFIG.SYNC_MINUTES);
  if (!t.valid) {
    Logger.log("CONFIG.SYNC_MINUTES = " + CONFIG.SYNC_MINUTES + " is not allowed (use one of " +
      TRIGGER_MINUTES_ALLOWED.join(", ") + "); using " + t.minutes + ".");
  }
  ScriptApp.getProjectTriggers().forEach((tr) => {
    if (tr.getHandlerFunction() === SYNC_FUNCTION) ScriptApp.deleteTrigger(tr);
  });
  ScriptApp.newTrigger(SYNC_FUNCTION).timeBased().everyMinutes(t.minutes).create();
  return t.minutes;
}

// First item of a Drive iterator that is not in the trash, is of `mime` (if given) and
// belongs to CONFIG.OWNER_EMAIL: something with the same name that someone else shared
// with this account is never used.
function firstLive(it, mime) {
  while (it.hasNext()) {
    const x = it.next();
    if (x.isTrashed() || (mime && x.getMimeType() !== mime)) continue;
    if (ownedByOwner(x)) return x;
    Logger.log("Not using \"" + x.getName() + "\" (id " + x.getId() + "): it does not belong to " + CONFIG.OWNER_EMAIL + ".");
  }
  return null;
}

function ownedByOwner(item) {
  let email = "";
  try {
    const owner = item.getOwner();   // null for items in a shared drive
    email = owner ? String(owner.getEmail() || "") : "";
  } catch (err) {
    email = "";
  }
  return email !== "" && email.toLowerCase() === String(CONFIG.OWNER_EMAIL).trim().toLowerCase();
}

function newSecret() {
  return Utilities.getUuid().replace(/-/g, "") + Utilities.getUuid().replace(/-/g, "");
}

// Run once in the Apps Script editor (Run > checkSheetAccess) after the wedding Sheet is made
// private: shows in the log whether this script can still read every tab the site needs.
function checkSheetAccess() {
  const ss = SpreadsheetApp.openById(CONFIG.WEDDING_SHEET_ID);
  CONFIG.SITE_TABS.forEach((name) => {
    const sheet = ss.getSheetByName(name);
    Logger.log(name + ": " + (sheet ? Math.max(0, sheet.getLastRow() - 1) + " data rows" : "TAB NOT FOUND (check the name)"));
  });
  Logger.log("Done. If every tab shows rows, the site can read the Sheet through this script.");
}

// Run this once from the editor after pasting the Documents folder's link into Config.gs
// (DOCS_FOLDER_ID): it shows (View > Logs) whether the script can open the folder, how
// many files are in it, and whether its sharing is still Restricted.
function checkDocsFolder() {
  const id = folderIdFrom(CONFIG.DOCS_FOLDER_ID);
  if (!id) {
    Logger.log("CONFIG.DOCS_FOLDER_ID is blank or not a folder link: paste the App Documents folder's link into Config.gs.");
    return;
  }
  const folder = DriveApp.getFolderById(id);
  let count = 0;
  const it = folder.searchFiles(LIVE_FILES_QUERY);
  while (it.hasNext()) {
    it.next();
    count++;
  }
  Logger.log("Folder \"" + folder.getName() + "\": " + count + " files.");
  const access = folder.getSharingAccess();
  if (access === DriveApp.Access.PRIVATE) {
    Logger.log("Sharing: Restricted (good: only people added by email can open it in Drive).");
  } else {
    Logger.log("WARNING: sharing is " + access + ". In Drive, open the folder's Share box and set General access to Restricted, " +
      "otherwise new documents can be opened by anyone with a link.");
  }
}
