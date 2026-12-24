# site-config.js reference

`public/site-config.js` holds every setting that isn't wedding data. The code
reads all text, links, images and colours from here. After editing, redeploy
(`firebase deploy --only hosting`).

Text values can use placeholders, filled from the Sheet's Settings tab:
`{bride}`, `{groom}`, `{city}` (and `{days}` / `{count}` where noted).

## sheet
| Key | What it does |
|---|---|
| `endpoint` | The Apps Script web app address (set once from `BACKEND_URL` at the top of the file; the Gallery uses the same one). The site asks it for the Sheet's tabs; the script reads the Sheet. **The Sheet's ID is not in this file**: it is in the script's `Config.gs` (`WEDDING_SHEET_ID`), so the Sheet can stay private. |
| `requestTimeoutMs` | Give up on the Sheet request after this long (ms). |
| `refreshAfterMs` | A phone that returns to the site after being away this long (default 30 s) asks for the Sheet's details again; opening the site always asks. With `SITE_CACHE_SECONDS` below, a Sheet edit reaches an open phone within about the sum. Each returning phone makes one request to Apps Script, so don't go much lower. |
| `tabs.*` | Tab names in the sheet. They must be the same names as `SITE_TABS` in the script's `Config.gs`, which lists the only tabs the site may read. |
| `columns.*` | Header text for each column. Change the right-hand side if your sheet uses different headers. |
| `settingKeys.*` | Names used in the Settings tab's `key` column. |
| `showKeys.*` | Settings-tab keys that show/hide a section (`show_program`, `show_stay`, `show_gallery`, `show_contacts`; the Locations screen, still called `venues` inside the code, uses `["show_locations", "show_venues"]` — a list means the first key filled in wins). `settingKeys.galleryUploads` (`gallery_uploads`) pauses guest uploads. |
| `dateOrder` | `"DMY"` or `"MDY"` — how `11/12/2026` is read. `YYYY-MM-DD` is always unambiguous. |

## images
| Key | What it does |
|---|---|
| `hero` | Couple photo on the home screen (portrait ~3:4 looks best in the arch). |
| `appIcon` | Small icon path (reserved). Home-screen icons live in `assets/icons/` and are listed in `manifest.webmanifest`. |

## gallery
Guest photo sharing. While `endpoint` is empty the Gallery shows "coming soon".
Setting it up (Drive, Apps Script, Google sign-in): [GALLERY_SETUP.md](GALLERY_SETUP.md).

