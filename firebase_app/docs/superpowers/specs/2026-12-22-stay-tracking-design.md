# Stay tracking (times, nights, budget), admin contacts, Venues → Locations

Date: 2026-12-22 (wedding 1 Jan 2027). Short design (small change), owner-approved in chat.

## Why
The owner wants to track guests' arrival/departure times, hotel nights and the room budget
from the admin-only Stay screen, add a few contacts only the admin sees, and list hotels
(with map links) under a screen called "Locations" instead of "Venues".

## Decisions (owner)
- Nights per room are calculated, never typed.
- Per hotel "flexible check-in" checkbox:
  - ticked: nights = ceil((departure − arrival) / 24 h), at least 1;
  - not ticked (strict): arriving before the hotel's check-in time adds the previous night,
    leaving after its check-out time adds the next night.
- Hotel times and the checkbox live in the **Locations** tab as `admin_checkin`,
  `admin_checkout`, `admin_flexible` (approach A). Columns starting `admin_` are already
  stripped for guests by the Apps Script, so this is a hosting-only change.
- "Venues" is shown as "Locations" (tile, title, empty text).
- Contacts: rows with `admin_only` = yes reach only the admin (already true server-side);
  the site now marks them "Admin only" and shows `admin_note`, like Program.

## Approaches considered
- A (chosen): hotel info as `admin_` columns in Locations. One tab, no Apps Script change;
  guests still see hotel name/address/map (useful to them).
- B: separate admin-only Hotels tab. Cleaner separation, but needs an Apps Script
  update (SITE_TABS / ADMIN_TABS) and a new tab for helpers, 10 days before the wedding.

## Builder's calls (proposed by Claude, open to correction)
- New optional Accommodation columns: `arrival_date`, `arrival_time`, `departure_date`,
  `departure_time`, `price` (per room per night), `paid` (already paid for the room),
  `people` (blank = 1), `phone`, `travel`, `pickup` (yes/no).
- Missing guest time = the hotel's time (no extra night). Missing hotel times = the
  site-config defaults (12 PM check-in, 11 AM check-out). Missing dates = no nights, counted
  in the summary as "without dates".
- Guests with the same hotel + room number share one room: the room runs from the earliest
  arrival to the latest departure; price and paid are read from the first row of that room
  that has them (type them once per room). A guest without a room number is a room alone.
- Amounts accept "4500", "4,500", "₹4,500", "Rs. 4,500.50".
- Stay screen: a summary card (rooms, people, nights, cost, paid, due, warnings), three
  views — By hotel / Arrivals / Departures — search works in all three; hotel headings show
  times, flexible/strict, per-hotel totals and a Map button (matching Locations row).
- Internal route/ids stay `venues` (`#venues` links keep working). Settings accepts
  `show_locations` and, as before, `show_venues`.
- The calculation lives in `public/stay-math.js` (plain functions, unit-tested).

## After review (same day)
- Due = what rooms with a known cost still owe (a payment on a room without dates or price
  doesn't lower it); Paid = everything paid.
- A shared room whose rows disagree on price or paid shows a warning (the first value is used).
- A time cell holding a date and time ("13/12/2026 10:00:00") uses the time at its end.
- Owner, later the same day: Accommodation's hotel names are short keywords, not the
  Locations names, so **no linkage between the tabs**. Hotel times and the flexible tick
  moved to Accommodation (`checkin_time`, `checkout_time`, `flexible_checkin`, once per
  hotel on any row; first time wins, a warning if rows differ; `true` / `yes` on any row =
  flexible). flexible_checkin is plain text, not a Sheets tick box (the owner's tick box
  gave "data validation failed").
  Stay has no Map button; Locations shows no hotel times. This supersedes approach A above.
- Owner, later again: hotel details in **HOTEL_DETAIL rows** of Accommodation (name =
  HOTEL_DETAIL, `stay.hotelRowName`; hotel = the key the guests' rows use, e.g. "Townhall
  old" / "Townhall new", never exposed in Locations): checkin_time, checkout_time,
  flexible_checkin, price (usual per night; a guest row's price wins), paid (advance to the
  hotel: in Paid, off Due), allotted (rooms given; Free = allotted − rooms in use, over →
  warning). Per-guest-row hotel times dropped. Free for the whole stay (not per night).
- Summary: the "Nights" tile (sum of room-nights, misleading) replaced by **Free**. Every
  tile has a ⌄ and opens a per-hotel table under the tiles (Rooms/People/Free → Used /
  Allotted · Free · People; Cost/Paid/Due → Cost · Paid · Due with the advance noted), the
  tapped column lit; tap again closes. Hotel headings: times + "Rooms 8 of 10 · 2 free"
  only (money moved to the table, no duplication).
- `num_rooms` (owner): a guest row taking several rooms ("Ravi & family" × 5) instead of
  copying the row. count = largest num_rooms among a room's rows (blank = 1); cost = count ×
  nights × price; Rooms / Free / warnings count it; paid is the row's total. `people` stays a
  head count only (never in the cost).
- Built and tested 2026-12-22 (296 tests pass); sw cache site-v10. Hosting-only rollout:
  docs/DEPLOY.md "Rolling out Stay times & budget…".
