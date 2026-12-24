# Google Sheet setup (the wedding data)

The site shows all wedding details from one Google Sheet. The Sheet stays
**private**: the site never reads it directly, it asks the Apps Script web app
([GALLERY_SETUP.md](GALLERY_SETUP.md)), which reads the Sheet as you. Anyone you add
as an editor can update it from the Google Sheets app on their phone. Guests see the
change within about 40 seconds on a phone that has the site open, and at once on a
phone that opens it — no redeploy needed (the script remembers each tab for
`SITE_CACHE_SECONDS`, 10 seconds; a phone looks again when it returns to the site after
`sheet.refreshAfterMs`, 30 seconds).

## 1. Create the sheet

1. Go to <https://sheets.google.com> and create a blank spreadsheet. Name it, e.g. "Wedding site data".
2. Create five tabs (bottom of the screen) named **exactly**:
   `Settings`, `Program`, `Accommodation`, `Locations`, `Contacts`
3. In row 1 of each tab, type the headers listed under [Columns](#columns)
   below, then add your details from row 2 down.

## 2. Make every cell plain text (important)

Select everything in each tab (click the top-left corner box) →
**Format → Number → Plain text**.

Why: otherwise Google converts values on its own — phone numbers lose the
`+` and `07:30` turns into a decimal. The site shows each cell exactly as the
Sheet shows it.

## 3. Share it

1. **Share** button → General access → **Restricted** (the default). The Sheet is
   private: nobody can open it by its address, only the people you add.
2. Add your helpers by their Google account email as **Editor**. (The Apps Script runs
   as the account that owns the Sheet, so it needs nothing more. If you run the script
   from another account, add that account as a **Viewer** too.)
3. Copy the sheet ID from the address bar:
   `https://docs.google.com/spreadsheets/d/`**`1AbC...xyz`**`/edit`
   and paste it into `apps-script/Config.gs` → `WEDDING_SHEET_ID`, then publish a new
   version of the script ([GALLERY_SETUP.md](GALLERY_SETUP.md#after-changing-any-gs-file-publish-a-new-version)).
   **Do not** put the ID in `public/site-config.js`: every phone downloads that file.
4. In the Apps Script editor choose **checkSheetAccess** → **Run**. The log should show
   the number of rows in each of the five tabs. A tab it can't find is named there (the
   names must match `SITE_TABS` in `Config.gs` and `sheet.tabs` in `site-config.js`).
   Tabs you add yourself (private notes...) are never given to the site unless you add
   them to `SITE_TABS`.

## 4. Protect the header row (recommended)

For each tab: select row 1 → **Data → Protect sheets and ranges** → set
permissions so only you can edit. Helpers can still change everything below.

## Columns

Row 1 must contain these headers (capitals don't matter). Extra columns are
ignored, so you can add your own notes columns.

### Settings (two columns: `key`, `value`)
| key | example value |
|---|---|
| bride | Ananya |
| groom | Rohan |
| wedding_date | 2026-12-12 |
| city | Hyderabad |
| tagline | Together with our families, we invite you to celebrate with us |
| show_stay | no |
| doc_categories | Event management, Food, Bills, Accommodation |

`doc_categories` (optional) is the list of tick boxes on the admin-only **Documents**
screen, separated by commas, in the order shown. Blank or missing = the list in
`site-config.js` (`documents.categories`). Renaming or removing one later doesn't touch the
files: a category still on a file keeps showing (after the list).

The `show_…` rows are optional — see [Showing or hiding sections](#showing-or-hiding-sections).

### Program
| date | time | event | venue | note | admin_only | admin_note |
|---|---|---|---|---|---|---|
| 2026-12-12 | 7:45 AM | Muhurtham | Royal Convention Hall | | | Priest arrives 7:15 |
| 2026-12-12 | 9:30 AM | Surprise dance | Royal Convention Hall | | yes | Music on Ravi's phone |

- **date**: `YYYY-MM-DD` is safest. `12/12/2026` and `12 Dec 2026` also work.
- **time**: `7:45 AM`, `7 PM` or `19:45`. It is shown exactly as typed.
- **venue**: if it matches a name in the Locations tab, a "Map" link appears.
- Rows can be in any order; the site sorts by date and time.
- **admin_only** (optional): `yes` = only you see this row, in admin mode (marked
  "Admin only"). Guests' phones never receive it. Blank or `no` = everyone sees it.
- **admin_note** (optional): a note only you see, in admin mode, in a pink box under the
  event. Guests' phones never receive it. (Any column whose header starts with `admin_`
  is admin-only, in every tab.)

### Accommodation
| sno | name | alias | hotel | room | note |
|---|---|---|---|---|---|
| 1 | Priyanka | Peddakka | Hotel Sapphire | 101 | Check-in from 12 PM |

- Guests search by name. Partial names and any word order work.
- **alias** (optional): what the family calls the person. It is **never shown**
  on the site — it only helps search, so typing "peddakka" finds Priyanka.
  Several aliases go in one cell separated by commas: `Peddakka, Akka`.
- The list is grouped under each **hotel** (in the order hotels first appear in
  the sheet) and sorted by **room** inside each hotel; the site numbers the
  rows 1, 2, 3… itself. `sno` only decides the order for people in the same room.
- **Only you see this tab, in admin mode.** Room details are sent to guests personally,
  so guests' phones never receive this tab, and `show_stay` makes no difference.

#### Times, nights and budget (optional columns)

Add any of these columns to the Accommodation tab (anywhere, any order):

| arrival_date | arrival_time | departure_date | departure_time | price | paid | people | num_rooms | phone | travel | pickup |
|---|---|---|---|---|---|---|---|---|---|---|
| 31/12/2026 | 6:00 AM | 02/01/2027 | 4:00 PM | 4,500 | 5,000 | 2 | | 9876543210 | Train 12728, Rajahmundry | yes |

- **arrival_date / departure_date**: like the Program's dates (`31/12/2026`, `2026-12-31`,
  `31 Dec 2026`). **arrival_time / departure_time**: `6:00 AM`, `6 pm`, `18:00`. A blank
  time counts as the hotel's check-in / check-out time (so no extra night).
- **price**: the room's price **per night**. **paid**: what is already paid for the room.
  `4500`, `4,500` and `₹4,500` all work. People sharing a room have one row each with the
  same **hotel** and **room**: the room is counted **once**, so type price and paid on just
  one of those rows (the first one filled in is used).
- **people**: how many **people** the row stands for (blank = 1), e.g. `4` for "Ravi &
  family". Only a head count (People tile, "4 people" by the name): it never changes the cost.
- **num_rooms**: how many **rooms** the row takes (blank = 1). "Ravi & family" with
  `num_rooms` 5 = 5 rooms: Rooms / Free count 5 and the cost is 5 × nights × price — no need
  to copy the row 5 times. `paid` on that row is the total for all its rooms. (Copies of a
  row with the **same room number** are still one room; copies with **no** room number are
  one room each.)
- **phone** (a Call link), **travel** (train / flight / bus, shown as typed), **pickup**
  (`yes` = shows a Pickup badge).

#### Hotel rows (HOTEL_DETAIL)

Each hotel gets **one row of its own** in the same tab, best at the top. Type
`HOTEL_DETAIL` as its **name** and the hotel in **hotel**, exactly as the guests' rows
call it. It isn't a guest: it never shows in the list, the search or the people count.

| name | hotel | price | paid | allotted | checkin_time | checkout_time | flexible_checkin |
|---|---|---|---|---|---|---|---|
| HOTEL_DETAIL | Townhall old | 3,000 | 20,000 | 10 | 12 PM | 11 AM | |
| HOTEL_DETAIL | Townhall new | 4,500 | | 6 | 2 PM | 12 PM | true |
| Priyanka | Townhall old | | 5,000 | | | | |

- **hotel**: the name the site uses for that hotel. Guests' rows belong to it when their
  **hotel** is spelled the same (capitals and spaces don't matter), so short names like
  `Townhall old` / `Townhall new` are fine. Nothing here has to match the Locations tab,
  and guests never see these names.
- **price**: the hotel's usual price **per night**, used for every room of that hotel that
  has no price on its own rows. A price on a guest row (e.g. a suite) wins for that room.
- **paid**: an **advance paid to the hotel** (not for one room). It is added to the
  hotel's Paid and taken off its Due.
- **allotted**: how many rooms the hotel gave you. **Free** = allotted − rooms in use (each
  room number counts once; a guest with no room number yet counts as a room). More rooms
  than allotted → a warning "… rooms over the allotment".
- **checkin_time / checkout_time**: e.g. `12 PM`, `11 AM`. Blank (or no HOTEL_DETAIL row
  for that hotel) = the usual times in `site-config.js` (`stay.defaultCheckin` /
  `defaultCheckout`, now 12 PM / 11 AM).
- **flexible_checkin**: type `true` (or `yes`) = flexible check-in. Anything else, or
  blank, = fixed times. Type it as plain text — **don't** use Insert → Checkbox (a
  tick-box cell refuses typed words: "data validation failed"). If the column already has
  tick boxes: select its cells → **Data → Data validation → Remove rule**, then type.
- On guest rows these hotel columns are ignored. Hotels show in the order of their
  HOTEL_DETAIL rows. A second HOTEL_DETAIL row for the same hotel is ignored (the hotel
  shows a warning). The word `HOTEL_DETAIL` itself is set in `site-config.js`
  (`stay.hotelRowName`).

- **Nights are worked out by the site** — don't type them. A shared room runs from its
  earliest arrival to its latest departure. How the nights are counted depends on the
  hotel's **flexible_checkin**:
  - **true**: the hours from arrival to departure, in whole days rounded up (at least 1).
    31 Dec 6 AM → 2 Jan 4 PM = 58 hours = **3 nights**.
  - **anything else** (fixed times): arriving before check-in adds the night before; leaving
    after check-out adds the night after. With check-in 12 PM and check-out 11 AM, the same
    guest is **4 nights**, and the room says "Early arrival: +1 night" and "Late departure:
    +1 night".
- The Stay screen shows **Rooms & budget** at the top: six tiles — Rooms, People, Free,
  Cost, Paid, Due — plus warnings (rooms without dates or a price, hotels over their
  allotment). **Tap a tile** (the small ⌄ in its corner) for a table per hotel: Rooms,
  People and Free open *Used / Allotted · Free · People*; Cost, Paid and Due open
  *Cost · Paid · Due* (Paid shows the advance included). The tapped tile's column is
  highlighted; tap it again to close. Below, each hotel shows its times and "Rooms 8 of
  10 · 2 free", then each room's nights, cost, paid and due. **Arrivals** and
  **Departures** list everyone by day and time, with travel, pickup and Call — handy for
  arranging pickups and drops. The search box works in all three.

### Locations
| name | address | map_link | note | admin_only | admin_note |
|---|---|---|---|---|---|
| Royal Convention Hall | Road No. 1, Banjara Hills | https://maps.app.goo.gl/... | Parking at the back gate | | |
| Hotel Sapphire, Kakinada | Main Road, Kakinada | https://maps.app.goo.gl/... | | | Manager: Rao |

This tab is the **Locations** screen (it used to be called Venues): the wedding venues
and the **hotels** guests may want to find. To get a map link: open the place in Google
Maps → **Share** → **Copy link**. Only links starting with `http` are used.

- The names here are for guests and are **not linked** to the Accommodation tab: write
  them however reads best.
- **admin_only** (optional): `yes` = guests don't see this place at all (e.g. a hotel only
  family stays in). **admin_note** (optional): a note only you see.

### Contacts
| name | role | phone | whatsapp | admin_only | admin_note |
|---|---|---|---|---|---|
| Suresh | Rooms & check-in | 9876543210 | yes | | |
| Ramu | Driver (family car) | 9876543211 | yes | yes | Car keys with Ravi |

- **phone**: 10-digit numbers get the country code from `site-config.js`
  (`whatsappCountryCode`). Or write it in full: `+91 98765 43210`.
- **whatsapp**: `no` hides the WhatsApp button; anything else shows it.
- **admin_only** (optional): `yes` = a contact only you see, in admin mode (marked
  "Admin only"), e.g. drivers, caterers, hotel managers. Guests' phones never receive it.
- **admin_note** (optional): a note only you see, under the contact.

## Showing or hiding sections

Program, Stay, Locations, Gallery and Contacts can each be hidden — the home tile
disappears and the screen can't be opened, even from an old link. The data in
the tab stays as it is, so you can fill it in early.

In the **Settings** tab add a row (column `key`, column `value`):

| key | value |
|---|---|
| show_program | yes |
| show_stay | no |
| show_locations | yes |
| show_gallery | no |
| show_contacts | yes |
| gallery_uploads | yes |

- Change `no` → `yes` to reveal a section (e.g. Stay one week before the wedding).
  Guests see it the next time they open the site — no redeploy.
- If a row is missing or blank, the default from `site-config.js` (`features`)
  is used. Right now Stay and Gallery default to hidden; the rest are shown.
- `show_gallery`: the Gallery needs its backend set up first
  ([GALLERY_SETUP.md](GALLERY_SETUP.md)); until then it only says "Coming soon".
- `gallery_uploads`: `no` (or `off` / `hide`) pauses adding photos: guests can
  still look and heart, and see "Photo sharing is paused for now." where the Add
  photos button was. `yes` or blank = open. It reaches guests' phones within about
  1–5 minutes; no redeploy.
- The photos themselves are not in this Sheet: they are in a Drive folder, listed
  in a separate private spreadsheet that the Gallery setup creates.
- `show_locations` shows or hides the Locations screen. The old key `show_venues` still
  works too (if both are filled in, `show_locations` wins).
- `show_stay` does nothing any more: Stay only shows in admin mode (below).
- Hidden only means "not shown in the app": a hidden section's tab still reaches every
  phone. For anything private use `admin_only` / `admin_` columns, or the Accommodation
  tab. Those are left out by the Apps Script before anything is sent to a guest.

## Admin mode

Admin mode lets you see the private parts on the site. Tap the countdown on the home
screen ("10 days to go") **5 times quickly**. A box asks for the 6-digit **admin key** (number
keypad, typed as dots; the eye button shows them; then tap **Open**). The taps alone do nothing; only the
right key turns it on. While it is on, the home screen
shows "🔒 Admin mode · Exit" at the bottom, the **Stay** and **Documents** tiles appear (Stay
with times, nights and budget; Documents with the family's files, see
[GALLERY_SETUP.md → Documents](GALLERY_SETUP.md#documents-admin-only)), and **Program**, **Locations** and **Contacts** show their `admin_only` rows
(marked "Admin only") and `admin_note` notes. The phone stays in admin mode
until you tap **Exit**, which goes straight back to the guest view.

The whole **Accommodation** tab is admin-only (no extra columns needed): guests' phones
never receive it. In other tabs, a row with `yes` in an `admin_only` column and any column
whose name starts with `admin_` (e.g. `admin_note`) reach only the admin.

The key is not in the Sheet or the site's files. It is in the Apps Script, so only the
wedding Google account can see or change it:
[GALLERY_SETUP.md → Admin key and gallery code](GALLERY_SETUP.md#admin-key-and-gallery-code).
If you change it, every phone that was in admin mode leaves it the next time it opens
the site.

## Rules for helpers

- Don't rename tabs or change row 1.
- One person/event/place per row. Empty rows are skipped.
- After editing, reopen the site to check.
- If a section on the site says "being updated", a tab or header name was
  probably changed — undo it with **File → Version history**.
