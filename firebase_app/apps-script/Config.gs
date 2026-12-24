/* Gallery backend settings (Google Apps Script).

   Private: never copy into site-config.js. This file holds the owner's email and the
   IDs of the private Drive folder and data spreadsheet; site-config.js is downloaded by
   every guest's phone.

   The owner pastes Config.gs, Logic.gs and Code.gs (and appsscript.json) into the Apps
   Script editor of the wedding account. After changing a value here: save, then
   Deploy > Manage deployments > edit > New version, so the web app uses it.
   The hash secret is not here: setup() makes it once and keeps it in Script Properties. */

var CONFIG = {
  // Who gets the "storage nearly full" email. Never shown to guests.
  OWNER_EMAIL: "jahnavirishika6@gmail.com",
  // The wedding Sheet. It can stay private: this script runs as its owner and is the only
  // thing that reads it. The site asks this script for the tabs listed in SITE_TABS.
  WEDDING_SHEET_ID: "1MEXBdLLJq7gbCIpEdubQQ-DJOkBXsEsPMxGFsVrcEUQ",
  // Tab in the wedding Sheet that holds key/value settings.
  SETTINGS_TAB: "Settings",
  // The only tabs of the wedding Sheet the site may ask for (names exactly as in the Sheet).
  // Any other tab (private notes, a guest list...) is never given out. These must be the
  // same names as sheet.tabs in site-config.js.
  SITE_TABS: ["Settings", "Program", "Accommodation", "Locations", "Contacts"],
  // Seconds a tab's rows are remembered between requests: an edit in the Sheet (from a
  // laptop or the Sheets app) reaches the site within about this long (plus the site's own
  // sheet.refreshAfterMs). At most one Sheet read per tab per this many seconds, however
  // many guests ask. Allowed: 1 to 21600; 10 keeps the script well inside Google's limits.
  SITE_CACHE_SECONDS: 10,
  // Admin mode (5 taps on the countdown, then the admin key). The key itself is NOT here:
  // it is the Script property ADMIN_KEY (Project Settings > Script properties); blank or
  // missing = admin mode is off. Guests never receive:
  // - these whole tabs (the Stay screen is for the admin only):
  ADMIN_TABS: ["Accommodation"],
  // - rows with yes in this column (any tab), e.g. a surprise in the Program:
  ADMIN_ROW_COLUMN: "admin_only",
  // - columns whose header starts with this (any tab), e.g. admin_note:
  ADMIN_COLUMN_PREFIX: "admin_",
  // Wrong admin keys allowed per hour (from all phones together). After that, admin mode
  // is refused for the rest of the hour; guests are not affected.
  ADMIN_TRIES_PER_HOUR: 20,
  // Gallery code: the Script property GALLERY_KEY (one code, or several separated by
  // commas; capital letters don't matter). Blank or missing = no code needed.
  // Wrong codes allowed per phone per hour; after that the phone waits for the hour to end.
  GALLERY_TRIES_PER_HOUR: 10,
  // Wrong codes allowed per hour from all phones together (someone guessing the code with
  // a script makes up a new phone for every guess). After that, phones the code let in in
  // the last 6 hours carry on; any other phone is told "too many wrong codes" until an
  // hour passes with fewer. Raise it if many guests mistype at once.
  GALLERY_TRIES_ALL_PER_HOUR: 60,
  // Settings key for the pause-uploads switch: "no" (or n/false/0/off/hide) pauses uploads.
  UPLOADS_KEY: "gallery_uploads",
  // Google sign-in OAuth client ID (the same value as gallery.googleClientId on the site).
  // Blank = Google sign-in is refused.
  GOOGLE_CLIENT_ID: "478674070390-cfa6vf8vrtsv01egt0eusgsih8olbfe7.apps.googleusercontent.com",
  // Google's address for checking a sign-in token (the token is sent in the request body).
  TOKENINFO_URL: "https://oauth2.googleapis.com/tokeninfo",
  // Name of the Drive folder setup() creates for the photos (shared: anyone with the link can view).
  FOLDER_NAME: "Wedding guest photos",
  // Name of the private spreadsheet setup() creates for photo records, hearts and devices.
  DATA_SHEET_NAME: "Wedding gallery data (private)",
  // The photos folder: paste its Drive link (https://drive.google.com/drive/folders/...) or just
  // the ID. Blank = the one setup() created.
  DRIVE_FOLDER_ID: "",
  // Private data spreadsheet ID. Blank = the one setup() created.
  DATA_SHEET_ID: "",
  // Used Drive storage (percent) at which the owner is emailed, at most once a day.
  STORAGE_WARN_PERCENT: 85,
  // Used Drive storage (percent) at which uploads stop ("album full").
  STORAGE_STOP_PERCENT: 98,
  // The "storage (nearly) full" email, sent at the warning level, at the stop level and when
  // Drive says it is full. {percent}, {used}, {limit} (GB; "?" if unknown) and {stop}
  // (percent) are filled in.
  WARN_MAIL_SUBJECT: "Wedding gallery: Google Drive is {percent}% full",
  WARN_MAIL_BODY: "The wedding account's Google Drive is {percent}% full ({used} GB of {limit} GB used).\n\n" +
    "At {stop}% adding photos to the gallery pauses by itself; viewing and hearts keep working. " +
    "To make room, empty the Drive trash or delete large files you don't need (or buy more " +
    "storage). Adding photos starts again by itself once there is room.\n\n" +
    "This email is sent at most once a day.",
  // Time zone for photo file names and for "once a day" (blank = the script's own time zone).
  TIME_ZONE: "Asia/Kolkata",
  // Largest photo accepted, in bytes (10 MB). The site resizes photos well below this.
  MAX_PHOTO_BYTES: 10485760,
  // Longest guest name kept, in characters; longer names are cut.
  NAME_MAX_LENGTH: 40,
  // Most photos returned by one list request, whatever the site asks for.
  PAGE_SIZE_MAX: 60,
  // Most uploads accepted from one phone in one hour.
  RATE_LIMIT_PER_HOUR: 100,
  // Seconds the Settings tab answer (pause switch) is remembered: a change to
  // gallery_uploads reaches the backend within this long (the site itself hides Add photos
  // as soon as it reads the Sheet).
  SETTINGS_CACHE_SECONDS: 300,
  // Seconds the Drive storage check (album full / nearly full) is remembered, and how long
  // a "storage full" error from Drive keeps uploads stopped before Drive is asked again.
  STORAGE_CACHE_SECONDS: 300,
  // Seconds the photo / heart / device lists are remembered between requests. Changes made
  // through the site (uploads, hearts, deletes, sign-ins) show at once whatever this is;
  // only edits typed by hand into the gallery data spreadsheet wait, until the next Drive
  // sync (SYNC_MINUTES) reads the lists again. Keep it longer than SYNC_MINUTES.
  LIST_CACHE_SECONDS: 1200,
  // Largest piece the remembered lists are cut into, in bytes (Google's limit is 100 KB).
  CACHE_CHUNK_BYTES: 90000,
  // How often photos deleted directly in Drive are removed from the gallery, in minutes.
  // Google allows only 1, 5, 10, 15 or 30; anything else means 15. Run setup() after changing.
  SYNC_MINUTES: 15,
  // Longest the sync may spend listing the photos folder, in seconds. If Drive is slower
  // than this, nothing is changed and the next run tries again (Apps Script stops any run
  // after 6 minutes).
  SYNC_MAX_SECONDS: 240,
  // How long a change (heart, upload, delete) waits for another one to finish, in ms,
  // before answering "busy" (the site then tries again a little later).
  LOCK_WAIT_MS: 10000,

  // ---------- Documents (admin only) ----------
  // The Drive folder the Documents screen keeps its files in ("Rishika Marriage/App Documents"):
  // paste its link or ID here. Blank = the screen says Documents are not set up yet. It must
  // belong to this account (or be shared with it as Editor) and stay "Restricted" in Drive's
  // Share box: files added to it get the folder's sharing.
  DOCS_FOLDER_ID: "https://drive.google.com/drive/folders/1fi7YIt1WhQhu13kiBWd8SqO-Rk34VNea",
  // Largest file the Documents screen accepts, in bytes (20 MB; the file travels inside the
  // request, and Apps Script can't take much more). Keep documents.maxUploadBytes the same.
  DOCS_MAX_BYTES: 20971520,
  // Longest file name kept, and most categories on one file.
  DOCS_NAME_MAX_LENGTH: 120,
  DOCS_MAX_CATEGORIES: 20,
  // Seconds the folder's list is remembered. Changes made in the app show at once; files
  // added, renamed or deleted directly in Drive show within this long.
  DOCS_LIST_CACHE_SECONDS: 60,
  // The two lines kept in each file's Drive description (Drive > the file > File information
  // > Description). They can be edited there too: "Categories: Bills, Food".
  DOCS_CATEGORIES_LABEL: "Categories:",
  DOCS_BY_LABEL: "Added by:",
};
