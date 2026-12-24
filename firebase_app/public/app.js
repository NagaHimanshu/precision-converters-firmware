/* Wedding site logic. Contains no wedding content: all text, links, images and
   colours come from site-config.js; all wedding data comes from the Google Sheet. */
(function () {
  "use strict";

  const CFG = self.SITE_CONFIG;
  const T = CFG.text;
  const COLS = CFG.sheet.columns;
  const CACHE_KEY = "site-data";               // the guest's copy of the Sheet
  const ADMIN_CACHE_KEY = "site-data-admin";   // the admin's copy, kept apart so Exit can show the guest's at once
  const HINT_KEY = "install-hint-dismissed";
  const ADMIN_KEY_STORE = "admin-key";       // the admin key, on the admin's own phone only
  const GALLERY_CODE_KEY = "gallery-code";   // the gallery code this phone typed
  const GALLERY_NEEDS_CODE_KEY = "gallery-needs-code";   // "1" = the backend asked this phone for a code
  const YES = /^(y|yes|true|1|on|show)$/i;
  const NO = /^(n|no|false|0|off|hide)$/i;

  // Columns a tab cannot work without; others are optional.
  const REQUIRED = {
    settings: ["key", "value"],
    program: ["date", "time", "event"],
    accommodation: ["name", "room"],
    locations: ["name"],
    contacts: ["name", "phone"],
  };

  let model = null;
  let lastFetch = 0;
  let navigatedInApp = false;
  let programScrolled = false;
  let adminKey = "";   // set (from storage) once the Apps Script has accepted it

  /* ---------- Small helpers ---------- */

  const $ = (id) => document.getElementById(id);

  function fill(template, vars) {
    return String(template).replace(/\{(\w+)\}/g, (m, k) => (vars[k] != null ? vars[k] : m));
  }

  function h(tag, props, ...kids) {
    const node = document.createElement(tag);
    for (const [k, v] of Object.entries(props || {})) {
      if (v == null || v === false) continue;
      if (k === "class") node.className = v;
      else if (k.startsWith("on")) node.addEventListener(k.slice(2), v);
      else node.setAttribute(k, v);
    }
    for (const kid of kids.flat()) {
      if (kid == null || kid === false || kid === "") continue;
      node.append(kid instanceof Node ? kid : String(kid));
    }
    return node;
  }

  function norm(s) {
    return String(s || "")
      .normalize("NFD")
      .replace(/[̀-ͯ]/g, "")
      .toLowerCase()
      .replace(/[^\p{L}\p{N}]+/gu, " ")
      .trim();
  }

  // Links typed into the sheet are only used if they are web addresses.
  function safeUrl(url) {
    return /^https?:\/\//i.test(String(url || "").trim()) ? String(url).trim() : null;
  }

  function storageGet(key) {
    try { return localStorage.getItem(key); } catch (e) { return null; }
  }

  function storageSet(key, value) {
    try { localStorage.setItem(key, value); } catch (e) { /* private mode: ignore */ }
  }

  function storageRemove(key) {
    try { localStorage.removeItem(key); } catch (e) { /* private mode: ignore */ }
  }

  // An Error carrying the backend's short code (e.g. "admin").
  function codeError(code) {
    const err = new Error("Refused: " + code);
    err.code = code;
    return err;
  }

  /* ---------- Icons (decorative line art, no content) ---------- */

  const ICONS = {
    program: '<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M3 10h18M8 3v4M16 3v4"/><path d="M12 18.4s-3-1.8-3-3.7a1.6 1.6 0 0 1 3-.8 1.6 1.6 0 0 1 3 .8c0 1.9-3 3.7-3 3.7z"/>',
    stay: '<path d="M3 19V6M3 15h18v4M21 15v-2.5A3.5 3.5 0 0 0 17.5 9H11v6"/><circle cx="7" cy="11.5" r="1.8"/>',
    venues: '<path d="M12 21s-7-6.1-7-11.5a7 7 0 0 1 14 0C19 14.9 12 21 12 21z"/><circle cx="12" cy="9.5" r="2.5"/>',
    gallery: '<path d="M4 8h3l2-3h6l2 3h3a1 1 0 0 1 1 1v10a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V9a1 1 0 0 1 1-1z"/><circle cx="12" cy="13.5" r="3.8"/>',
    phone: '<path d="M5 4h3.5L10 8 7.8 9.4a11 11 0 0 0 6.8 6.8L16 14l4 1.5V19a1.5 1.5 0 0 1-1.6 1.5A16.5 16.5 0 0 1 3.5 5.6 1.5 1.5 0 0 1 5 4z"/>',
    back: '<path d="M15 5l-7 7 7 7"/>',
    navigate: '<path d="M3 11l18-8-8 18-2-8-8-2z"/>',
    whatsapp: '<path d="M4 20l1.3-3.9A8 8 0 1 1 8 19z"/><path d="M9.5 9.5c.3 2 2 4 5 5"/>',
    download: '<path d="M12 3.5v11M7.5 10l4.5 4.5 4.5-4.5"/><path d="M4 15.5v3a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-3"/>',
    eye: '<path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12z"/><circle cx="12" cy="12" r="3"/>',
    eyeOff: '<path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12z"/><circle cx="12" cy="12" r="3"/><path d="M4 4l16 16"/>',
    copy: '<rect x="9" y="9" width="11" height="11" rx="2"/><path d="M15 9V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v7a2 2 0 0 0 2 2h3"/>',
    check: '<path d="M5 12.5l4.5 4.5L19 7.5"/>',
    chevron: '<path d="M6 9.5l6 6 6-6"/>',
    documents: '<path d="M7 3h7l5 5v12a1 1 0 0 1-1 1H7a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1z"/><path d="M14 3v5h5M9 13h6M9 17h6"/>',
    image: '<rect x="3" y="4" width="18" height="16" rx="2"/><circle cx="9" cy="10" r="2"/><path d="M21 16l-5-5-9 9"/>',
    share: '<circle cx="18" cy="5" r="2.5"/><circle cx="6" cy="12" r="2.5"/><circle cx="18" cy="19" r="2.5"/><path d="M8.2 10.8l7.6-4.4M8.2 13.2l7.6 4.4"/>',
    trash: '<path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13"/>',
    plus: '<path d="M12 5v14M5 12h14"/>',
  };

  const SPRIG =
    '<svg class="sprig" viewBox="0 0 48 48" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" aria-hidden="true">' +
    '<path d="M6 42C14 32 24 20 36 11"/>' +
    '<path d="M14 33q-7-1-9-6q6-1 9 6z"/><path d="M14 33q1-7 6-9q1 6-6 9z"/>' +
    '<path d="M23 23q-7-1-9-6q6-1 9 6z"/><path d="M23 23q1-7 6-9q1 6-6 9z"/>' +
    '<circle cx="39" cy="9" r="2"/><circle cx="39" cy="4.5" r="2.3"/><circle cx="43.3" cy="7.6" r="2.3"/>' +
    '<circle cx="41.6" cy="12.6" r="2.3"/><circle cx="36.4" cy="12.6" r="2.3"/><circle cx="34.7" cy="7.6" r="2.3"/></svg>';

  function icon(name) {
    const t = document.createElement("template");
    t.innerHTML =
      '<svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" ' +
      'stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + ICONS[name] + "</svg>";
    return t.content.firstElementChild;
  }

  /* ---------- Theme ---------- */

  function applyTheme() {
    const root = document.documentElement.style;
    for (const [name, value] of Object.entries(CFG.theme.colors)) {
      root.setProperty("--" + name.replace(/[A-Z]/g, (c) => "-" + c.toLowerCase()), value);
    }
    root.setProperty("--font-script", '"' + CFG.theme.fonts.script + '"');
    root.setProperty("--font-body", '"' + CFG.theme.fonts.body + '"');
    document.head.append(h("link", { rel: "stylesheet", href: CFG.theme.fonts.url }));
    document.querySelector('meta[name="theme-color"]').content = CFG.theme.colors.background;
  }

  /* ---------- Data loading ---------- */

  // One request to the Apps Script web app, which reads the (private) Sheet and answers with
  // every tab as rows of text, header row first. A tab it couldn't read comes back empty and
  // keeps its last saved copy (see refresh); only a failure of the whole request throws
  // (err.code = the backend's code, e.g. "admin" for a refused admin key).
  // key: the admin key to send ("" = a guest). Resolves { raw, admin }.
  async function fetchRaw(key) {
    const tabs = CFG.sheet.tabs;
    const raw = {};
    if (!CFG.sheet.endpoint) throw new Error("sheet.endpoint is empty in site-config.js");
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), CFG.sheet.requestTimeoutMs);
    let body;
    try {
      const res = await fetch(CFG.sheet.endpoint, {
        method: "POST",
        headers: { "Content-Type": "text/plain;charset=utf-8" },
        body: JSON.stringify(Object.assign({ action: "sheet", tabs: Object.values(tabs) }, key ? { admin: key } : {})),
        signal: controller.signal,
      });
      if (!res.ok) throw new Error("Sheet request " + res.status);
      body = JSON.parse(await res.text());
    } finally {
      clearTimeout(timer);
    }
    if (!body || body.ok !== true || !body.tabs) throw codeError(String(body && body.code));
    for (const [key, tab] of Object.entries(tabs)) {
      if (Array.isArray(body.tabs[tab])) raw[key] = body.tabs[tab];
      else console.warn("Tab failed:", tab);
    }
    if (!Object.keys(raw).length) throw new Error("No tab came back");
    return { raw, admin: body.admin === true };
  }

  // Turns raw rows into records keyed by the site's field names.
  function toTable(rows, columns, required) {
    rows = rows || [];
    const header = (rows[0] || []).map(norm);
    const index = {};
    for (const [field, label] of Object.entries(columns)) index[field] = header.indexOf(norm(label));
    const ok = required.every((f) => index[f] >= 0);
    const records = [];
    if (ok) {
      for (const r of rows.slice(1)) {
        const rec = {};
        let any = false;
        for (const field of Object.keys(columns)) {
          const v = index[field] >= 0 ? String(r[index[field]] || "").trim() : "";
          rec[field] = v;
          if (v) any = true;
        }
        if (any) records.push(rec);
      }
    }
    return { ok, rows: records };
  }

  function buildModel(raw) {
    const m = {};
    for (const key of Object.keys(REQUIRED)) m[key] = toTable(raw[key], COLS[key], REQUIRED[key]);
    const values = {};
    for (const r of m.settings.rows) values[norm(r.key)] = r.value;
    const s = {};
    for (const [field, key] of Object.entries(CFG.sheet.settingKeys)) s[field] = values[norm(key)] || "";
    m.info = s;
    m.vars = { bride: s.bride, groom: s.groom, city: s.city };
    m.visible = {};
    for (const [section, keys] of Object.entries(CFG.sheet.showKeys)) {
      // A list of keys: the first one filled in wins (show_locations, then the older show_venues).
      const v = [].concat(keys).map((k) => values[norm(k)] || "").find(Boolean) || "";
      m.visible[section] = YES.test(v) ? true : NO.test(v) ? false : !!CFG.features[section];
    }
    return m;
  }

  function isAdmin() {
    return !!adminKey;
  }

  // Sections can be hidden from the Settings tab (or site-config.js before data loads).
  // Admin-only sections (admin.sections) show only in admin mode, whatever the Sheet says.
  function isVisible(section) {
    if (CFG.admin.sections.includes(section)) return isAdmin();
    if (!(section in CFG.sheet.showKeys)) return true;
    return model ? model.visible[section] : !!CFG.features[section];
  }

  // Where this phone's copy of the Sheet is saved: admin mode has its own.
  function cacheKey() {
    return isAdmin() ? ADMIN_CACHE_KEY : CACHE_KEY;
  }

  // Saves and shows fresh tabs; tabs that failed this time keep their last saved copy.
  function takeFresh(fresh) {
    const raw = Object.assign({}, cachedRaw(), fresh);
    storageSet(cacheKey(), JSON.stringify({ savedAt: Date.now(), raw }));
    model = buildModel(raw);
    renderAll();
  }

  async function refresh() {
    lastFetch = Date.now();
    const key = adminKey;
    try {
      const got = await fetchRaw(key);
      if (key !== adminKey) return;   // admin mode began or ended meanwhile: that one is in charge
      if (key && !got.admin) throw codeError("admin");
      takeFresh(got.raw);
      hideStatus();
    } catch (err) {
      if (key !== adminKey) return;
      console.warn("Data load failed:", err);
      // The admin key was changed (or removed) in Apps Script: back to a guest's view.
      if (key && err.code === "admin") return endAdmin(T.admin.ended);
      if (key && err.code === "admin_locked" && model) return showStatus(T.admin.locked, 5000);
      if (model) showStatus(T.status.offline, 5000);
      else {
        // Nothing saved yet: still show the screens, each saying it is being updated.
        model = buildModel({});
        renderAll();
        showStatus(T.status.failed);
      }
    }
  }

  function cachedRaw() {
    try {
      return JSON.parse(storageGet(cacheKey())).raw || {};
    } catch (e) {
      return {};
    }
  }

  function loadCached() {
    const raw = cachedRaw();
    if (!Object.keys(raw).length) return false;
    model = buildModel(raw);
    return true;
  }

  /* ---------- Dates & times ---------- */

  const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];

  function makeDate(y, mo, d) {
    const dt = new Date(y, mo - 1, d);
    return dt.getFullYear() === y && dt.getMonth() === mo - 1 && dt.getDate() === d ? dt : null;
  }

  function parseDate(value) {
    const s = String(value || "").trim();
    if (!s) return null;
    let m = s.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})/);
    if (m) return makeDate(+m[1], +m[2], +m[3]);
    m = s.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{2,4})/);
    if (m) {
      let y = +m[3];
      if (y < 100) y += 2000;
      return CFG.sheet.dateOrder === "MDY" ? makeDate(y, +m[1], +m[2]) : makeDate(y, +m[2], +m[1]);
    }
    m = s.match(/^Date\((\d+),(\d+),(\d+)/);
    if (m) return makeDate(+m[1], +m[2] + 1, +m[3]);
    const mon = s.toLowerCase().match(/(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)/);
    const nums = s.match(/\d+/g) || [];
    const year = nums.find((n) => n.length === 4);
    const day = nums.find((n) => n.length <= 2);
    if (mon && year && day) return makeDate(+year, MONTHS.indexOf(mon[1]) + 1, +day);
    return null;
  }

  // Minutes after midnight, from "7:30 PM", "7 pm", "19:30" or "7:30:00 PM".
  function parseTime(value) {
    const m = String(value || "").trim().toLowerCase()
      .match(/^(\d{1,2})(?:[:.](\d{2}))?(?::\d{2})?\s*([ap])?\.?\s*m?\.?/);
    if (!m) return null;
    let hour = +m[1];
    const min = +(m[2] || 0);
    if (m[3]) {
      const pm = m[3] === "p";
      if (hour === 12) hour = pm ? 12 : 0;
      else if (pm) hour += 12;
    }
    return hour > 23 || min > 59 ? null : hour * 60 + min;
  }

  function startOfToday() {
    const d = new Date();
    return new Date(d.getFullYear(), d.getMonth(), d.getDate());
  }

  function formatDate(date, withYear) {
    const opts = { weekday: "long", day: "numeric", month: "long" };
    if (withYear) opts.year = "numeric";
    return new Intl.DateTimeFormat(CFG.locale, opts).format(date);
  }

  /* ---------- Home ---------- */

  function renderHome() {
    const s = model.info;
    const v = model.vars;
    document.title = fill(T.pageTitle, v);

    const photo = $("hero-photo");
    if (photo.getAttribute("src") !== CFG.images.hero) photo.src = CFG.images.hero;
    photo.alt = fill(T.heroPhotoAlt, v);

    $("hero-names").replaceChildren(s.bride, h("span", { class: "joiner" }, T.heroJoiner), s.groom);
    $("hero-names").hidden = !s.bride && !s.groom;   // no lone "weds" before the names are in

    const wedding = parseDate(s.weddingDate);
    $("hero-date").replaceChildren(
      wedding ? formatDate(wedding, true) : s.weddingDate,
      s.city ? h("br") : "",   // (replaceChildren would write null as "null")
      s.city
    );
    $("hero-tagline").textContent = s.tagline;

    const cd = $("hero-countdown");
    if (CFG.features.countdown && wedding) {
      const days = Math.round((wedding - startOfToday()) / 86400000);
      cd.textContent =
        days > 1 ? fill(T.countdownMany, { days }) :
        days === 1 ? T.countdownOne :
        days === 0 ? T.countdownToday : T.countdownPast;
      cd.hidden = false;
    } else cd.hidden = true;

    const tiles = ["program", "stay", "venues", "gallery", "documents"].filter(isVisible);
    $("home-tiles").replaceChildren(
      ...tiles.map((name) => h("a", { class: "tile", href: "#" + name }, icon(name), T.tiles[name]))
    );

    const strip = $("home-contacts");
    strip.replaceChildren(icon("phone"), T.contactsStrip);
    strip.hidden = !(isVisible("contacts") && model.contacts.ok && model.contacts.rows.length);

    renderAdminBar();
  }

  /* ---------- Program ---------- */

  function mapLinksByVenue() {
    const links = {};
    if (model.locations.ok) {
      for (const loc of model.locations.rows) {
        const url = safeUrl(loc.mapLink);
        if (url) links[norm(loc.name)] = url;
      }
    }
    return links;
  }

  function renderProgram() {
    const body = $("program-body");
    const table = model.program;
    if (!table.ok) return body.replaceChildren(h("p", { class: "message" }, T.status.dataUpdating));
    if (!table.rows.length) return body.replaceChildren(h("p", { class: "message" }, T.program.empty));

    const events = table.rows.map((r, i) => {
      const day = parseDate(r.date);
      const minutes = parseTime(r.time);
      const start = day && minutes != null ? new Date(day.getTime() + minutes * 60000) : null;
      return { ...r, i, day, start, dayKey: day ? day.toDateString() : r.date };
    });
    events.sort((a, b) => {
      if (a.day && b.day && a.day - b.day) return a.day - b.day;
      if (a.start && b.start && a.start - b.start) return a.start - b.start;
      return a.i - b.i;
    });

    // Happening now / up next
    let nowEvent = null;
    let nextEvent = null;
    if (CFG.features.nowNext) {
      const now = Date.now();
      const timed = events.filter((e) => e.start);
      for (let k = 0; k < timed.length; k++) {
        const e = timed[k];
        if (e.start > now) { nextEvent = e; break; }
        const following = timed[k + 1];
        const end = Math.min(
          following ? following.start.getTime() : Infinity,
          e.start.getTime() + CFG.nowWindowHours * 3600000
        );
        if (now < end) nowEvent = e;
      }
    }

    const links = mapLinksByVenue();
    const groups = [];
    for (const e of events) {
      let g = groups[groups.length - 1];
      if (!g || g.key !== e.dayKey) groups.push((g = { key: e.dayKey, day: e.day, label: e.date, items: [] }));
      g.items.push(e);
    }

    const today = startOfToday().getTime();
    body.replaceChildren(...groups.map((g) =>
      h("section", { class: "day", "data-today": g.day && g.day.getTime() === today ? "1" : null },
        h("h3", { class: "day-title" }, g.day ? formatDate(g.day, false) : g.label),
        h("ol", { class: "timeline" }, g.items.map((e) => {
          const isNow = e === nowEvent;
          const isNext = e === nextEvent;
          const link = links[norm(e.venue)];
          // Only the admin's phone ever gets these two (the Apps Script leaves them out for guests).
          const adminRow = YES.test(e.adminOnly || "");
          return h("li", { class: "event" + (isNow ? " is-now" : "") + (isNext ? " is-next" : "") + (adminRow ? " is-admin" : "") },
            h("div", { class: "event-time" }, e.time,
              isNow && h("span", { class: "badge badge-now" }, T.program.happeningNow),
              isNext && h("span", { class: "badge badge-next" }, T.program.upNext),
              adminRow && h("span", { class: "badge badge-admin" }, T.admin.badge)),
            h("p", { class: "event-name" }, e.event),
            e.venue && h("p", { class: "event-venue" }, e.venue,
              link && h("a", { class: "map-link", href: link, target: "_blank", rel: "noopener" },
                icon("navigate"), T.program.openMap)),
            e.note && h("p", { class: "event-note" }, e.note),
            e.adminNote && h("p", { class: "event-admin-note" }, T.admin.noteLabel + " " + e.adminNote));
        }))
      )
    ));
  }

  function scrollProgramToNow() {
    if (programScrolled) return;
    const target = document.querySelector("#program-body .is-now, #program-body .is-next");
    if (!target) return;
    // Only jump when the highlighted event is today; otherwise start at the top.
    if (target.closest(".day").dataset.today) {
      programScrolled = true;
      target.scrollIntoView({ block: "center" });
    }
  }

  /* ---------- Stay (admin only: hotels, rooms, times, nights, budget) ---------- */

  let stayGuests = [];        // every guest row, in display order (hotel, then room), with search keys
  let stayRooms = [];         // the rooms they make (StayMath.rooms), in the same order
  let stayHotels = [];        // [{ key, name, details, rooms, sums }] in display order
  let stayHotelOf = null;     // hotel key -> its details (hotelDetails)
  let stayView = "hotels";    // hotels | arrivals | departures
  let stayOpenTile = null;    // the summary tile whose table is open (rooms … due), or null

  // Which table each summary tile opens, and the column it lights up in it.
  const TILE_TABLES = { rooms: "rooms", people: "rooms", free: "rooms", cost: "money", paid: "money", due: "money" };

  // "₹1,71,000"; paid more than the cost: "-₹500".
  function money(n) {
    return (n < 0 ? "-" : "") + CFG.stay.currency +
      new Intl.NumberFormat(CFG.locale, { maximumFractionDigits: 2 }).format(Math.abs(n));
  }

  // "6:00 pm" from minutes after midnight.
  function clock(minutes) {
    return new Intl.DateTimeFormat(CFG.locale, { hour: "numeric", minute: "2-digit" })
      .format(new Date(2000, 0, 1, Math.floor(minutes / 60), minutes % 60));
  }

  function shortDate(date) {
    return new Intl.DateTimeFormat(CFG.locale, { weekday: "short", day: "numeric", month: "short" }).format(date);
  }

  // The hotels' own rows in the Accommodation tab: name = CFG.stay.hotelRowName (HOTEL_DETAIL),
  // hotel = the hotel as the guests' rows call it (nothing is looked up in other tabs). They
  // hold the check-in / check-out times (blank = the usual times in site-config.js; 12 PM /
  // 11 AM if unreadable), flexible_checkin (true / yes = flexible), price (the usual price per
  // night), paid (an advance paid to the hotel) and allotted (rooms the hotel gave us).
  // A second row for the same hotel is ignored (duplicate). -> { order: [keys], of(key) }
  function hotelDetails(rows) {
    const time = (text, fallback) => { const m = parseTime(text); return m != null ? m : fallback; };
    const usual = { checkin: time(CFG.stay.defaultCheckin, 720), checkout: time(CFG.stay.defaultCheckout, 660) };
    const byKey = {};
    const order = [];
    for (const r of rows) {
      const key = norm(r.hotel);
      if (!key) continue;
      if (byKey[key]) { byKey[key].duplicate = true; continue; }
      const checkin = parseTime(StayMath.timeText(r.checkin));
      const checkout = parseTime(StayMath.timeText(r.checkout));
      order.push(key);
      byKey[key] = {
        name: r.hotel, defined: true, duplicate: false,
        checkin: checkin != null ? checkin : usual.checkin,
        checkout: checkout != null ? checkout : usual.checkout,
        timesSet: checkin != null || checkout != null,
        flexible: YES.test(r.flexible || ""),
        price: StayMath.amount(r.price),
        advance: StayMath.amount(r.paid) || 0,
        allotted: StayMath.amount(r.allotted),
      };
    }
    const none = Object.assign({ name: "", defined: false, duplicate: false, timesSet: false, flexible: false,
      price: null, advance: 0, allotted: null }, usual);
    return { order, of: (key) => byKey[key] || none };
  }

  // Hotels in the order of their HOTEL_DETAIL rows, then any other hotel in the order its
  // guests first appear, no hotel last; guests sorted by room inside each hotel; guests
  // sharing a room become one room.
  function prepareStay() {
    const all = model.accommodation.ok ? model.accommodation.rows.slice() : [];
    const numeric = all.every((r) => r.sno === "" || !isNaN(+r.sno));
    if (numeric) all.sort((a, b) => (+a.sno || 0) - (+b.sno || 0));
    const marker = norm(CFG.stay.hotelRowName);
    const isHotelRow = (r) => !!marker && norm(r.name) === marker;
    const hotels = hotelDetails(all.filter(isHotelRow));
    const rows = all.filter((r) => !isHotelRow(r));

    const hotelRank = {};
    for (const k of hotels.order) hotelRank[k] = Object.keys(hotelRank).length;
    for (const r of rows) {
      const k = norm(r.hotel);
      if (k && !(k in hotelRank)) hotelRank[k] = Object.keys(hotelRank).length;
    }
    const rank = (r) => (norm(r.hotel) ? hotelRank[norm(r.hotel)] : Infinity);
    const byRoom = (a, b) => (!a.room - !b.room) ||
      a.room.localeCompare(b.room, undefined, { numeric: true, sensitivity: "base" });
    rows.sort((a, b) => (rank(a) - rank(b)) || byRoom(a, b));

    // Searchable by name and by any alias (comma-separated). Aliases are never shown.
    stayGuests = rows.map((r) => Object.assign({}, r, {
      keys: [r.name, ...String(r.alias || "").split(",")].map(norm).filter(Boolean)
        .map((n) => ({ n, compact: n.replace(/ /g, "") })),
      hotelKey: norm(r.hotel),
      arriveDay: parseDate(r.arrivalDate), arriveMin: parseTime(StayMath.timeText(r.arrivalTime)),
      leaveDay: parseDate(r.departureDate), leaveMin: parseTime(StayMath.timeText(r.departureTime)),
    }));
    stayHotelOf = hotels.of;
    stayRooms = StayMath.rooms(stayGuests, stayHotelOf);

    const keys = Object.keys(hotelRank).sort((a, b) => hotelRank[a] - hotelRank[b]);
    if (stayGuests.some((g) => !g.hotelKey)) keys.push("");
    stayHotels = keys.map((key) => {
      const details = stayHotelOf(key);
      const rooms = stayRooms.filter((r) => r.hotelKey === key);
      const guest = stayGuests.find((g) => g.hotelKey === key);
      return { key, name: details.name || (guest && guest.hotel) || "", details, rooms,
        sums: StayMath.hotelSums(rooms, details) };
    });
  }

  function renderStay() {
    const S = T.stay;
    $("stay-search-label").textContent = S.searchLabel;
    const input = $("stay-search");
    input.placeholder = S.searchPlaceholder;
    $("stay-search-hint").textContent = S.searchHint;
    const list = $("stay-list");
    const count = $("stay-count");
    const ready = model.accommodation.ok && (stayGuests.length > 0 || stayHotels.length > 0);
    renderStaySummary(ready);
    renderStayViews(ready);

    if (!model.accommodation.ok) {
      count.textContent = "";
      return list.replaceChildren(h("li", { class: "message" }, T.status.dataUpdating));
    }
    if (!ready) {
      count.textContent = "";
      return list.replaceChildren(h("li", { class: "message" }, S.empty));
    }

    const tokens = norm(input.value).split(" ").filter(Boolean);
    const matches = stayGuests.filter((g) => g.keys.some((k) =>
      tokens.every((t) => k.n.includes(t) || k.compact.includes(t))));

    count.textContent = !tokens.length || !matches.length ? "" :
      matches.length === 1 ? S.resultsOne : fill(S.resultsMany, { count: matches.length });

    if (tokens.length && !matches.length) {
      return list.replaceChildren(h("li", { class: "no-match" },
        h("p", null, S.noMatch),
        isVisible("contacts") && h("a", { class: "btn btn-outline", href: "#contacts" },
          icon("phone"), S.noMatchAction)));
    }
    list.replaceChildren(...(stayView === "hotels" ? stayByHotel(new Set(matches), !tokens.length) :
      stayByTime(matches, stayView === "arrivals")));
  }

  // Six tiles for everyone (whatever is typed in the search box). Tapping one opens its
  // table per hotel under the tiles (Rooms / People / Free: rooms; Cost / Paid / Due: money)
  // with that tile's column lit; tapping it again closes it.
  function renderStaySummary(ready) {
    const box = $("stay-summary");
    if (!ready) return box.replaceChildren();
    const S = T.stay;
    const t = StayMath.overall(stayHotels.map((x) => x.sums));
    const values = { rooms: t.rooms, people: t.people, free: t.free == null ? S.noTime : t.free,
      cost: money(t.cost), paid: money(t.paid), due: money(t.due) };
    const tiles = Object.keys(TILE_TABLES).map((key) => {
      const open = stayOpenTile === key;
      return h("button", { type: "button", class: "stat" + (open ? " is-open" : ""), "data-tile": key,
        "aria-expanded": String(open), "aria-controls": "stay-table",
        onclick: () => {
          stayOpenTile = open ? null : key;
          renderStaySummary(true);
          const again = box.querySelector('[data-tile="' + key + '"]');   // redrawn: keep the focus on it
          if (again) again.focus({ preventScroll: true });
        } },
        h("span", { class: "stat-more" }, icon("chevron")),
        h("small", null, S.stats[key]),
        // --chars: styles.css shrinks a long number to fit the tile, never a short one
        h("strong", { style: "--chars:" + String(values[key]).length }, values[key]));
    });
    const warnings = [
      t.unpriced && fill(S.unpriced, { count: t.unpriced }),
      t.undatedRooms && fill(S.undatedRooms, { count: t.undatedRooms }),
      t.undatedGuests && fill(S.undatedGuests, { count: t.undatedGuests }),
      t.wrongOrder && fill(S.wrongOrder, { count: t.wrongOrder }),
      ...stayHotels.filter((x) => x.sums.over).map((x) =>
        fill(S.overAllotment, { hotel: x.name || S.noHotel, count: x.sums.over })),
    ].filter(Boolean);
    box.replaceChildren(h("section", { class: "card stay-summary" },
      h("h3", null, S.summaryTitle),
      h("div", { class: "stats" }, tiles),
      stayOpenTile && stayTable(TILE_TABLES[stayOpenTile], stayOpenTile),
      warnings.map((w) => h("p", { class: "stay-flag" }, "⚠ " + w))));
  }

  // The per-hotel table a summary tile opens; lit = the column of the tile that opened it.
  function stayTable(kind, lit) {
    const S = T.stay;
    const cols = kind === "rooms" ? [
      ["rooms", S.table.used, (x) => (x.sums.allotted != null ? x.sums.used + " / " + x.sums.allotted : String(x.sums.used))],
      ["free", S.stats.free, (x) => (x.sums.over ? fill(S.overShort, { count: x.sums.over }) :
        x.sums.free != null ? String(x.sums.free) : S.noTime)],
      ["people", S.stats.people, (x) => String(x.sums.people)],
    ] : [
      ["cost", S.stats.cost, (x) => money(x.sums.cost)],
      ["paid", S.stats.paid, (x) => [money(x.sums.paid),
        x.sums.advance ? h("small", null, fill(S.advance, { advance: money(x.sums.advance) })) : null]],
      ["due", S.stats.due, (x) => money(x.sums.due)],
    ];
    const cell = (tag, key, ...kids) => h(tag, { class: key === lit ? "is-lit" : null }, ...kids);
    return h("div", { class: "stay-table-wrap", id: "stay-table" },
      h("table", { class: "stay-table", "data-table": kind },
        h("thead", null, h("tr", null, h("th", { scope: "col" }, S.table.hotel),
          cols.map(([key, label]) => cell("th", key, label)))),
        h("tbody", null, stayHotels.map((x) => h("tr", null,
          h("th", { scope: "row" }, x.name || S.noHotel),
          cols.map(([key, , value]) => cell("td", key, value(x))))))));
  }

  function renderStayViews(ready) {
    const box = $("stay-views");
    box.hidden = !ready;
    box.replaceChildren(...Object.entries(T.stay.views).map(([view, label]) =>
      h("button", { type: "button", class: "seg" + (view === stayView ? " is-on" : ""),
        "aria-pressed": String(view === stayView), "data-view": view,
        onclick: () => { stayView = view; renderStay(); } }, label)));
  }

  function nightsText(n) {
    return n === 1 ? T.stay.nightsOne : fill(T.stay.nightsMany, { count: n });
  }

  // "Thu, 31 Dec, 6:00 am"; what was typed when it can't be read; "—" when blank.
  function when(day, minutes, typedDate, typedTime) {
    const parts = [day ? shortDate(day) : typedDate, minutes != null ? clock(minutes) : typedTime];
    return parts.filter(Boolean).join(", ") || T.stay.noTime;
  }

  // By hotel: each hotel's times and rooms, then its rooms with the matching guests.
  // showEmpty: also hotels none of whose guests match (when nothing is searched for).
  function stayByHotel(matched, showEmpty) {
    return stayHotels.map((hotel) => {
      const shown = hotel.rooms.map((room) => ({ room, guests: room.guests.filter((x) => matched.has(x)) }))
        .filter((x) => x.guests.length);
      if (!shown.length && !showEmpty) return null;
      let n = 0;
      return h("li", { class: "stay-group" },
        hotelHead(hotel),
        shown.length ? h("ol", { class: "stay-rooms" }, shown.map(({ room, guests }) => roomItem(room, guests, () => ++n))) : null);
    }).filter(Boolean);
  }

  function hotelHead(hotel) {
    const S = T.stay;
    const d = hotel.details;
    const t = hotel.sums;
    const rooms = t.allotted == null ? fill(S.roomsUsed, t) : t.over ? fill(S.roomsOver, t) : fill(S.roomsOf, t);
    return h("div", { class: "stay-hotel-head" },
      h("h3", { class: "stay-hotel-title" }, h("span", null, hotel.name || S.noHotel)),
      h("p", { class: "stay-hotel-meta" },
        fill(S.hotelTimes, { checkin: clock(d.checkin), checkout: clock(d.checkout) }) + " · " +
        (d.flexible ? S.flexible : S.strict) +
        (d.defined ? (d.timesSet ? "" : " " + S.usualTimes) : " " + fill(S.noDetailRow, { marker: CFG.stay.hotelRowName }))),
      h("p", { class: "stay-hotel-meta stay-hotel-rooms" }, rooms),
      d.duplicate && h("p", { class: "stay-flag" }, "⚠ " + fill(S.duplicateHotel, { marker: CFG.stay.hotelRowName })));
  }

  function roomItem(room, guests, nextNumber) {
    const S = T.stay;
    const st = room.stay;
    const flags = [
      st.error === "dates" && S.noDates,
      st.error === "order" && S.wrongDates,
      st.early && S.early,
      st.late && S.late,
      room.mixed && S.mixed,
    ].filter(Boolean);
    const price = room.price == null ? S.noPrice :
      fill(room.count > 1 ? S.perRoomNight : S.perNight, { price: money(room.price) });
    const many = room.count > 1 ? fill(S.roomsCount, { count: room.count }) : "";
    const paid = room.due != null ? fill(S.roomMoney, { paid: money(room.paid || 0), due: money(room.due) }) :
      room.paid != null ? S.stats.paid + " " + money(room.paid) : "";
    return h("li", { class: "stay-room" },
      h("div", { class: "stay-room-head" },
        // U+2011 (a hyphen the line can't break at): "1204-A" never splits into "1204-" / "A"
        room.room && h("div", { class: "room" }, h("small", null, S.room), h("strong", null, String(room.room).replace(/-/g, "\u2011"))),
        h("div", { class: "stay-room-info" },
          (many || st.nights != null) && h("p", { class: "stay-room-nights" },
            [many, st.nights != null ? nightsText(st.nights) : "", room.cost != null ? money(room.cost) : ""]
              .filter(Boolean).join(" · ")),
          h("p", null, [price, paid].filter(Boolean).join(" · ")),
          flags.map((f) => h("p", { class: "stay-flag" }, "⚠ " + f)))),
      h("ol", { class: "stay-rows" }, guests.map((g) => guestItem(g, nextNumber()))));
  }

  function guestItem(g, n) {
    const S = T.stay;
    const people = StayMath.amount(g.people);
    const timed = g.arrivalDate || g.arrivalTime || g.departureDate || g.departureTime;
    return h("li", { class: "stay-row" },
      h("span", { class: "stay-num" }, n + "."),
      h("div", null,
        h("div", { class: "stay-name" }, g.name,
          people > 1 && h("span", { class: "stay-people" }, fill(S.people, { count: people }))),
        timed && h("p", { class: "stay-times" }, h("small", null, S.arrives), " " + when(g.arriveDay, g.arriveMin, g.arrivalDate, g.arrivalTime)),
        timed && h("p", { class: "stay-times" }, h("small", null, S.leaves), " " + when(g.leaveDay, g.leaveMin, g.departureDate, g.departureTime)),
        guestExtras(g),
        g.note && h("div", { class: "stay-note" }, g.note)));
  }

  // Travel details, a Pickup badge and a Call link, when filled in.
  function guestExtras(g) {
    const S = T.stay;
    const pickup = YES.test(g.pickup || "");
    const number = g.phone ? intlNumber(g.phone) : "";
    if (!g.travel && !pickup && !number) return null;
    return h("p", { class: "stay-extras" },
      g.travel && h("span", null, g.travel),
      pickup && h("span", { class: "badge badge-pickup" }, S.pickup),
      number && h("a", { class: "map-link", href: "tel:+" + number }, icon("phone"), S.call));
  }

  // Arrivals / Departures: guests by day and time (no date last), with where they stay.
  function stayByTime(guests, arrivals) {
    const S = T.stay;
    const dayOf = (g) => (arrivals ? g.arriveDay : g.leaveDay);
    const minOf = (g) => { const m = arrivals ? g.arriveMin : g.leaveMin; return m != null ? m : 1440; };
    const sorted = guests.slice().sort((a, b) => {
      const da = dayOf(a);
      const db = dayOf(b);
      if (!da || !db) return !da - !db;
      return (da - db) || (minOf(a) - minOf(b)) || a.name.localeCompare(b.name);
    });
    const groups = [];
    for (const g of sorted) {
      const day = dayOf(g);
      const key = day ? day.getTime() : "none";
      let grp = groups[groups.length - 1];
      if (!grp || grp.key !== key) groups.push((grp = { key, day, guests: [] }));
      grp.guests.push(g);
    }
    return groups.map((grp) => h("li", { class: "stay-group" },
      h("div", { class: "stay-hotel-head" },
        h("h3", { class: "stay-hotel-title" }, h("span", null, grp.day ? formatDate(grp.day, false) : S.noDate))),
      h("ol", { class: "stay-rows" }, grp.guests.map((g) => {
        const minutes = arrivals ? g.arriveMin : g.leaveMin;
        const typed = arrivals ? g.arrivalTime : g.departureTime;
        const hotel = g.hotel || S.noHotel;
        return h("li", { class: "stay-row stay-time-row" },
          h("span", { class: "stay-clock" }, minutes != null ? clock(minutes) : typed || S.noTime),
          h("div", null,
            h("div", { class: "stay-name" }, g.name,
              StayMath.amount(g.people) > 1 && h("span", { class: "stay-people" }, fill(S.people, { count: StayMath.amount(g.people) }))),
            h("p", { class: "stay-times" }, g.room ? fill(S.at, { hotel, room: g.room }) : fill(S.atNoRoom, { hotel }),
              StayMath.amount(g.numRooms) > 1 ? " · " + fill(S.roomsCount, { count: Math.round(StayMath.amount(g.numRooms)) }) : ""),
            guestExtras(g),
            g.note && h("div", { class: "stay-note" }, g.note)));
      }))));
  }

  /* ---------- Venues ---------- */

  function renderVenues() {
    const body = $("venues-body");
    const table = model.locations;
    if (!table.ok) return body.replaceChildren(h("p", { class: "message" }, T.status.dataUpdating));
    if (!table.rows.length) return body.replaceChildren(h("p", { class: "message" }, T.venues.empty));
    body.replaceChildren(...table.rows.map((loc) => {
      const url = safeUrl(loc.mapLink);
      return h("article", { class: "card" + (YES.test(loc.adminOnly || "") ? " is-admin" : "") },
        h("h3", null, loc.name, adminBadge(loc)),
        loc.address && h("p", null, loc.address),
        loc.note && h("p", null, loc.note),
        loc.adminNote && h("p", { class: "admin-note" }, T.admin.noteLabel + " " + loc.adminNote),
        url && h("div", { class: "actions" },
          h("a", { class: "btn", href: url, target: "_blank", rel: "noopener" },
            icon("navigate"), T.venues.navigate)));
    }));
  }

  // Only the admin's phone ever gets admin_ columns and admin_only rows (the Apps Script
  // leaves them out for guests), so these show only in admin mode.
  function adminBadge(row) {
    return YES.test(row.adminOnly || "") && h("span", { class: "badge badge-admin" }, T.admin.badge);
  }

  /* ---------- Gallery ---------- */

  // The gallery code is only fetched when the Gallery screen is opened, and any
  // failure in it shows a calm card instead of touching the rest of the site.
  const GALLERY_FILES = [
    "gallery/gallery.css", "gallery/errors.js", "gallery/api.js", "gallery/identity.js",
    "gallery/image.js", "gallery/store.js", "gallery/uploader.js", "gallery/view-grid.js",
    "gallery/view-viewer.js", "gallery/view-panel.js", "gallery/gallery.js",
  ];
  let gallery = null;           // the mounted module
  let galleryState = "idle";    // idle | loading | ready | failed | code (asking for the gallery code)
  let codeMessage = "";         // why the code box is shown again ("" = first time)
  let codeCheck = 0;            // numbers each check of a typed code; an older answer is dropped
  let galleryRun = 0;           // bumped by each try; a late answer from an older one is dropped

  // async = false: the files all download at once and still run in list order.
  function insertGalleryFile(file) {
    return new Promise((resolve, reject) => {
      const node = file.endsWith(".css")
        ? h("link", { rel: "stylesheet", href: file })
        : h("script", { src: file });
      node.dataset.galleryFile = "1";
      node.async = false;
      node.onload = () => resolve();
      node.onerror = () => reject(new Error("could not load " + file));
      document.head.append(node);
    });
  }

  // A try again asks for the same addresses (the saved copy can help on a slow network;
  // the site's no-cache headers and the service worker's network-first keep them fresh).
  function loadGallery() {
    document.querySelectorAll("[data-gallery-file]").forEach((n) => n.remove());   // the failed try's
    const files = Promise.all(GALLERY_FILES.map(insertGalleryFile));
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error("gallery files timed out")), CFG.gallery.scriptLoadTimeoutMs);
      files.then(() => { clearTimeout(timer); resolve(); }, (e) => { clearTimeout(timer); reject(e); });
    });
  }

  function uploadsOpen() {
    return !NO.test(model.info.galleryUploads);
  }

  function galleryCard(...kids) {
    $("gallery-body").replaceChildren(h("div", { class: "coming-soon" }, icon("gallery"), ...kids));
  }

  // Three small bars rising and falling in turn (styles.css); the Gallery shows the same
  // while its first photos are on their way (gallery/view-grid.js), so there is no jump.
  function showGalleryLoading() {
    const bar = () => h("span", { "aria-hidden": "true" });
    $("gallery-body").replaceChildren(h("div", { class: "loading-bars", "data-g": "state", role: "status",
      "aria-label": T.gallery.loading }, bar(), bar(), bar()));
  }

  // A copy that failed after mounting stops its timer and listeners, so Try again
  // doesn't leave two copies running.
  function stopGallery() {
    const old = gallery;
    gallery = null;
    if (!old || typeof old.destroy !== "function") return;
    try { old.destroy(); } catch (err) { console.warn("Gallery failed to stop:", err); }
  }

  function showGalleryError() {
    galleryState = "failed";
    stopGallery();
    galleryCard(
      h("h3", { "data-g": "state" }, T.gallery.errorTitle),
      h("p", null, T.gallery.errorBody),
      h("button", { class: "btn", type: "button", onclick: startGallery }, T.gallery.tryAgain));
  }

  // Runs one call into the gallery module; whatever it throws stays contained.
  function callGallery(fn) {
    if (!gallery) return;
    try { fn(gallery); } catch (err) {
      console.warn("Gallery failed:", err);
      showGalleryError();
    }
  }

  // A gallery code kept on this phone is checked while the Gallery's files load: resolves
  // "key" / "tries" when the backend refuses it (the Gallery is then not opened at all), or
  // "" (accepted, no code kept, or no answer, e.g. offline: the Gallery opens and shows the
  // photos saved on the phone). The answer becomes the Gallery's first page.
  function checkKeptCode() {
    const code = storageGet(GALLERY_CODE_KEY) || "";
    if (!code || !CFG.gallery.endpoint || navigator.onLine === false) return Promise.resolve("");
    try {
      const device = galleryDevice();
      const e = early;
      const fresh = e && !e.taken && e.raw && e.device === device && e.code === code &&
        Date.now() - e.at <= CFG.gallery.earlyListMaxAgeMs;
      const raw = fresh ? e.raw : askList(device, code);
      if (!fresh) {
        const answer = raw.then((body) => (body.ok ? body : Promise.reject(new Error("not ok"))));
        answer.catch(() => {});   // not taken (the code was refused) is not an error
        early = { device, code, at: Date.now(), raw, answer, taken: false };
      }
      return raw.then((body) => (!body.ok && (body.code === "key" || body.code === "tries") ? body.code : ""), () => "");
    } catch (err) {
      return Promise.resolve("");
    }
  }

  function startGallery() {
    const run = ++galleryRun;
    stopGallery();
    galleryState = "loading";
    showGalleryLoading();
    const refused = checkKeptCode();
    // Refused: the code box at once, even while the files are still on their way.
    refused.then((refusal) => { if (refusal && run === galleryRun) askGalleryCode(refusal); });
    Promise.all([loadGallery(), refused]).then(() => {
      if (run !== galleryRun) return;
      const box = h("div", { class: "gallery-root" });
      gallery = self.WeddingGallery.mount(box, {
        cfg: CFG, text: T.gallery, h, icon, fill, storageGet, storageSet,
        galleryCode: () => storageGet(GALLERY_CODE_KEY) || "",
        onCodeRefused: (code) => setTimeout(() => run === galleryRun && askGalleryCode(code)),
        uploadsOpen: uploadsOpen(),
        goContacts: () => { location.hash = "contacts"; },
        locale: CFG.locale,
        takeEarlyList,
      });
      $("gallery-body").replaceChildren(box);
      galleryState = "ready";
      callGallery((g) => (currentRoute() === "gallery" ? g.show() : g.hide()));
    }).catch((err) => {
      if (run !== galleryRun) return;
      console.warn("Gallery failed:", err);
      showGalleryError();
    });
  }

  /* ---------- The gallery code ---------- */

  // The backend wants a code (GALLERY_KEY is set in Apps Script): "key" = none or a wrong
  // one, "tries" = too many wrong ones from this phone. The Gallery stops and asks for it.
  function askGalleryCode(code) {
    if (galleryState === "code") return;
    const typed = storageGet(GALLERY_CODE_KEY);
    codeMessage = code === "tries" ? T.gallery.code.tries : typed ? T.gallery.code.wrong : "";
    storageRemove(GALLERY_CODE_KEY);
    storageSet(GALLERY_NEEDS_CODE_KEY, "1");   // next time the box shows at once
    galleryRun++;   // an answer still on its way from the stopped copy is dropped
    stopGallery();
    galleryState = "code";
    showCodeCard();
  }

  // The card: numbered steps (text.gallery.code.steps) telling where to find the code, then
  // the code box as the last step.
  function showCodeCard() {
    const C = T.gallery.code;
    const digits = CFG.gallery.codeDigits;
    const openButton = h("button", { class: "btn", type: "submit" }, C.open);
    const { input, field } = keyInput({ id: "gallery-code", "data-g": "code-input" }, digits);
    // The code is checked with the backend first; only a right one opens the Gallery (a
    // wrong one never shows it, not even the photos saved on the phone).
    const form = h("form", { class: "code-form", novalidate: "", onsubmit: (event) => {
      event.preventDefault();
      if (openButton.disabled) return;
      const code = keyValue(input, digits);
      if (!code) return input.focus();
      const check = ++codeCheck;
      openButton.disabled = true;
      openButton.textContent = C.checking;
      let device = "";
      // "busy" (many guests at once) is asked again a little later, like the Gallery does.
      const ask = (n) => askList(device, code).then((body) => (!body.ok && body.code === "busy" && n < CFG.gallery.retries
        ? new Promise((r) => setTimeout(r, CFG.gallery.retryBackoffMs * Math.pow(2, n))).then(() => ask(n + 1)) : body));
      Promise.resolve().then(() => {
        device = galleryDevice();
        return ask(0);
      }).then((body) => {
        if (check !== codeCheck || galleryState !== "code") return;
        if (body.ok) {
          storageSet(GALLERY_CODE_KEY, code);
          codeMessage = "";
          // That answer is the Gallery's first page: it doesn't ask again.
          early = { device, code, at: Date.now(), raw: Promise.resolve(body), answer: Promise.resolve(body), taken: false };
          galleryState = "idle";
          return startGallery();
        }
        if (body.code !== "key" && body.code !== "tries") throw new Error("answered " + body.code);
        codeMessage = body.code === "tries" ? C.tries : C.wrong;
        showCodeCard();
      }).catch((err) => {
        if (check !== codeCheck || galleryState !== "code") return;
        // Not checked (offline, backend busy): the typed code stays, to try again.
        console.warn("Gallery code check failed:", err);
        codeMessage = C.failed;
        showMessage();
        openButton.disabled = false;
        openButton.textContent = C.open;
      });
    } },
    h("label", { for: "gallery-code" }, C.label),
    field,
    openButton);
    // {copy} = the word on its copy button, {example} = the example, in italics.
    const stepPiece = (step, part) =>
      part === "{copy}" ? copyChip(step.copy) :
      part === "{example}" ? (step.example ? h("em", { class: "code-example" }, step.example) : null) : part;
    const steps = (C.steps || []).map((step) => h("li", { class: "code-step", "data-g": "code-step" },
      h("p", null, String(step.text || "").split(/(\{copy\}|\{example\})/).map((part) => stepPiece(step, part))),
      step.image && h("img", { src: step.image, alt: step.alt || "", width: step.width, height: step.height,
        decoding: "async" })));
    galleryCard(
      h("h3", { "data-g": "state" }, C.title),
      h("ol", { class: "code-steps" }, steps, h("li", { class: "code-step" }, form)));
    const card = $("gallery-body").firstElementChild;
    card.classList.add("code-card");
    // Why the box is shown (again), under it; none the first time.
    function showMessage() {
      const old = card.querySelector('[data-g="code-message"]');
      if (old) old.remove();
      if (codeMessage) card.append(h("p", { class: "code-message", role: "alert", "data-g": "code-message" }, codeMessage));
    }
    showMessage();
  }

  // The word to type (e.g. in WhatsApp's search), on a button that copies it. Where the
  // phone can't copy from a web page, just the word, so it can still be read and typed.
  function copyChip(word) {
    const text = String(word || "");
    if (!text) return null;
    const canCopy = () => !!(navigator.clipboard && typeof navigator.clipboard.writeText === "function");
    if (!canCopy()) {
      return h("span", { class: "copy-chip", "data-g": "copy-word" }, h("span", { class: "copy-word" }, text));
    }
    const C = T.gallery.code;
    const label = h("span", { class: "copy-label", "aria-live": "polite" });
    const showLabel = (done) => label.replaceChildren(icon(done ? "check" : "copy"), done ? C.copied : C.copy);
    let timer = 0;
    showLabel(false);
    return h("button", { class: "copy-chip", type: "button", "data-g": "copy-word", onclick: () => {
      Promise.resolve().then(() => navigator.clipboard.writeText(text)).then(() => {
        showLabel(true);
        clearTimeout(timer);
        timer = setTimeout(() => showLabel(false), CFG.gallery.copiedMs);
      }, () => { /* not allowed here: the word is still there to read and type */ });
    } }, h("span", { class: "copy-word" }, text), label);
  }

  /* ---------- The Gallery's first photos, asked for early ---------- */

  // A little after the site has opened (and only when the Gallery is on Home), the first
  // page of photos is asked for quietly in the background, so it is often there before
  // the Gallery is tapped. One request, no retries, nothing shown, any failure ignored:
  // the Gallery then simply asks again itself. Its files are not loaded for this.
  const GALLERY_DEVICE_KEY = "gallery-device";   // same key and format as gallery/identity.js
  const GALLERY_DEVICE_PATTERN = /^[0-9a-f]{32}$/;
  const GALLERY_DEVICE_BYTES = 16;
  let earlyDue = false;     // the delay after opening has passed
  let early = null;         // { device, at, answer, taken }: the one early request of this visit

  // This phone's gallery code (made here if the Gallery hasn't made one yet).
  function galleryDevice() {
    const saved = storageGet(GALLERY_DEVICE_KEY);
    if (GALLERY_DEVICE_PATTERN.test(saved || "")) return saved;
    const bytes = new Uint8Array(GALLERY_DEVICE_BYTES);
    self.crypto.getRandomValues(bytes);
    const device = Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
    storageSet(GALLERY_DEVICE_KEY, device);
    return device;
  }

  // One request for the first page of All photos, straight to the backend (the Gallery's
  // files aren't needed). Resolves the answer ({ ok: true, … } or { ok: false, code });
  // rejects when there is no answer (offline, too slow, not the backend's).
  function askList(device, code) {
    const G = CFG.gallery;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), G.requestTimeoutMs);
    const answer = fetch(G.endpoint, {
      method: "POST",
      headers: { "Content-Type": "text/plain;charset=utf-8" },
      body: JSON.stringify(Object.assign({ action: "list", device, limit: G.pageSize }, code ? { key: code } : {})),
      signal: controller.signal,
    }).then((res) => (res.ok ? res.json() : Promise.reject(new Error("HTTP " + res.status))))
      .then((body) => (body && typeof body.ok === "boolean" ? body : Promise.reject(new Error("bad answer"))));
    answer.then(() => clearTimeout(timer), () => clearTimeout(timer));
    return answer;
  }

  function askEarly() {
    const G = CFG.gallery;
    if (!earlyDue || early || !G.endpoint || !(G.earlyListDelayMs > 0) || galleryState !== "idle") return;
    if (!model || !isVisible("gallery") || currentRoute() === "gallery" || navigator.onLine === false) return;
    try {
      const device = galleryDevice();
      const code = storageGet(GALLERY_CODE_KEY) || "";
      const raw = askList(device, code);
      const answer = raw.then((body) => {
        // The answer also says whether the Gallery wants a code, so tapping it can ask at once
        // (and stops asking if GALLERY_KEY was removed).
        if (body.ok) {
          if (!code) storageRemove(GALLERY_NEEDS_CODE_KEY);
          return body;
        }
        if (body.code === "key" || body.code === "tries") storageSet(GALLERY_NEEDS_CODE_KEY, "1");
        return Promise.reject(new Error("not ok"));
      });
      answer.catch(() => {});   // never taken (the Gallery not opened) is not an error
      early = { device, code, at: Date.now(), raw, answer, taken: false };
    } catch (err) {
      early = { taken: true };   // not asked; the Gallery asks itself
    }
  }

  // The Gallery takes the early answer once (a Promise of the list answer), or null when
  // there is none, it is too old, or it was asked for another phone code.
  function takeEarlyList(device) {
    const e = early;
    if (!e || e.taken || e.device !== device || Date.now() - e.at > CFG.gallery.earlyListMaxAgeMs) return null;
    e.taken = true;
    return e.answer;
  }

  function scheduleEarly() {
    const delay = CFG.gallery.earlyListDelayMs;
    if (!CFG.gallery.endpoint || !(delay > 0)) return;
    const later = () => setTimeout(() => {
      earlyDue = true;
      askEarly();   // the Sheet may not be in yet: renderAll() tries again when it is
    }, delay);
    if (document.readyState === "complete") later();
    else window.addEventListener("load", later, { once: true });
  }

  function renderGallery() {
    if (!CFG.gallery.endpoint) {
      return galleryCard(
        h("h3", null, T.gallery.comingSoonTitle),
        h("p", null, T.gallery.comingSoonBody));
    }
    if (galleryState === "code") { if (!$("gallery-code")) showCodeCard(); return; }
    if (galleryState === "ready") callGallery((g) => g.update({ uploadsOpen: uploadsOpen() }));
    else if (galleryState === "idle" && currentRoute() === "gallery" && isVisible("gallery")) {
      // A code is needed and none is typed yet: ask straight away instead of opening the
      // Gallery only to be refused.
      if (!storageGet(GALLERY_CODE_KEY) && storageGet(GALLERY_NEEDS_CODE_KEY)) askGalleryCode("key");
      else startGallery();
    }
  }

  /* ---------- Documents (admin only; public/documents.js) ---------- */

  let docsView = null;   // the mounted screen, while admin mode is on

  // The name shown on documents this phone adds: the Gallery's (Google name, else typed).
  function googleName() {
    try {
      const account = JSON.parse(storageGet("gallery-account") || "null");
      if (account && typeof account.name === "string" && account.name) return account.name;
    } catch (e) { /* not ours: use the typed name */ }
    return "";
  }

  function uploaderName() {
    return googleName() || storageGet("gallery-name") || "";
  }

  function renderDocuments() {
    if (!isVisible("documents")) return stopDocuments();
    if (docsView) return docsView.update();
    if (!self.WeddingDocs) {
      return $("documents-body").replaceChildren(h("p", { class: "message" }, T.documents.errors.unavailable));
    }
    docsView = self.WeddingDocs.mount($("documents-body"), {
      cfg: CFG, text: T.documents, h, icon, fill, locale: CFG.locale,
      adminKey: () => adminKey,
      onRefused: () => { if (isAdmin()) endAdmin(T.admin.ended); },
      categoriesText: () => (model ? model.info.docCategories : ""),
      name: uploaderName,
      nameIsGoogle: () => !!googleName(),
      setName: (s) => storageSet("gallery-name", s),
      storageGet, storageSet, storageRemove,
    });
    if (currentRoute() === "documents") docsView.show();
  }

  function stopDocuments() {
    const old = docsView;
    docsView = null;
    storageRemove(self.WeddingDocs ? self.WeddingDocs.SAVED_KEY : "docs-list");
    if (old) old.destroy();
    $("documents-body").replaceChildren();
  }

  /* ---------- Contacts ---------- */

  // Returns digits with country code, e.g. "919876543210".
  function intlNumber(phone) {
    const raw = String(phone).trim();
    const digits = raw.replace(/\D/g, "");
    if (raw.startsWith("+")) return digits;
    if (digits.length === 11 && digits.startsWith("0")) return CFG.whatsappCountryCode + digits.slice(1);
    if (digits.length === 10) return CFG.whatsappCountryCode + digits;
    return digits;
  }

  function renderContacts() {
    const body = $("contacts-body");
    const table = model.contacts;
    if (!table.ok) return body.replaceChildren(h("p", { class: "message" }, T.status.dataUpdating));
    if (!table.rows.length) return body.replaceChildren(h("p", { class: "message" }, T.contacts.empty));
    body.replaceChildren(...table.rows.map((c) => {
      const number = intlNumber(c.phone);
      const hasWhatsapp = !/^(n|no|false|0)$/i.test(c.whatsapp);
      return h("article", { class: "card" + (YES.test(c.adminOnly || "") ? " is-admin" : "") },
        h("h3", null, c.name, adminBadge(c)),
        c.role && h("p", null, c.role),
        c.adminNote && h("p", { class: "admin-note" }, T.admin.noteLabel + " " + c.adminNote),
        h("div", { class: "actions" },
          h("a", { class: "btn", href: "tel:+" + number }, icon("phone"), T.contacts.call),
          hasWhatsapp && h("a", { class: "btn btn-outline", href: fill(CFG.whatsappUrl, { number }), target: "_blank", rel: "noopener" },
            icon("whatsapp"), T.contacts.whatsapp)));
    }));
  }

  /* ---------- Key boxes (admin key, gallery code) ---------- */

  // A key typed like a password (dots), with an eye button on its right that shows / hides it
  // (its spoken name is text.keyBox.show / hide).
  // digits > 0: a key of that many digits, typed on the number keypad; the box keeps only
  // digits. 0 = any text. Either way it is sent only when Open (or Enter) is pressed.
  function keyInput(props, digits) {
    const input = h("input", Object.assign({ type: "password", autocomplete: "off", autocapitalize: "none",
      spellcheck: "false", enterkeyhint: "go" },
      digits > 0 ? { inputmode: "numeric", pattern: "[0-9]*", maxlength: digits } : {}, props));
    if (digits > 0) {
      input.addEventListener("input", () => {
        const typed = keyValue(input, digits);
        if (typed !== input.value) input.value = typed;
      });
    }
    const toggle = h("button", { class: "key-toggle", type: "button", "aria-pressed": "false",
      "aria-controls": props.id, "aria-label": T.keyBox.show, onclick: () => {
        const show = input.type === "password";
        input.type = show ? "text" : "password";
        toggle.replaceChildren(icon(show ? "eyeOff" : "eye"));
        toggle.setAttribute("aria-label", show ? T.keyBox.hide : T.keyBox.show);
        toggle.setAttribute("aria-pressed", String(show));
        input.focus();
      } }, icon("eye"));
    return { input, field: h("div", { class: "key-field" }, input, toggle) };
  }

  // What the box holds, as it is checked: only the digits for a digits key.
  function keyValue(input, digits) {
    return digits > 0 ? input.value.replace(/\D/g, "").slice(0, digits) : input.value.trim();
  }

  /* ---------- Admin mode ---------- */

  // The small line on the home screen while admin mode is on.
  function renderAdminBar() {
    let bar = $("admin-bar");
    if (!bar) {
      bar = h("p", { class: "admin-bar", id: "admin-bar", hidden: "" });
      $("view-home").append(bar);
    }
    if (!isAdmin()) return (bar.hidden = true);
    bar.replaceChildren(h("span", null, T.admin.bar),
      h("button", { class: "admin-exit", type: "button", onclick: () => endAdmin("") }, T.admin.exit));
    bar.hidden = false;
  }

  // Back to a guest's view: the key and the admin's copy are forgotten, the guest's copy
  // (saved before admin mode began) shows at once, then the Sheet is asked again as a guest.
  function endAdmin(message) {
    adminKey = "";
    storageRemove(ADMIN_KEY_STORE);
    storageRemove(ADMIN_CACHE_KEY);
    stopDocuments();
    if (!loadCached()) {
      model = buildModel({});
      showStatus(T.status.loading);
    }
    renderAll();
    if (message) showStatus(message, 6000);
    refresh();
  }

  // Taps on the countdown: `taps` of them within `tapWindowMs` open the admin key box.
  // The taps alone never switch anything on: only a key the Apps Script accepts does.
  function setupAdminTaps() {
    let taps = [];
    $("hero-countdown").addEventListener("click", () => {
      const now = Date.now();
      taps = taps.filter((t) => now - t < CFG.admin.tapWindowMs);
      taps.push(now);
      if (taps.length < CFG.admin.taps) return;
      taps = [];
      if (!isAdmin() && !$("admin-box")) openAdminBox();
    });
  }

  function openAdminBox() {
    const A = T.admin;
    const digits = CFG.admin.keyDigits;
    const openButton = h("button", { class: "btn", type: "submit" }, A.open);
    const { input, field } = keyInput({ id: "admin-key" }, digits);
    const message = h("p", { class: "admin-message", role: "status" });
    const close = () => overlay.remove();
    const form = h("form", { class: "admin-box", novalidate: "", onsubmit: async (event) => {
      event.preventDefault();
      if (openButton.disabled) return;
      const key = keyValue(input, digits);
      if (!key) return input.focus();
      openButton.disabled = true;
      message.textContent = A.checking;
      try {
        const got = await fetchRaw(key);
        if (!got.admin) throw codeError("admin");
        adminKey = key;
        storageSet(ADMIN_KEY_STORE, key);
        lastFetch = Date.now();
        close();
        takeFresh(got.raw);
        hideStatus();
      } catch (err) {
        message.textContent = err.code === "admin" ? A.wrong : err.code === "admin_locked" ? A.locked : A.failed;
        openButton.disabled = false;
        input.select();
      }
    } },
    h("h3", null, A.title),
    h("label", { for: "admin-key" }, A.keyLabel),
    field,
    message,
    h("div", { class: "admin-actions" },
      h("button", { class: "btn btn-outline", type: "button", onclick: close }, A.cancel),
      openButton));
    const overlay = h("div", { class: "admin-overlay", id: "admin-box", role: "dialog", "aria-modal": "true",
      "aria-label": A.title, onclick: (event) => event.target === overlay && close() }, form);
    document.body.append(overlay);
    input.focus();
  }

  /* ---------- Rendering & routing ---------- */

  function renderAll() {
    if (!model) return;
    prepareStay();
    renderHome();
    renderProgram();
    renderStay();
    renderVenues();
    renderGallery();
    renderContacts();
    renderDocuments();
    askEarly();
    // A section was just shown or hidden while its screen is the current one.
    const route = currentRoute();
    const view = [...document.querySelectorAll(".view")].find((v) => v.dataset.route === route);
    if (route && view && view.hidden === isVisible(route)) showRoute();
    if (route === "program") scrollProgramToNow();
  }

  function buildInnerHeaders() {
    for (const view of document.querySelectorAll(".view.inner")) {
      const route = view.dataset.route;
      const header = view.querySelector(".inner-header");
      const back = h("button", { class: "back-btn", type: "button", "aria-label": T.back, onclick: goBack }, icon("back"));
      const title = h("h2", { tabindex: "-1" }, T.titles[route]);
      header.replaceChildren(back, title);
      header.insertAdjacentHTML("beforeend", SPRIG);
    }
  }

  function goBack() {
    if (navigatedInApp) history.back();
    else location.hash = "";
  }

  function currentRoute() {
    return location.hash.replace(/^#\/?/, "");
  }

  function showRoute() {
    const route = currentRoute();
    let found = false;
    for (const view of document.querySelectorAll(".view")) {
      const match = view.dataset.route === route && (!route || isVisible(route));
      view.hidden = !match;
      if (match) found = true;
    }
    if (!found) $("view-home").hidden = false;
    window.scrollTo(0, 0);
    if (route && found) {
      const title = document.querySelector('[data-route="' + route + '"] h2');
      if (title) title.focus({ preventScroll: true });
    }
    if (route === "program" && model) scrollProgramToNow();
    if (route === "gallery" && found && model) renderGallery();
    callGallery((g) => (route === "gallery" && found ? g.show() : g.hide()));
    if (docsView) {
      if (route === "documents" && found) docsView.show();
      else docsView.hide();
    }
    updateInstallHint();
  }

  /* ---------- Status & install hint ---------- */

  let statusTimer = null;

  function showStatus(text, hideAfterMs) {
    const bar = $("status");
    bar.textContent = text;
    bar.hidden = false;
    clearTimeout(statusTimer);
    if (hideAfterMs) statusTimer = setTimeout(hideStatus, hideAfterMs);
  }

  function hideStatus() {
    $("status").hidden = true;
  }

  // The tip shows only on the home screen and never again after ×.
  let hintReady = false;
  let hintDismissed = false;

  function hintWasDismissed() {
    return hintDismissed || !!storageGet(HINT_KEY) || document.cookie.includes(HINT_KEY + "=1");
  }

  function updateInstallHint() {
    const box = $("install-hint");
    box.hidden = !hintReady || hintWasDismissed() || $("view-home").hidden;
  }

  function setupInstallHint() {
    if (!CFG.features.installHint || hintWasDismissed()) return;
    const standalone = matchMedia("(display-mode: standalone)").matches || navigator.standalone;
    if (standalone) return;

    // Remembered three ways: in-app browsers (e.g. from WhatsApp) may drop localStorage.
    function dismiss() {
      hintDismissed = true;
      storageSet(HINT_KEY, "1");
      document.cookie = HINT_KEY + "=1; max-age=31536000; path=/; SameSite=Lax";
      updateInstallHint();
    }

    function show(message, action) {
      if (hintWasDismissed()) return;
      const close = h("button", { class: "close", type: "button", "aria-label": T.install.dismiss, onclick: dismiss }, "×");
      $("install-hint").replaceChildren(...[h("p", null, message), action, close].filter(Boolean));
      hintReady = true;
      updateInstallHint();
    }

    const ua = navigator.userAgent;
    const isIOS = /iphone|ipad|ipod/i.test(ua) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
    if (isIOS) {
      setTimeout(() => show(T.install.ios, null), 4000);
      return;
    }
    window.addEventListener("beforeinstallprompt", (event) => {
      event.preventDefault();
      const add = h("button", {
        class: "btn", type: "button",
        onclick: async () => {
          event.prompt();
          await event.userChoice;
          dismiss();
        },
      }, T.install.androidButton);
      show(T.install.android, add);
    });
  }

  /* ---------- Start ---------- */

  function start() {
    adminKey = storageGet(ADMIN_KEY_STORE) || "";
    // Older versions saved the admin's copy as the guest's: move it, so Exit never shows it.
    if (adminKey && !storageGet(ADMIN_CACHE_KEY) && storageGet(CACHE_KEY)) {
      storageSet(ADMIN_CACHE_KEY, storageGet(CACHE_KEY));
      storageRemove(CACHE_KEY);
    }
    applyTheme();
    document.title = T.status.loading;
    buildInnerHeaders();
    $("hero-photo").src = CFG.images.hero;

    window.addEventListener("hashchange", () => {
      navigatedInApp = true;
      showRoute();
    });
    showRoute();

    if (loadCached()) renderAll();
    else showStatus(T.status.loading);
    refresh();

    $("stay-search").addEventListener("input", () => model && renderStay());
    setupAdminTaps();

    // Keep "days to go" and "happening now" current while the app stays open.
    setInterval(() => {
      if (!model) return;
      renderHome();
      renderProgram();
    }, 60000);

    document.addEventListener("visibilitychange", () => {
      if (document.visibilityState === "visible" && Date.now() - lastFetch > CFG.sheet.refreshAfterMs) refresh();
    });

    setupInstallHint();
    scheduleEarly();

    if ("serviceWorker" in navigator) {
      window.addEventListener("load", () => navigator.serviceWorker.register("sw.js").catch(() => {}));
    }
  }

  start();
})();
