/* ==========================================================================
   SITE SETTINGS — the only file you need to edit (besides the Google Sheet).

   - Wedding content (program, rooms, locations, contacts, couple names, date)
     lives in the Google Sheet, so changing it needs NO redeploy.
   - Everything below changes rarely; after editing this file, redeploy.
   - Text values may use {placeholders}: {bride}, {groom}, {city}, {days}.
   - See docs/CONFIG.md for a description of every setting.
   ========================================================================== */

// The Apps Script web app (Deploy > Manage deployments > Web app URL). One address for the
// Sheet's data and the Gallery; a new deployment gives a new one, so it is set once, here.
var BACKEND_URL = "https://script.google.com/macros/s/AKfycbwteO3aU2rIHu0MPpr1wammPMLTrdRFmhwWbA6WhJV-RMqJmg8jjVVBkyxGJKcz6stX/exec";

self.SITE_CONFIG = {

  /* ---------- Google Sheet (data source) ---------- */
  sheet: {
    // The Sheet itself is private and its ID is NOT in this file (every phone can read this
    // file). The site asks the Apps Script web app below, which reads the Sheet and hands
    // back the tabs listed here (the script's Config.gs SITE_TABS must list the same names).
    endpoint: BACKEND_URL,

    // Give up on the Sheet request after this long (the first one after a quiet spell can take several seconds).
    requestTimeoutMs: 20000,

    // A phone that comes back to the site after being away this long asks for the Sheet's
    // details again (opening the site always asks). With the script's SITE_CACHE_SECONDS
    // (10 s) a Sheet edit reaches an open phone within about the sum of the two. Don't go
    // much lower: every phone coming back to the site makes one request to Apps Script.
    refreshAfterMs: 30000,

    // Tab names exactly as they appear at the bottom of the Google Sheet.
    tabs: {
      settings: "Settings",
      program: "Program",
      accommodation: "Accommodation",
      locations: "Locations",
      contacts: "Contacts",
    },

    // Column headers (row 1) in each tab. Left side = what the site uses,
    // right side = the header text in your sheet (not case-sensitive).
    columns: {
      settings: { key: "key", value: "value" },
      // admin_only (yes = only the admin sees the row) and admin_note (only the admin sees
      // it) never reach guests' phones: the Apps Script leaves them out (see admin below).
      program: { date: "date", time: "time", event: "event", venue: "venue", note: "note",
        adminOnly: "admin_only", adminNote: "admin_note" },
      // The whole Accommodation tab reaches only the admin. Guest rows: dates and times are the
      // guest's; price (per room per night) and paid are typed once per room (on any one of its
      // rows). Hotel rows (name = stay.hotelRowName below): the hotel's check-in / check-out
      // times, flexible_checkin (true / yes = flexible; plain text, not a tick box), price
      // (usual price per night), paid (advance to the hotel) and allotted (rooms it gave us).
      accommodation: { sno: "sno", name: "name", alias: "alias", hotel: "hotel", room: "room", note: "note",
        arrivalDate: "arrival_date", arrivalTime: "arrival_time",
        departureDate: "departure_date", departureTime: "departure_time",
        price: "price", paid: "paid", people: "people", phone: "phone", travel: "travel", pickup: "pickup",
        numRooms: "num_rooms",   // guest rows: how many rooms the row takes (blank = 1)
        checkin: "checkin_time", checkout: "checkout_time", flexible: "flexible_checkin", allotted: "allotted" },
      locations: { name: "name", address: "address", mapLink: "map_link", note: "note",
        adminOnly: "admin_only", adminNote: "admin_note" },
      contacts: { name: "name", role: "role", phone: "phone", whatsapp: "whatsapp",
        adminOnly: "admin_only", adminNote: "admin_note" },
    },

    // Keys used in the Settings tab (column "key").
    settingKeys: {
      bride: "bride",
      groom: "groom",
      weddingDate: "wedding_date",
      city: "city",
      tagline: "tagline",
      galleryUploads: "gallery_uploads",   // "no" pauses guest uploads; blank = open
      // The Documents screen's categories (admin only), comma-separated, e.g.
      // "Event management, Food, Bills, Accommodation". Blank = documents.categories below.
      docCategories: "doc_categories",
    },

    // Keys in the Settings tab that show or hide a section: value "yes" or "no".
    // If a key is missing or blank, the matching switch under "features" is used.
    // A list = any of these keys (the first one filled in wins).
    showKeys: {
      program: "show_program",
      stay: "show_stay",
      venues: ["show_locations", "show_venues"],   // the Locations screen (it was called Venues)
      gallery: "show_gallery",
      contacts: "show_contacts",
    },

    // How dates in the sheet are written when they are not YYYY-MM-DD:
    // "DMY" = 11/12/2026 means 11 December; "MDY" = 11/12/2026 means 12 November.
    dateOrder: "DMY",
  },

  /* ---------- Images ---------- */
  images: {
    // Couple photo shown at the top of the home screen.
    // Replace the file (e.g. assets/couple.jpg) and update this path.
    hero: "assets/couple.jpg",
    appIcon: "assets/icons/icon-192.png",
  },

  /* ---------- Gallery (guest photo sharing) ---------- */
  gallery: {
    endpoint: BACKEND_URL,   // Apps Script web app URL; "" = Gallery shows "coming soon"
    googleClientId: "478674070390-cfa6vf8vrtsv01egt0eusgsih8olbfe7.apps.googleusercontent.com", // Google OAuth client ID (public by design); "" = no sign-in shown
    googleScriptUrl: "https://accounts.google.com/gsi/client",  // Google sign-in script (loaded only when needed)
    maxPhotosPerUpload: 20,        // photos accepted in one go
    parallelUploads: 2,            // photos sent at the same time
    maxLongEdgePx: 2500,           // photos are shrunk so the longest side is at most this
    jpegQuality: 0.85,             // quality of the shrunk copy (0 to 1)
    maxUploadBytes: 8000000,       // largest single upload after shrinking
    requestTimeoutMs: 15000,       // give up on a normal request after this long
    uploadTimeoutMs: 90000,        // give up on one photo upload after this long
    scriptLoadTimeoutMs: 10000,    // give up loading the gallery files / Google script after this long
    retries: 2,                    // extra tries for a failed request
    retryBackoffMs: 1500,          // wait before the first retry (doubles each time)
    pageSize: 30,                  // photos fetched per page
    savedListSize: 60,             // photos kept on the phone for offline viewing
    thumbSizePx: 400,              // grid picture width
    thumbRetries: 3,               // a grid picture that didn't load is asked for again this many times (once per refresh)
    fullSizePx: 1600,              // full-screen picture width
    thumbUrl: "https://drive.google.com/thumbnail?id={id}&sz=w{size}",  // grid picture address
    fullUrl: "https://drive.google.com/thumbnail?id={id}&sz=w{size}",   // full-screen picture address
    // Save button in the full-screen viewer: the photo is fetched from this address (it must
    // allow other sites to read it — Drive's thumbnail address above doesn't) and saved to the
    // phone's Downloads. {id} and {size} are filled in.
    downloadUrl: "https://lh3.googleusercontent.com/d/{id}=w{size}",
    downloadSizePx: 2500,          // saved photo width (the uploads are at most maxLongEdgePx anyway)
    downloadName: "Rishika-Vamsi-wedding-{id}.{ext}",   // saved file name; {ext} = jpg, png, …
    downloadTimeoutMs: 30000,      // give up saving one photo after this long
    toastMs: 3000,                 // how long "Saved to Downloads" stays on screen
    refreshIntervalMs: 60000,      // how often new photos are looked for while the Gallery is open
    nameMaxLength: 40,             // longest name shown on a photo
    addButtonWidth: "76%",         // width of the "Add photos" button
    loadMoreAheadPx: 800,          // start fetching the next page this far before the end of the grid
    swipeMinPx: 50,                // sideways finger movement that counts as a swipe in the photo viewer
    preloadNeighbours: 1,          // photos fetched ahead on each side of the one being viewed
    previewSizePx: 320,            // small copy shown while choosing and uploading (longest side)
    progressTickMs: 500,           // how often the upload rings are redrawn
    progressEstimateMs: 8000,      // rough time to send one photo; the ring fills on this time scale
    // The site asks for the first photos quietly in the background this long after it has
    // finished opening (only when the Gallery is shown on Home), so they are often there
    // before the Gallery is tapped. 0 = don't ask early.
    earlyListDelayMs: 2000,
    earlyListMaxAgeMs: 120000,     // an early answer older than this is not used (asked again instead)
    // The gallery code (GALLERY_KEY) is this many digits: number keypad, digits only.
    // 0 = any text.
    codeDigits: 6,
    copiedMs: 2000,                // how long the gallery code card's copy button says "Copied"
    privacyUrl: "privacy.html",    // the privacy page (linked from the sign-in card and the Ready-to-share panel)
    privacyContactsUrl: "./#contacts",  // where the privacy page's "Contact the family" goes
  },

  /* ---------- Documents (admin only) ---------- */
  // Files kept in the wedding account's Drive folder App Documents (apps-script/Config.gs
  // DOCS_FOLDER_ID). They are never shared: every list, upload and download goes through the
  // Apps Script with the admin key, so only admin mode shows the screen.
  documents: {
    endpoint: BACKEND_URL,         // the Apps Script web app (same as the Sheet's)
    maxUploadBytes: 20971520,      // largest file (20 MB); keep the same as DOCS_MAX_BYTES in Config.gs
    maxFilesPerUpload: 10,         // files chosen in one go
    requestTimeoutMs: 20000,       // give up on the list, a category change or a delete after this long
    uploadTimeoutMs: 330000,       // give up on sending one file after this long (Apps Script stops at 6 minutes)
    downloadTimeoutMs: 180000,     // give up on fetching one file after this long
    // Used when the Settings tab has no doc_categories. Categories found on files (typed in
    // Drive, or removed from the list later) are shown too.
    categories: ["Event management", "Food", "Bills", "Accommodation"],
    toastMs: 3000,                 // how long "Saved to Downloads" etc. stay on screen
  },

  /* ---------- Locale ---------- */
  locale: "en-IN",                 // date formatting, e.g. "Friday, 11 December"
  whatsappCountryCode: "91",       // added to 10-digit phone numbers for WhatsApp/calls
  whatsappUrl: "https://wa.me/{number}",  // WhatsApp chat link; {number} = digits with country code

  /* ---------- Look & feel ---------- */
  theme: {
    colors: {
      background: "#FFF7F2",       // page background (soft blush-white)
      surface: "#FFFFFF",          // tiles and cards
      blush: "#F6DCDC",            // soft fills, borders
      rose: "#E8A0A8",             // accents, badges
      joiner: "#B5485D",           // the "weds" between the names (deep rose, readable)
      gold: "#C9A227",             // frames, lines, icons
      goldText: "#8C6A12",         // gold used for text (darker, readable)
      ink: "#3E2B30",              // main text colour
      inkSoft: "#6E5A5F",          // secondary text
      success: "#2E7D4F",          // "Using Google name ✓" line (green)
    },
    fonts: {
      script: "Pinyon Script",     // couple names
      body: "Nunito Sans",         // everything else
      // Google Fonts stylesheet that loads the two fonts above.
      url: "https://fonts.googleapis.com/css2?family=Nunito+Sans:opsz,wght@6..12,400;6..12,600;6..12,700&family=Pinyon+Script&display=swap",
    },
  },

  /* ---------- Features (true = on, false = off) ---------- */
  features: {
    countdown: true,               // "X days to go" on the home screen
    nowNext: true,                 // "Happening now" / "Up next" in the program
    installHint: true,             // "Add to Home Screen" tip

    // Sections (home tile + screen). These are only the defaults: the Settings
    // tab in the Google Sheet overrides them (show_stay = yes, etc.), no redeploy.
    program: true,
    stay: false,
    venues: true,
    gallery: false,
    contacts: true,                // "Need help? Call us" strip + Contacts screen
  },

  /* ---------- Admin mode ---------- */
  // Tap the countdown on the home screen `taps` times within `tapWindowMs`, then type the
  // admin key (kept in the Apps Script's Script properties as ADMIN_KEY, never here).
  // The admin also sees admin-only rows and admin_note in the Program, and the sections
  // below. The Apps Script decides who is admin, so guests' phones never get that data.
  admin: {
    taps: 5,
    tapWindowMs: 3000,
    // The admin key (ADMIN_KEY) is this many digits: the box shows the number keypad and
    // keeps only digits. 0 = any text.
    keyDigits: 6,
    sections: ["stay", "documents"],   // only the admin sees these, whatever show_stay etc. say
  },

  /* ---------- Stay (admin only): nights and budget ---------- */
  stay: {
    // In the Accommodation tab, a row whose name is this (any capitals) holds a hotel's own
    // details instead of a guest: times, flexible_checkin, price, paid (advance), allotted.
    hotelRowName: "HOTEL_DETAIL",
    // Used for a hotel whose checkin_time / checkout_time is blank (or that has no hotel row).
    defaultCheckin: "12 PM",
    defaultCheckout: "11 AM",
    currency: "₹",                 // put in front of prices
  },

  // An event counts as "happening now" for at most this many hours
  // (or until the next event starts, whichever comes first).
  nowWindowHours: 3,

  /* ---------- All text shown on the site ---------- */
  text: {
    pageTitle: "{bride} weds {groom}",
    heroJoiner: "weds",
    heroPhotoAlt: "{bride} and {groom}",

    countdownMany: "{days} days to go",
    countdownOne: "1 day to go",
    countdownToday: "Today is the day!",
    countdownPast: "Thank you for celebrating with us",

    tiles: {
      program: "Program",
      stay: "Stay",
      venues: "Locations",
      gallery: "Gallery",
      documents: "Documents",
    },
    contactsStrip: "Need help? Call us",

    titles: {
      program: "Program",
      stay: "Where you're staying",
      venues: "Locations",
      gallery: "Gallery",
      contacts: "Contacts",
      documents: "Documents",
    },
    back: "Back",

    program: {
      happeningNow: "Happening now",
      upNext: "Up next",
      openMap: "Map",
      empty: "The program will be shared soon.",
    },

    stay: {
      searchLabel: "Find your name",
      searchPlaceholder: "Type your name",
      searchHint: "Or type what the bride calls you 😊",   // small line under the box; "" = none
      noHotel: "Other",             // heading for rows with no hotel
      room: "Room",
      resultsOne: "1 match",
      resultsMany: "{count} matches",
      noMatch: "No name matches. Try fewer letters, or ask a coordinator.",
      noMatchAction: "Call a coordinator",
      empty: "Room details will be shared soon.",

      // Admin only (the Stay screen is shown only in admin mode).
      views: { hotels: "By hotel", arrivals: "Arrivals", departures: "Departures" },
      summaryTitle: "Rooms & budget",
      // The six tiles; tapping one opens a table per hotel (table.* are its other headings).
      stats: { rooms: "Rooms", people: "People", free: "Free", cost: "Cost", paid: "Paid", due: "Due" },
      table: { hotel: "Hotel", used: "Used / Allotted" },
      overShort: "{count} over",     // in the table's Free column
      advance: "incl. {advance} advance",   // under a hotel's Paid in the table
      overAllotment: "{hotel}: {count} rooms over the allotment",
      unpriced: "Rooms without a price: {count}",
      undatedRooms: "Rooms without dates: {count}",
      undatedGuests: "Guests without dates: {count}",
      wrongOrder: "Rooms that leave before they arrive: {count}",
      hotelTimes: "Check-in {checkin} · Check-out {checkout}",
      usualTimes: "(usual times: checkin_time / checkout_time not filled in)",
      noDetailRow: "(usual times: no {marker} row)",
      duplicateHotel: "Two {marker} rows for this hotel: the first one is used",
      flexible: "Flexible check-in",
      strict: "Fixed check-in times",
      roomsOf: "Rooms {used} of {allotted} · {free} free",
      roomsOver: "Rooms {used} of {allotted} · {over} over",
      roomsUsed: "Rooms {used}",      // a hotel with no allotted number
      nightsOne: "1 night",
      nightsMany: "{count} nights",
      perNight: "{price} / night",
      perRoomNight: "{price} / room / night",   // a row taking more than one room (num_rooms)
      roomsCount: "{count} rooms",
      roomMoney: "Paid {paid} · Due {due}",
      noPrice: "No price",
      early: "Early arrival: +1 night",
      late: "Late departure: +1 night",
      mixed: "This room's rows have different prices or paid amounts: the first one is used",
      noDates: "Dates missing",
      wrongDates: "Departure is before arrival",
      arrives: "Arrives",
      leaves: "Leaves",
      noTime: "—",                   // where a time isn't filled in
      noDate: "Date not set",       // Arrivals / Departures heading for guests without a date
      at: "{hotel} · Room {room}",  // Arrivals / Departures: where the guest stays
      atNoRoom: "{hotel}",
      people: "{count} people",     // next to a name when the people column is more than 1
      pickup: "Pickup",
      call: "Call",
    },

    venues: {
      navigate: "Navigate",
      empty: "Location details will be shared soon.",
    },

    gallery: {
      comingSoonTitle: "Coming soon",
      comingSoonBody: "Photos from the celebrations will appear here.",
      subtitle: "Candid moments shared by our guests · {count} photos",
      subtitleOne: "Candid moments shared by our guests · 1 photo",
      tabAll: "All photos",
      tabMine: "Photos by me",
      mineSubtitle: "Photos you've shared from this phone",
      addPhotos: "📷 Add photos",
      emptyTitle: "No photos yet",
      emptyBody: "Be the first to share a moment from the celebrations.",
      mineEmpty: "You haven't shared any photos from this phone yet.",
      errorTitle: "Just a moment",
      errorBody: "The photos aren't loading right now. Please try again in a little while.",
      offlineTitle: "You're offline",
      offlineBody: "Photos will appear when you're back online.",
      savedNotice: "Showing photos saved on this phone.",
      tryAgain: "Try again",
      pausedNote: "Photo sharing is paused for now.",                  // shown where Add photos was (keep it short)
      fullNote: "The album is full — thank you for sharing!",       // shown where Add photos was, next to fullAction (keep it short)
      fullAction: "Contact us",
      panelTitle: "Ready to share",
      panelMore: "More",
      panelCamera: "Camera",        // tile next to More: opens the phone's camera
      panelRemove: "Don't share this photo",   // read aloud for the × on a chosen photo
      nameLabel: "Your name",
      nameOptional: "(optional)",
      nameHint: "Shown as \"By {name}\". We'll remember it on this phone.",
      uploadButton: "Upload",
      useGoogleName: "or use my Google name",
      usingGoogleName: "Using Google name ✓ — {name}",   // green line in place of the name box once signed in
      notYou: "Not you? Sign out",  // small link under it
      tooMany: "We'll share the first {max} now — tap Add photos again for the rest.",
      uploading: "Uploading {done} of {total}… you can keep browsing",
      keepOpen: "Keep this page open until uploads finish",
      uploadFailed: "Couldn't upload — tap to try again",
      unsupported: "This photo can't be shared",
      by: "By {name}",              // full-screen viewer
      byPrefix: "By",               // under each grid photo: "By" + the name in bold
      byGuest: "By a guest",        // under each grid photo with no name
      today: "Today, {time}",
      yesterday: "Yesterday, {time}",
      dayTime: "{date}, {time}",    // photo time on other days, e.g. "11 December, 8:42 pm"
      loading: "Loading photos…",   // shown while the first photos are on their way
      counter: "{n} of {total}",
      heartLabel: "Like this photo",
      close: "Close",
      prev: "Previous photo",
      next: "Next photo",
      delete: "🗑 Delete",
      save: "Save",                // full-screen viewer: saves the photo to the phone (download icon added by the site)
      saved: "Saved to Downloads",  // small note at the bottom after Save
      saveFailed: "Couldn't save. Try again.",
      confirmTitle: "Remove this photo for everyone?",
      confirmRemove: "Remove",
      confirmKeep: "Keep",
      otherPhoneTitle: "Shared photos from another phone?",
      signedInAs: "Signed in as {name}",
      signedInNoName: "Signed in with Google",            // when the Google account has no name
      signOutFailed: "Couldn't sign out — please try again.",
      signOut: "Sign out",
      signInNote: "Your name will appear on photos you share.",
      privacyLine: "Read our {link}",   // tiny last line under Google's button; {link} = privacyLink
      privacyLink: "Privacy Policy",    // the link's words
      signInUnavailable: "Sign-in isn't available here. You can still add photos.",
      errors: {
        offline: "You seem to be offline. Please check your internet and try again.",
        unavailable: "The gallery isn't available right now. Please try again in a little while.",
        busy: "Lots of guests are sharing right now. Please try again in a moment.",
        full: "The gallery is full, so new photos can't be added.",
        paused: "Adding photos is paused for now.",
        invalid: "This photo can't be shared. Please try a different one.",
        forbidden: "That isn't allowed from this phone.",
        too_large: "This photo is too large to share.",
        rate_limited: "That's a lot of photos at once. Please wait a moment and try again.",
        signin_failed: "Sign-in didn't work. You can still add photos without it.",
        key: "Please enter the gallery code.",
        tries: "Too many wrong codes. Please try again in an hour.",
      },

      // Asked for when the Gallery needs a code (only when GALLERY_KEY is set in Apps Script).
      // The card shows numbered steps; the code box itself is the last step (its words: label).
      // Each step: text, and optionally a picture under it (image = path, width / height = the
      // file's size in pixels, alt = what it shows, read out by screen readers). {copy} in the
      // text becomes a small button holding the copy word: tapping it copies that word.
      // {example} in the text becomes the example, in italics.
      code: {
        title: "Enter the gallery code",
        steps: [
          { text: "Open WhatsApp.",
            image: "assets/code-step-1.jpg", width: 1080, height: 368,
            alt: "WhatsApp's main screen, with the search bar at the top" },
          { text: "In the search bar, type {copy} and find the 6-digit code shared with you, {example}.",
            copy: "wedappcode",
            example: "e.g. 123456",
            image: "assets/code-step-2.jpg", width: 1080, height: 377,
            alt: "WhatsApp search for wedappcode, finding the message “wedappcode: 123456”" },
        ],
        copy: "Copy",          // on the copy button, next to the word
        copied: "Copied",      // shown on it for a moment after tapping
        label: "Enter the code here",
        open: "Open",
        checking: "Checking…",   // while the code is checked (the Gallery opens only if it is right)
        wrong: "That code didn't work. Please check it and try again.",
        tries: "Too many wrong codes. Please try again in an hour.",
        failed: "Couldn't check the code. Are you online? Please try again.",
      },
    },

    // The privacy page (privacy.html). Plain text only; each section is a heading and
    // short paragraphs; contact: true adds a "Contact the family" button under it.
    privacy: {
      title: "Privacy Policy",
      intro: "A few plain words about the photos shared on this site.",
      contactLink: "Contact us",
      sections: [
        {
          heading: "What we keep",
          paragraphs: [
            "The photos guests share. Each photo is compressed on your phone before it is sent, and the location is not saved.",
            "The name you type if you type one, or the Google name if you sign in with Google",
          ],
        },
        {
          heading: "What we never keep",
          paragraphs: [
            "Google email addresses. Signing-in with Google is only used for your name and to recognise your photos in \"Photos by me\".",
          ],
        },
        {
          heading: "Your phone's code",
          paragraphs: [
            "Each phone gets a random code, kept on the phone. It is only used to show \"Photos by me\" and to let you delete photos you uploaded.",
          ],
        },
        {
          heading: "Where photos are kept",
          paragraphs: [
            "Uploaded to Rishika's Google Drive.",
            "Guests can save photos shown in the Gallery.",
          ],
        },
        {
          heading: "Removing a photo",
          paragraphs: [
            "Delete it yourself in \"Photos by me\", or contact us and we will remove it.",
          ],
          contact: true,
        },
        {
          heading: "Questions?",
          paragraphs: [
            "Please contact us. We're happy to help.",
          ],
          contact: true,
        },
      ],
    },

    // The Documents screen (admin only).
    documents: {
      add: "Add documents",          // the big button at the top (a + is added by the site)
      panelTitle: "Add documents",
      chooseFiles: "Choose files",
      takePhoto: "Take photo",       // opens the phone's camera
      remove: "Don't add this file", // read aloud for the × on a chosen file
      categories: "Categories",
      categoriesHint: "Optional. Tick all that fit.",
      addedBy: "Added by {name}",
      changeName: "Change",
      nameLabel: "Your name",
      nameHint: "Shown on the documents you add. We'll remember it on this phone.",
      upload: "Upload",
      uploadMany: "Upload {count} files",
      cancel: "Cancel",
      close: "Close",
      waiting: "Waiting",
      uploading: "Uploading…",
      uploaded: "Added ✓",
      uploadFailed: "Couldn't upload",
      retry: "Try again",
      tooLarge: "Too large (over {max})",
      tooMany: "Only {max} files at a time: the first {max} are kept.",
      allDone: "Done",
      all: "All",                    // the first filter chip
      none: "No category",           // the chip and tag for files without one
      count: "{count} documents",
      countOne: "1 document",
      empty: "No documents yet. Tap “Add documents” to add the first one.",
      emptyFilter: "No documents in this category.",
      loading: "Loading documents…",
      by: "By {name}",
      today: "Today, {time}",
      yesterday: "Yesterday, {time}",
      dayTime: "{date}, {time}",
      kinds: { pdf: "PDF", image: "Picture", file: "File" },   // read aloud for the file's icon
      view: "View",
      download: "Download",
      share: "Share",
      shareAgain: "Tap again to share",   // when the phone needs a fresh tap after fetching the file
      delete: "Delete",
      saveCategories: "Save categories",
      categoriesSaved: "Categories saved",
      getting: "Getting the file…",
      saved: "Saved to Downloads",
      confirmTitle: "Delete “{name}”?",
      confirmBody: "It goes to the Google Drive trash, where it can be brought back for 30 days.",
      confirmDelete: "Delete",
      confirmKeep: "Keep",
      deleted: "Deleted",
      offTitle: "Documents aren't set up yet",
      offBody: "Paste the App Documents folder's link into the Apps Script's Config.gs (DOCS_FOLDER_ID), then publish a new version.",
      tryAgain: "Try again",
      errors: {
        offline: "You seem to be offline. Please check your internet and try again.",
        admin_locked: "Too many wrong admin keys. Please try again in an hour.",
        too_large: "This file is too large for the app (over {max}). Open it in Google Drive instead.",
        full: "Google Drive is full, so new documents can't be added.",
        busy: "Google Drive is busy. Please try again in a moment.",
        not_found: "This document isn't there any more.",
        invalid: "This file couldn't be sent. Please try another one.",
        unavailable: "Documents aren't available right now. Please try again in a little while.",
      },
    },

    contacts: {
      call: "Call",
      whatsapp: "WhatsApp",
      empty: "Contact details will be shared soon.",
    },

    install: {
      ios: "To keep this handy: tap the Share button, then \"Add to Home Screen\".",
      android: "Add this to your home screen for quick access.",
      androidButton: "Add",
      dismiss: "Close",
    },

    // The eye button on the right of the admin key and gallery code boxes (typed as dots):
    // not shown, but read out by screen readers.
    keyBox: {
      show: "Show",
      hide: "Hide",
    },

    admin: {
      title: "Admin",
      keyLabel: "Admin key",
      open: "Open",
      cancel: "Cancel",
      checking: "Checking…",
      wrong: "Wrong key.",
      locked: "Too many wrong keys. Please try again in an hour.",
      failed: "Couldn't check the key. Are you online?",
      bar: "🔒 Admin mode",          // small line on the home screen while admin mode is on
      exit: "Exit",
      badge: "Admin only",          // on Program, Locations and Contacts rows guests don't see
      noteLabel: "🔒",              // in front of admin_note (Program, Locations, Contacts)
      ended: "Admin mode ended: the admin key was changed.",
    },

    status: {
      loading: "Loading…",
      offline: "You're offline. Showing details saved on this phone.",
      failed: "Couldn't load the latest details. Check your internet and reopen.",
      dataUpdating: "This section is being updated. Please check back shortly.",
    },
  },
};