| Key | What it does |
|---|---|
| `endpoint` | Web address of the Apps Script backend (the Web app URL ending in `/exec`, [GALLERY_SETUP.md → Part 3](GALLERY_SETUP.md#part-3-publish-the-script-as-a-web-app)). Empty = "coming soon". |
| `googleClientId` | Google sign-in ID (public by design). Empty = no sign-in anywhere. When set, Photos by me ends with "Shared photos from another phone?" + Google's button, and the Ready-to-share panel has "or use my Google name". Sign-in is optional: if it can't work (an app's built-in browser, Google down) that spot says so and uploading works as before. Must be the same value as `GOOGLE_CLIENT_ID` in `apps-script/Config.gs` (blank there = the backend refuses every sign-in). |
| `googleScriptUrl` | Address of Google's sign-in script. Loaded only when a sign-in control is shown (Photos by me, or tapping "or use my Google name"). |
| `maxPhotosPerUpload` | Photos accepted in one go; the rest wait for the next tap. |
| `parallelUploads` | Photos sent at the same time. |
| `maxLongEdgePx` | Photos are shrunk so the longest side is at most this many pixels. |
| `jpegQuality` | Quality of the shrunk copy, 0 to 1. |
| `maxUploadBytes` | Largest single upload after shrinking. |
| `requestTimeoutMs` | Give up on a normal request after this long. |
| `uploadTimeoutMs` | Give up on one photo upload after this long. |
| `scriptLoadTimeoutMs` | Give up loading the gallery files or Google script after this long. |
| `retries` | Extra tries for a failed request. |
| `retryBackoffMs` | Wait before the first retry (doubles each time). |
| `pageSize` | Photos fetched per page. |
| `savedListSize` | Photos remembered on the phone. They show the moment the Gallery opens (fresh ones replace them a second or two later), and when the phone is offline. |
| `thumbSizePx` / `fullSizePx` | Picture width for the grid / for full screen. |
| `thumbRetries` | A grid picture that didn't load (e.g. a photo shared a moment ago, or Google busy) is asked for again on each refresh, at most this many times; then it stays a soft grey square. A photo shared from this phone shows its own small copy meanwhile. |
| `thumbUrl` / `fullUrl` | Picture address patterns; `{id}` and `{size}` are filled in. |
| `downloadUrl` | Where **Save** in the full-screen viewer fetches the photo from (`{id}`, `{size}` filled in). It must let other websites read the picture: Drive's `thumbnail` address (used above) doesn't, `https://lh3.googleusercontent.com/d/{id}=w{size}` does. |
| `downloadSizePx` | Width of the saved photo. Uploads are at most `maxLongEdgePx` anyway, so `2500` = the copy that was shared. |
| `downloadName` | Saved file name: `{id}` = the photo's Drive id, `{ext}` = `jpg` (or `png`, `webp`, … if Google sends that). |
| `downloadTimeoutMs` | Give up saving one photo after this long; the guest sees `text.gallery.saveFailed`. |
| `toastMs` | How long the small note after Save ("Saved to Downloads") stays on screen. |
| `refreshIntervalMs` | How often new photos are looked for while the Gallery is open. |
| `nameMaxLength` | Longest name shown on a photo. |
| `addButtonWidth` | Width of the "Add photos" button (e.g. `76%`). |
| `loadMoreAheadPx` | Start fetching the next page of photos this many pixels before the end of the grid. |
| `swipeMinPx` | Sideways finger movement (pixels) that counts as a swipe in the photo viewer. |
| `preloadNeighbours` | Photos fetched ahead on each side of the one open in the viewer. |
| `previewSizePx` | Longest side (pixels) of the small copy shown while photos are chosen and uploading. |
| `progressTickMs` | How often the upload rings are redrawn. |
| `progressEstimateMs` | Rough time to send one photo; the ring fills on this time scale (real sending progress can't be measured). |
| `earlyListDelayMs` | The site asks for the Gallery's first photos quietly in the background this long (ms) after it has finished opening, so they are often there before the Gallery is tapped. Only when the Gallery is shown on Home; one request, nothing on screen changes, a failure is ignored (the Gallery then asks itself). `0` = don't ask early. |
| `earlyListMaxAgeMs` | An early answer older than this (ms) is not used; the Gallery asks again instead. |
| `codeDigits` | The gallery code (`GALLERY_KEY`) is this many digits (`6`): the box shows the number keypad and keeps only digits; it is typed as dots with an eye button on the right to show it, and sent when **Open** is tapped. `0` = any text. Once a phone has been asked for the code, it is asked straight away the next time the Gallery is opened (the quiet early request from Home also finds this out, and forgets it if `GALLERY_KEY` is removed). |
| `copiedMs` | How long (ms) the gallery code card's copy button says "Copied" after a tap. |
| `privacyUrl` | The privacy page (`privacy.html`), linked from the sign-in card on Photos by me and from the Ready-to-share panel (under Google's button). Its words: [`text.privacy`](#textprivacy-privacy-page). |
| `privacyContactsUrl` | Where the privacy page's "Contact the family" buttons go (`./#contacts` = the Contacts screen). |

Pausing uploads without a redeploy: see `gallery_uploads` in
[SHEET_SETUP.md](SHEET_SETUP.md). The gallery wording is in
[`text.gallery`](#textgallery-gallery-wording). The backend has its own settings
(storage levels, sync timer, limits): [Gallery backend settings](#gallery-backend-settings-apps-scriptconfiggs).

## Locale & phone
| Key | What it does |
|---|---|
| `locale` | Date format language, e.g. `en-IN`. |
| `whatsappCountryCode` | Added to 10-digit numbers, e.g. `91`. |
| `whatsappUrl` | WhatsApp link pattern; `{number}` is replaced. |

## theme
`colors.*` — page colours (any CSS colour). `goldText` and `joiner` (the "weds" between the names) should stay dark enough to read on the light background. `success` is the green of the Gallery's "Using Google name ✓" line.
`fonts.script` / `fonts.body` — font names; `fonts.url` — the Google Fonts stylesheet that loads them (build one at <https://fonts.google.com>).

## features
`true`/`false` switches: `countdown`, `nowNext`, `installHint`.

Sections: `program`, `stay`, `venues` (the Locations screen), `gallery`, `contacts`. These are only
**defaults**, used when the Settings tab has no `show_…` row for that section.
A `show_…` row in the sheet always wins, and needs no redeploy — see
[SHEET_SETUP.md → Showing or hiding sections](SHEET_SETUP.md#showing-or-hiding-sections).
Currently `stay` and `gallery` default to hidden.

## admin
Admin mode: tap the countdown on the home screen `taps` times (5) within `tapWindowMs`
(3000), then type the admin key (`ADMIN_KEY` in the Apps Script's Script properties, never
in this file). `keyDigits` (`6`): the key is that many digits — number keypad, typed as dots
with an eye button on the right to show it, sent when **Open** is tapped; `0` = any text. `sections` (`["stay", "documents"]`) are the sections only the admin sees, whatever the
Settings tab says. Which rows, columns and tabs only the admin receives is decided by the
Apps Script (`ADMIN_TABS`, `ADMIN_ROW_COLUMN`, `ADMIN_COLUMN_PREFIX` below), so guests'
phones never get them. The Program columns are `columns.program.adminOnly` (`admin_only`)
and `columns.program.adminNote` (`admin_note`).
The admin's phone keeps its copy of the Sheet apart from the guest's copy (saved before
admin mode began), so **Exit** shows the guest view at once, then refreshes it.

## documents
The admin-only Documents screen (`public/documents.js`; Drive folder and limits in
`Config.gs`, see [GALLERY_SETUP.md → Documents](GALLERY_SETUP.md#documents-admin-only)).
| Setting | Meaning |
|---|---|
| `endpoint` | The Apps Script web app (`BACKEND_URL`, the same as the Sheet's). |
| `maxUploadBytes` | Largest file, `20971520` (20 MB). Keep it the same as `DOCS_MAX_BYTES` in `Config.gs`: bigger files can't travel through Apps Script. Checked on the phone before sending. |
| `maxFilesPerUpload` | Files chosen in one go (`10`). They are sent one after another. |
| `requestTimeoutMs` / `uploadTimeoutMs` / `downloadTimeoutMs` | Give up on the list or a change (`20000`), on sending one file (`330000`, 5½ minutes: Apps Script stops at 6), on fetching one file (`180000`). |
| `categories` | The tick boxes when the Settings tab has no `doc_categories`: `["Event management", "Food", "Bills", "Accommodation"]`. |
| `toastMs` | How long "Saved to Downloads", "Categories saved" and "Deleted" stay on screen (`3000`). |

`sheet.settingKeys.docCategories` (`doc_categories`) is the Settings key of the list; the
screen's words are in `text.documents` (and `text.tiles.documents` / `text.titles.documents`).
Pictures (JPEG, PNG, GIF, WebP) open inside the app with **View**; PDFs and other files are
saved with **Download** and opened by the phone (its PDF viewer, Files, Drive…). **Share**
appears only where the phone can share that kind of file (most phones: PDFs and pictures).

## stay
For the admin-only Stay screen's nights and budget (see
[SHEET_SETUP.md → Times, nights and budget](SHEET_SETUP.md#times-nights-and-budget-optional-columns)).
| Setting | Meaning |
|---|---|
| `hotelRowName` | `"HOTEL_DETAIL"`: an Accommodation row with this name (any capitals) holds a hotel's details (times, flexible_checkin, price, paid = advance, allotted), not a guest. |
| `defaultCheckin` / `defaultCheckout` | A hotel's times when its HOTEL_DETAIL row's `checkin_time` / `checkout_time` are blank, or it has no such row (`"12 PM"` / `"11 AM"`). |
| `currency` | Put in front of prices: `"₹"`. Amounts are written the `locale` way (`₹1,71,000`). |

The new columns are in `columns.accommodation` (`arrivalDate` … `pickup`, `numRooms` = `num_rooms`, and the hotel's
`checkin` = `checkin_time`, `checkout` = `checkout_time`, `flexible` = `flexible_checkin`, `allotted`; read on HOTEL_DETAIL rows only),
`columns.locations` and `columns.contacts` (`adminOnly`, `adminNote`). Stay looks nothing up
in other tabs: hotels are told apart by the Accommodation `hotel` text alone. The calculation itself is in `public/stay-math.js`.

## nowWindowHours
How long an event can stay "Happening now" if the next event is far away.

## text
Every word shown on the site. Notable ones:
| Key | Example |
|---|---|
| `pageTitle` | Browser tab title: `"{bride} weds {groom}"` |
| `heroJoiner` | Word between the names on the home screen: `"weds"` |
| `countdownMany` | `"{days} days to go"` |
| `tiles.*` | Labels on the home tiles |
| `titles.*` | Titles at the top of each screen |
| `stay.searchPlaceholder` | Grey text inside the search box (keep it short — it can't wrap) |
| `stay.searchHint` | Small line under the search box; `""` hides it |
| `stay.noHotel` | Heading for guests with no hotel filled in |
| `stay.resultsMany` | `"{count} matches"` |
| `stay.views.*`, `stay.summaryTitle` | Admin Stay screen: the By hotel / Arrivals / Departures buttons and the Rooms & budget summary |
| `stay.early` / `stay.late` | `"Early arrival: +1 night"` / `"Late departure: +1 night"` (fixed check-in times only) |
| `stay.unpriced`, `undatedRooms`, `undatedGuests`, `wrongOrder`, `overAllotment` | Warning lines in the summary (`{count}`, `{hotel}`); `mixed`: a room's rows disagree on price / paid; `duplicateHotel`: two HOTEL_DETAIL rows for one hotel |
| `stay.stats.*`, `table.*`, `overShort`, `advance`, `roomsCount`, `perRoomNight` | The six tiles and the per-hotel tables they open |
| `stay.hotelTimes`, `roomsOf`, `roomsOver`, `roomsUsed`, `usualTimes`, `noDetailRow`, `perNight`, `roomMoney`, `nightsOne`, `nightsMany`, `people`, `at` | Hotel and room lines (`{checkin}`, `{checkout}`, `{used}`, `{allotted}`, `{free}`, `{over}`, `{marker}`, `{paid}`, `{due}`, `{price}`, `{count}`, `{hotel}`, `{room}`) |
| `status.dataUpdating` | Shown when a tab or column is missing in the sheet |
| `keyBox.*` | The eye button on the right of the admin key and gallery code boxes (both typed as dots): `show` ("Show") and `hide` ("Hide") are not shown, only read out by screen readers |
| `admin.*` | Admin mode: the key box (`title`, `keyLabel`, `open`, `cancel`, `checking`, `wrong`, `locked`, `failed`), the home-screen line (`bar`, `exit`), the `badge` ("Admin only") and `noteLabel` (in front of `admin_note`) used in Program, Locations and Contacts, and `ended` (shown when the key was changed and admin mode ended by itself) |

### text.gallery (Gallery wording)
Placeholders in `{braces}` are filled in by the site; keep them.

| Key | Where it shows |
|---|---|
| `comingSoonTitle` / `comingSoonBody` | Gallery screen while `gallery.endpoint` is empty |
| `subtitle` | Line under the title: `{count}` = number of photos |
| `subtitleOne` | The same line when there is exactly 1 photo |
| `tabAll` / `tabMine` | The two tabs: all photos / photos shared from this phone |
| `mineSubtitle` | Line under the title on the Photos by me tab |
| `addPhotos` | The big "Add photos" button |
| `emptyTitle` / `emptyBody` | All photos tab when nobody has shared yet |
| `mineEmpty` | Photos by me tab when this phone hasn't shared anything |
| `errorTitle` / `errorBody` | Card when the photos can't load (backend down or set up wrongly) |
| `offlineTitle` / `offlineBody` | Card when the phone is offline and nothing is saved on it |
| `savedNotice` | Note above the photos saved on the phone, when fresh ones can't load |
| `tryAgain` | Button on the error card and on the saved-photos note |
| `pausedNote` | Replaces Add photos while uploads are paused (keep it short) |
| `fullNote` | Replaces Add photos when Drive storage is full (keep it short) |
| `fullAction` | Button next to `fullNote`; opens Contacts |
| `panelTitle` | Title of the panel that opens after choosing photos |
| `panelMore` | Tile in that panel to choose more photos |
| `panelCamera` | Tile next to it that opens the phone's camera; the photo taken joins the others |
| `panelRemove` | Spoken label of the × on a chosen photo (screen readers) |
| `nameLabel` / `nameOptional` | Label of the name box, and the "(optional)" after it |
| `nameHint` | Small line under the name box; `{name}` = what they typed |
| `uploadButton` | Button that sends the chosen photos |
| `useGoogleName` | Link under the Upload button to use the Google name (only when sign-in is set up); tapped, Google's button shows there |
| `usingGoogleName` | Green line in place of the name box once signed in: `{name}` = the Google name |
| `notYou` | Small link under that line; signs this phone out (the name box comes back) |
| `tooMany` | When more than `maxPhotosPerUpload` are chosen; `{max}` = that number |
| `uploading` | Progress line: `{done}` of `{total}` |
| `keepOpen` | Small line under the progress line |
| `uploadFailed` | On a photo that didn't upload (tap it to try again) |
| `unsupported` | On a chosen file that can't be read as a photo |
| `by` | Name on a photo in the full-screen viewer: `{name}` |
| `byPrefix` | Under each grid photo, before the name (the name follows in bold), e.g. `By` |
| `byGuest` | Under each grid photo that has no name, e.g. `By a guest` |
| `today` / `yesterday` | Photo time on those days: `{time}` |
| `dayTime` | Photo time on other days: `{date}`, `{time}` |
| `loading` | Spoken label of the three moving bars shown while the first photos are on their way |
| `counter` | In the photo viewer: `{n}` of `{total}` |
| `heartLabel` | Spoken label of the heart button |
| `close` / `prev` / `next` | Spoken labels of the viewer's ×, ‹ and › buttons |
| `delete` | Delete button on your own photos (Photos by me tiles and the viewer) |
| `save` | Save button at the top of the full-screen viewer, next to × (the site puts a download icon in front; three moving bars replace both while the photo is fetched) |
| `saved` / `saveFailed` | Small black note at the bottom after Save worked / didn't. Browsers never tell the site the real folder, so keep it general ("Saved to Downloads") |
| `confirmTitle` / `confirmRemove` / `confirmKeep` | The "remove this photo?" question and its two buttons |
| `otherPhoneTitle` | Heading above Google's sign-in button at the end of Photos by me |
| `signInNote` | Small line under that button |
| `privacyLine` | Tiny last line with the privacy link: on the sign-in card (signed in or out), and in the panel under Google's button. `{link}` = where `privacyLink` goes |
| `privacyLink` | The privacy link's words, e.g. `Privacy Policy` |
| `signedInAs` | Shown after signing in: `{name}` = the Google name |
| `signedInNoName` | The same, when the Google account has no name |
| `signOut` | Sign-out button |
| `signOutFailed` | When signing out didn't work |
| `signInUnavailable` | Where the sign-in button would be, when sign-in can't work there (e.g. an app's built-in browser) |
| `errors.offline` | Upload, delete or heart failed: the phone is offline |
| `errors.unavailable` | … the backend can't be reached |
| `errors.busy` | … too many guests at once (the phone tries again) |
| `errors.full` | … Drive storage is full |
| `errors.paused` | … uploads are paused (`gallery_uploads` = `no`) |
| `errors.invalid` | … the photo or request wasn't accepted |
| `errors.forbidden` | … deleting a photo that isn't yours |
| `errors.too_large` | … the photo is larger than the backend accepts |
| `errors.rate_limited` | … too many uploads from one phone in an hour |
| `errors.signin_failed` | … Google sign-in didn't work |
| `errors.key` / `errors.tries` | … the gallery code was refused / too many wrong codes (the code box then shows instead) |
| `code.*` | The gallery code card, shown only when `GALLERY_KEY` is set in the Apps Script: `title`, then numbered `steps` telling guests where to find the code, then the code box as the last step (its words: `label`; button: `open`). `wrong` / `tries` show when a code was refused / too many wrong ones |
| `code.steps` | One entry per step: `text`, and optionally a picture under it: `image` (path, e.g. `assets/code-step-1.jpg`), `width` / `height` (the file's size in pixels, so the card doesn't jump while it loads) and `alt` (what the picture shows, read out by screen readers); pictures are shown at three quarters of the card's width, centred. `{copy}` in `text` becomes a small button holding the word in `copy` (e.g. `wedappcode`); tapping it copies the word, so guests can paste it into WhatsApp's search. `{example}` becomes the words in `example` (e.g. `e.g. 123456`), in italics. Where a phone can't copy from a web page, the word is shown without the button. The pictures are WhatsApp screenshots shrunk to 1080 px wide (about 20 KB each); `[]` = no steps, just the code box |
| `code.copy` / `code.copied` | The copy button's words, before / for a moment after tapping it (`gallery.copiedMs`) |

### text.privacy (privacy page)
The words of `privacy.html`. Plain text only (no `{placeholders}`); the page needs no
Sheet, so it always opens.

| Key | Where it shows |
|---|---|
| `title` | Title at the top of the page (and the browser tab) |
| `intro` | Short line under the title |
| `contactLink` | Button under a section marked `contact: true`; goes to `gallery.privacyContactsUrl` |
| `sections` | The cards, in order: each `{ heading: "...", paragraphs: ["...", "..."] }`, plus `contact: true` for a "Contact the family" button. Add, remove or reword sections freely. |

## Gallery backend settings (apps-script/Config.gs)

These live in `Config.gs` in the **Apps Script editor** (the file in the project folder
is a copy; keep the two alike). `Config.gs` is private: never copy its values into
`site-config.js`, which every guest's phone downloads. After any change: save, then
Deploy → Manage deployments → Edit → **New version**
([GALLERY_SETUP.md](GALLERY_SETUP.md#after-changing-any-gs-file-publish-a-new-version)).

| Key | Default | What it does |
|---|---|---|
| `OWNER_EMAIL` | the wedding account (filled in) | Who gets the "storage nearly full" email. `setup` also only reuses a folder or spreadsheet that belongs to this account. Never shown to guests. |
| `WEDDING_SHEET_ID` | the wedding Sheet's ID | The wedding Sheet. It can be private: this script runs as its owner and is the only thing that reads it for the site (the tabs in `SITE_TABS`, and the Settings tab for the pause switch). |
| `SETTINGS_TAB` | `Settings` | Tab in the wedding Sheet with the key/value settings. |
| `SITE_TABS` | `Settings`, `Program`, `Accommodation`, `Locations`, `Contacts` | The only tabs of the wedding Sheet the site can ask for; any other tab (private notes, a guest list) is never given out. Must match `sheet.tabs` in `site-config.js`. |
| `ADMIN_TABS` | `Accommodation` | Tabs only admin mode receives. Guests get an empty tab, which also replaces any copy saved on their phone earlier. |
| `ADMIN_ROW_COLUMN` | `admin_only` | A row with `yes` in this column (any tab) is left out for guests. |
| `ADMIN_COLUMN_PREFIX` | `admin_` | Columns whose header starts with this (any tab, e.g. `admin_note`) are left out for guests. |
| `ADMIN_TRIES_PER_HOUR` | `20` | Wrong admin keys allowed per hour, from all phones together; after that admin mode is refused for the rest of the hour. The key itself is the Script property `ADMIN_KEY` ([GALLERY_SETUP.md](GALLERY_SETUP.md#admin-key-and-gallery-code)). |
| `GALLERY_TRIES_PER_HOUR` | `10` | Wrong gallery codes allowed per phone per hour. The code itself is the Script property `GALLERY_KEY`. |
| `SITE_CACHE_SECONDS` | `10` | How long a tab's rows are remembered between requests: the Sheet is read at most once per tab per this many seconds, however many guests ask. An edit in the Sheet (laptop or Sheets app) reaches the site within about this long plus `sheet.refreshAfterMs`. Any value from 1 to 21600 works (the "every 1, 5, 10, 15 or 30 minutes" limit is only for timer triggers); lower = fresher edits but more Sheet reads. |
| `UPLOADS_KEY` | `gallery_uploads` | Settings key of the pause switch: `no` (or `n`, `false`, `0`, `off`, `hide`) pauses uploads. Missing or blank = open. |
| `GOOGLE_CLIENT_ID` | blank | Google sign-in client ID; must be the same as `gallery.googleClientId` in `site-config.js`. Blank = every sign-in is refused. |
| `TOKENINFO_URL` | Google's token-check address | Where a guest's sign-in is checked with Google. Leave it. |
| `FOLDER_NAME` | `Wedding guest photos` | Name of the Drive folder `setup` creates for the photos (anyone with the link can view). |
| `DATA_SHEET_NAME` | `Wedding gallery data (private)` | Name of the private spreadsheet `setup` creates in My Drive (photos, hearts, phones). |
| `DRIVE_FOLDER_ID` | blank | The photos folder: its Drive link or bare ID. Blank = the one `setup` created. |
| `DATA_SHEET_ID` | blank | The private data spreadsheet's ID. Blank = the one `setup` created. |
| `STORAGE_WARN_PERCENT` | `85` | Drive storage used (%) at which the owner is emailed (at most once a day). Checked when a guest next shares a photo, not on a schedule. |
| `STORAGE_STOP_PERCENT` | `98` | Drive storage used (%) at which adding photos stops ("album full"). Starts again by itself once there is room. |
| `WARN_MAIL_SUBJECT` / `WARN_MAIL_BODY` | "Wedding gallery: Google Drive is {percent}% full" / a short explanation | The storage email. `{percent}`, `{used}` and `{limit}` (GB) and `{stop}` (%) are filled in. |
| `TIME_ZONE` | `Asia/Kolkata` | Time zone for photo file names and for "once a day". Blank = the script's own. |
| `MAX_PHOTO_BYTES` | `10485760` (10 MB) | Largest photo accepted. The site shrinks photos well below this. |
| `NAME_MAX_LENGTH` | `40` | Longest guest name kept; longer names are cut. |
| `PAGE_SIZE_MAX` | `60` | Most photos in one list answer, whatever the site asks for. |
| `RATE_LIMIT_PER_HOUR` | `100` | Most uploads accepted from one phone in one hour. |
| `SETTINGS_CACHE_SECONDS` | `300` | How long the pause switch's value is remembered (the site itself hides Add photos as soon as it reads the Sheet). |
| `STORAGE_CACHE_SECONDS` | `300` | How long the Drive storage check is remembered, and how long a "Drive full" error keeps uploads stopped before Drive is asked again. |
| `LIST_CACHE_SECONDS` | `1200` | How long the photo, heart and phone lists are remembered between requests (so most requests don't wait for the spreadsheet). Uploads, hearts, deletes and sign-ins through the site still show at once; only edits typed by hand into the data spreadsheet wait for the next Drive sync. Keep it longer than `SYNC_MINUTES`: each sync reads the lists again. |
| `CACHE_CHUNK_BYTES` | `90000` | Largest piece the remembered lists are cut into (Google's limit is 100 KB). Leave it. |
| `SYNC_MINUTES` | `15` | How often photos trashed or restored in Drive leave / come back to the site. Only 1, 5, 10, 15 or 30 (anything else means 15). Lower = more of Google's daily timer allowance (about 90 minutes a day on a free account). Run `setup` again after changing it. |
| `SYNC_MAX_SECONDS` | `240` | Longest the sync may spend listing the photos folder; if Drive is slower, nothing changes and the next run tries again. |
| `LOCK_WAIT_MS` | `10000` | How long a change (heart, upload, delete) waits for another one to finish before answering "busy" (the phone then tries again). |
| `DOCS_FOLDER_ID` | blank | The Documents folder (`Rishika Marriage/App Documents`): its Drive link or bare ID. Blank = the Documents screen says "not set up yet". Keep its sharing **Restricted** ([GALLERY_SETUP.md → Documents](GALLERY_SETUP.md#documents-admin-only)). |
| `DOCS_MAX_BYTES` | `20971520` (20 MB) | Largest document accepted (also: largest file put in by hand that the app will open). Same as `documents.maxUploadBytes`. |
| `DOCS_NAME_MAX_LENGTH` / `DOCS_MAX_CATEGORIES` | `120` / `20` | Longest file name kept; most categories on one file. |
| `DOCS_LIST_CACHE_SECONDS` | `60` | How long the folder's list is remembered. Changes made in the app show at once; files added, renamed or trashed directly in Drive show within this long. |
| `DOCS_CATEGORIES_LABEL` / `DOCS_BY_LABEL` | `Categories:` / `Added by:` | The two lines written into each file's Drive description. |

## Not in this file
- **App name under the home-screen icon** — `public/manifest.webmanifest` (`name`, `short_name`). Browsers read that file directly, so it can't come from here.
- **Wedding data** — the Google Sheet (see SHEET_SETUP.md).
