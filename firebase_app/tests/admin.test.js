// Loads the real site in iframes: guests never see admin-only data, admin mode (5 taps on
// the countdown, then the key; tools/mock_sheet.py's key is "246810") and the gallery
// code (mock=code in tools/mock_gallery.py; the code is "135790").
(function () {
  "use strict";

  // The iframes share this page's localStorage: every test starts and ends without these.
  var KEYS = ["admin-key", "site-data", "site-data-admin", "gallery-code", "gallery-needs-code"];
  function clean() { KEYS.forEach(function (k) { localStorage.removeItem(k); }); }

  function waitFor(fn, what, ms) {
    return new Promise(function (resolve, reject) {
      var start = Date.now();
      (function poll() {
        var v;
        try { v = fn(); } catch (e) { v = null; }
        if (v) return resolve(v);
        if (Date.now() - start > (ms || 5000)) return reject(new Error("timed out waiting for " + what));
        setTimeout(poll, 50);
      })();
    });
  }

  function withFrame(url, fn) {
    clean();
    var f = document.createElement("iframe");
    f.style.cssText = "width:390px;height:700px";
    document.body.appendChild(f);
    f.src = url;
    return Promise.resolve().then(function () { return fn(f); }).then(
      function () { f.remove(); clean(); },
      function (e) { f.remove(); clean(); throw e; }
    );
  }

  var doc = function (f) { return f.contentDocument; };
  var $ = function (f, sel) { return doc(f).querySelector(sel); };
  var A = function () { return self.SITE_CONFIG.text.admin; };
  var C = function () { return self.SITE_CONFIG.text.gallery.code; };
  var stayTile = function (f) { return $(f, '#home-tiles a[href="#stay"]'); };
  var programText = function (f) { return $(f, "#program-body").textContent; };
  var homeText = function (f) { return $(f, "#view-home").textContent; };
  var galleryFilesLoaded = function (f) { return !!$(f, "[data-gallery-file]"); };
  var homeReady = function (f) {
    return waitFor(function () { return doc(f).querySelectorAll("#home-tiles .tile").length && !$(f, "#hero-countdown").hidden; }, "home");
  };

  function tapCountdown(f, n) {
    for (var i = 0; i < n; i++) $(f, "#hero-countdown").click();
  }

  function typeKey(f, key) {
    $(f, "#admin-key").value = key;
    $(f, "#admin-box button[type=submit]").click();
  }

  test("guests never see Stay or admin rows, even with show_stay = yes", function () {
    return withFrame("/index.html?sheet=stayon#program", function (f) {
      return waitFor(function () { return $(f, "#program-body .event"); }, "program").then(function () {
        ok(/Muhurtham/.test(programText(f)), "the normal rows are there");
        ok(!/Surprise/.test(programText(f)), "no admin-only row");
        ok(!/admin note/.test(programText(f)), "no admin note");
        ok(!$(f, ".badge-admin"), "no admin badge");
        var saved = JSON.parse(localStorage.getItem("site-data")).raw;
        eq(saved.accommodation, [], "no room details saved on a guest's phone");
        ok(!JSON.stringify(saved).includes("admin"), "nothing admin-only saved");
        f.contentWindow.location.hash = "";
        return homeReady(f);
      }).then(function () {
        ok(!stayTile(f), "no Stay tile");
        ok($(f, "#admin-bar") && $(f, "#admin-bar").hidden, "no admin line");
        f.contentWindow.location.hash = "stay";
        return waitFor(function () { return !$(f, "#view-home").hidden; }, "sent home");
      }).then(function () {
        ok($(f, "#view-stay").hidden, "the Stay screen stays shut");
      });
    });
  }, { timeoutMs: 12000 });

  test("admin mode: 5 taps, a separate key, then admin rows and Stay; Exit undoes it", function () {
    return withFrame("/index.html?sheet=stayon", function (f) {
      return homeReady(f).then(function () {
        tapCountdown(f, 4);
        ok(!$(f, "#admin-box"), "4 taps: nothing");
        tapCountdown(f, 1);
        ok($(f, "#admin-box"), "5th tap: the key box");
        ok(!stayTile(f), "the taps alone switch nothing on");
        typeKey(f, "111111");
        return waitFor(function () { return $(f, ".admin-message").textContent === A().wrong; }, "wrong key message");
      }).then(function () {
        eq(localStorage.getItem("admin-key"), null, "a wrong key is not kept");
        typeKey(f, "246810");
        return waitFor(function () { return !$(f, "#admin-box") && stayTile(f); }, "admin mode on");
      }).then(function () {
        ok(!$(f, "#admin-bar").hidden && $(f, "#admin-bar").textContent.includes(A().bar), "admin line on Home");
        eq(localStorage.getItem("admin-key"), "246810");
        ok(/Surprise/.test(programText(f)), "admin-only row shown");
        ok($(f, ".event.is-admin .badge-admin"), "with its badge");
        ok($(f, ".event-admin-note") && /Priest arrives/.test($(f, ".event-admin-note").textContent), "admin note shown");
        f.contentWindow.location.hash = "stay";
        return waitFor(function () { return !$(f, "#view-stay").hidden && $(f, "#stay-list .stay-row"); }, "Stay screen");
      }).then(function () {
        f.contentWindow.location.hash = "";
        return waitFor(function () { return !$(f, "#view-home").hidden; }, "home again");
      }).then(function () {
        $(f, ".admin-exit").click();
        ok($(f, "#admin-bar").hidden, "admin line gone");
        ok(!stayTile(f), "Stay tile gone");
        eq(localStorage.getItem("admin-key"), null, "key forgotten");
        eq(localStorage.getItem("site-data-admin"), null, "the admin's copy forgotten");
        // The guest's copy shows at once: no wait with blank names.
        ok(/Ananya/.test($(f, "#hero-names").textContent) && /Rohan/.test($(f, "#hero-names").textContent), "names at once");
        ok(/Hyderabad/.test($(f, "#hero-date").textContent), "date and city at once");
        ok(!$(f, "#hero-countdown").hidden, "countdown at once");
        ok(!$(f, "#home-contacts").hidden, "Need help strip at once");
        ok(!/null/.test(homeText(f)), "no 'null'");
        return waitFor(function () { return /Muhurtham/.test(programText(f)); }, "guest data back");
      }).then(function () {
        ok(!/Surprise/.test(programText(f)), "admin row gone");
        eq(JSON.parse(localStorage.getItem("site-data")).raw.accommodation, [], "room details not kept");
      });
    });
  }, { timeoutMs: 15000 });

  var S = function () { return self.SITE_CONFIG.text.stay; };
  var count = function (text, n) { return text.replace("{count}", n); };
  var fill = function (text, vars) { return text.replace(/\{(\w+)\}/g, function (m, k) { return k in vars ? vars[k] : m; }); };
  var texts = function (f, sel) { return [].map.call(doc(f).querySelectorAll(sel), function (n) { return n.textContent; }); };

  function intoAdmin(f) {
    return homeReady(f).then(function () {
      tapCountdown(f, 5);
      typeKey(f, "246810");
      return waitFor(function () { return stayTile(f); }, "admin mode on");
    });
  }

  test("guests: Locations (renamed), no admin-only hotel, contact or hotel times", function () {
    return withFrame("/index.html?sheet=stayon", function (f) {
      return homeReady(f).then(function () {
        ok(texts(f, "#home-tiles .tile").indexOf("Locations") >= 0, "the tile says Locations: " + texts(f, "#home-tiles .tile"));
        f.contentWindow.location.hash = "venues";
        return waitFor(function () { return $(f, "#venues-body .card"); }, "Locations screen");
      }).then(function () {
        eq($(f, "#view-venues h2").textContent, "Locations");
        var text = $(f, "#venues-body").textContent;
        ok(/Hotel address/.test(text), "a hotel guests may see is listed");
        ok(!/Hotel 2/.test(text), "the admin-only hotel is not");
        ok(!/Check-in|manager/.test(text) && !$(f, "#venues-body .admin-note"), "no hotel times or admin note");
        f.contentWindow.location.hash = "contacts";
        return waitFor(function () { return $(f, "#contacts-body .card"); }, "Contacts screen");
      }).then(function () {
        eq(doc(f).querySelectorAll("#contacts-body .card").length, 2, "only the two guest contacts");
        ok(!/Driver|Car keys/.test($(f, "#contacts-body").textContent), "no admin-only contact");
        ok(!$(f, "#contacts-body .badge-admin"), "no admin badge");
      });
    });
  }, { timeoutMs: 12000 });

  test("admin Stay: HOTEL_DETAIL rows, tiles, shared room, nights, money and flags per hotel", function () {
    return withFrame("/index.html?sheet=stayon", function (f) {
      return intoAdmin(f).then(function () {
        f.contentWindow.location.hash = "stay";
        return waitFor(function () { return $(f, "#stay-summary .stats"); }, "summary");
      }).then(function () {
        // Hotel 1: allotted 3, 2 used, advance 10,000. Hotel 2: 1 of 1. Hotel 3: one row
        // "Family" with num_rooms 2 (no room number, no dates): 2 of 2.
        eq(texts(f, "#stay-summary .stat strong"), ["5", "6", "1", "₹31,500", "₹15,000", "₹16,500"],
          "rooms, people, free, cost, paid (rooms + advance), due (less the advance)");
        eq(texts(f, "#stay-summary .stat small"), ["Rooms", "People", "Free", "Cost", "Paid", "Due"]);
        eq(doc(f).querySelectorAll("#stay-summary .stat .stat-more .icon").length, 6, "an arrow on every tile");
        var summary = $(f, "#stay-summary").textContent;
        ok(summary.includes(count(S().undatedRooms, 3)) && summary.includes(count(S().undatedGuests, 2)),
          "missing dates noted (102 and Family's 2 rooms): " + summary);
        ok(!summary.includes(count(S().unpriced, 0).split(":")[0]), "no 'without a price' line when every dated room has one");

        var heads = texts(f, ".stay-hotel-head");
        eq(heads.length, 3, "three hotels, in the HOTEL_DETAIL rows' order, the one without guests too");
        ok(heads[0].includes(S().strict) && heads[0].includes("12:00"), "hotel 1: fixed times: " + heads[0]);
        ok(heads[0].includes("Rooms 2 of 3 · 1 free"), "hotel 1 rooms: " + heads[0]);
        ok(!/₹|Nights/.test(heads[0]), "no money or nights in the heading");
        ok(heads[1].includes(S().flexible) && heads[1].includes(S().usualTimes), "hotel 2: flexible, usual times: " + heads[1]);
        ok(heads[1].includes("Rooms 1 of 1 · 0 free"), "the second HOTEL_DETAIL row (allotted 5) is ignored: " + heads[1]);
        ok(heads[1].includes(fill(S().duplicateHotel, { marker: "HOTEL_DETAIL" })), "and warned about");
        ok(!heads[0].includes(fill(S().duplicateHotel, { marker: "HOTEL_DETAIL" })), "no warning for hotel 1");
        ok(heads[2].includes("Rooms 2 of 2 · 0 free"), "hotel 3: one row taking 2 rooms: " + heads[2]);
        ok(!/HOTEL_DETAIL|hotel_detail/i.test(texts(f, ".stay-row").join(" ")), "hotel rows are not guests");
        ok(!$(f, '#stay-list a[href^="http"]'), "nothing looked up in Locations: no Map button");

        var rooms = doc(f).querySelectorAll(".stay-room");
        eq(rooms.length, 4, "101 is shared; Family's row is one card for its 2 rooms");
        ok(rooms[3].textContent.includes(count(S().roomsCount, 2)), "Family: 2 rooms: " + rooms[3].textContent);
        var r101 = rooms[0].textContent;
        ok(r101.includes("5 nights · ₹22,500"), "101: 11 Dec 6 AM -> 14 Dec 1 PM, fixed times, hotel's price: " + r101);
        ok(r101.includes(S().early) && r101.includes(S().late), "both flags");
        ok(r101.includes("₹4,500 / night") && r101.includes("Paid ₹5,000 · Due ₹17,500"), "price per night, paid, due");
        eq(rooms[0].querySelectorAll(".stay-row").length, 2, "both guests listed in 101");
        ok(rooms[0].querySelector(".stay-people") && /2 people/.test(rooms[0].textContent), "people shown");
        ok(rooms[0].querySelector(".badge-pickup"), "pickup badge");
        eq(rooms[0].querySelector('a[href^="tel:"]').getAttribute("href"), "tel:+919876543210", "call link");
        ok(rooms[1].textContent.includes(S().noDates), "102 has no dates");
        ok(rooms[2].textContent.includes("3 nights · ₹9,000"), "201, flexible: 58 hours = 3 nights, own price: " + rooms[2].textContent);

        // The search narrows the guests (and hotels), not the room's own nights.
        $(f, "#stay-search").value = "guest 3";
        $(f, "#stay-search").dispatchEvent(new Event("input"));
        eq(doc(f).querySelectorAll(".stay-row").length, 1, "one guest");
        eq(doc(f).querySelectorAll(".stay-hotel-head").length, 1, "only that guest's hotel");
        ok($(f, ".stay-room").textContent.includes("5 nights"), "room 101 still 5 nights");
        eq(texts(f, "#stay-summary .stat strong")[0], "5", "summary still for everyone");
      });
    });
  }, { timeoutMs: 15000 });

  test("admin Stay: a tile opens its table per hotel, lit on its column; again closes it", function () {
    return withFrame("/index.html?sheet=stayon", function (f) {
      var tile = function (k) { return $(f, '#stay-summary [data-tile="' + k + '"]'); };
      var rowCells = function (i) { return texts(f, "#stay-table tbody tr:nth-child(" + i + ") > *"); };
      return intoAdmin(f).then(function () {
        f.contentWindow.location.hash = "stay";
        return waitFor(function () { return tile("free"); }, "tiles");
      }).then(function () {
        ok(!$(f, "#stay-table"), "closed at first");
        eq(tile("free").getAttribute("aria-expanded"), "false");
        tile("free").click();
        eq(tile("free").getAttribute("aria-expanded"), "true");
        ok(tile("free").classList.contains("is-open"), "the tile shows it is open");
        eq($(f, "#stay-table table").dataset.table, "rooms");
        eq(texts(f, "#stay-table thead th"), ["Hotel", S().table.used, "Free", "People"]);
        eq(rowCells(1), ["Hotel (placeholder)", "2 / 3", "1", "4"], "101: 2 + 1 people, 102: 1");
        eq(rowCells(2), ["Hotel 2 (placeholder)", "1 / 1", "0", "1"]);
        eq(rowCells(3), ["Hotel 3 (placeholder)", "2 / 2", "0", "1"]);
        eq(texts(f, "#stay-table .is-lit"), ["Free", "1", "0", "0"], "the Free column is lit");

        tile("rooms").click();
        eq($(f, "#stay-table table").dataset.table, "rooms", "Rooms opens the same table");
        eq(texts(f, "#stay-table thead .is-lit"), [S().table.used], "lit on Used / Allotted");
        ok(!tile("free").classList.contains("is-open"), "only one tile open");

        tile("paid").click();
        eq($(f, "#stay-table table").dataset.table, "money");
        eq(texts(f, "#stay-table thead th"), ["Hotel", "Cost", "Paid", "Due"]);
        eq(rowCells(1), ["Hotel (placeholder)", "₹22,500", "₹15,000" + fill(S().advance, { advance: "₹10,000" }), "₹7,500"]);
        eq(rowCells(2), ["Hotel 2 (placeholder)", "₹9,000", "₹0", "₹9,000"]);
        eq(texts(f, "#stay-table thead .is-lit"), ["Paid"]);

        tile("paid").click();
        ok(!$(f, "#stay-table"), "the same tile again closes it");
        eq(tile("paid").getAttribute("aria-expanded"), "false");
      });
    });
  }, { timeoutMs: 15000 });

  test("admin Stay: Arrivals and Departures by day and time", function () {
    return withFrame("/index.html?sheet=stayon", function (f) {
      return intoAdmin(f).then(function () {
        f.contentWindow.location.hash = "stay";
        return waitFor(function () { return $(f, '#stay-views [data-view="arrivals"]'); }, "view buttons");
      }).then(function () {
        eq($(f, '#stay-views [data-view="hotels"]').getAttribute("aria-pressed"), "true", "By hotel first");
        $(f, '#stay-views [data-view="arrivals"]').click();
        eq($(f, '#stay-views [data-view="arrivals"]').getAttribute("aria-pressed"), "true");
        ok(!$(f, ".stay-room"), "no room cards");
        var days = texts(f, ".stay-hotel-title");
        eq(days.length, 2, "11 Dec, then no date: " + days);
        ok(/11/.test(days[0]) && days[1] === S().noDate, "headings: " + days);
        ok(/6:00/.test(texts(f, ".stay-clock")[0]) && /3:00/.test(texts(f, ".stay-clock")[2]), "times: " + texts(f, ".stay-clock"));
        ok(/Hotel \(placeholder\) · Room 101/.test($(f, "#stay-list").textContent), "where they stay");
        $(f, '#stay-views [data-view="departures"]').click();
        var names = texts(f, ".stay-time-row .stay-name").map(function (n) { return n.replace(/\d+ people$/, ""); });
        eq(names, ["Guest (placeholder)", "Guest 4 (placeholder)", "Guest 3 (placeholder)", "Guest 2 (placeholder)", "Family (placeholder)"],
          "13 Dec 10 AM, 13 Dec 4 PM, 14 Dec, no date");
      });
    });
  }, { timeoutMs: 15000 });

  test("admin Locations and Contacts: admin-only rows marked, with notes", function () {
    return withFrame("/index.html?sheet=stayon", function (f) {
      return intoAdmin(f).then(function () {
        f.contentWindow.location.hash = "venues";
        return waitFor(function () { return doc(f).querySelectorAll("#venues-body .card").length === 3; }, "3 locations");
      }).then(function () {
        var cards = doc(f).querySelectorAll("#venues-body .card");
        ok(/Hotel manager/.test(cards[1].textContent), "admin note");
        ok(!/Check-in/.test($(f, "#venues-body").textContent), "no hotel times on Locations");
        ok(cards[2].classList.contains("is-admin") && cards[2].querySelector(".badge-admin"), "admin-only hotel marked");
        ok(!cards[0].querySelector(".admin-note"), "a plain venue has no admin line");
        f.contentWindow.location.hash = "contacts";
        return waitFor(function () { return doc(f).querySelectorAll("#contacts-body .card").length === 3; }, "3 contacts");
      }).then(function () {
        var driver = doc(f).querySelectorAll("#contacts-body .card")[2];
        ok(driver.classList.contains("is-admin") && driver.querySelector(".badge-admin"), "admin-only contact marked");
        ok(/Car keys/.test(driver.querySelector(".admin-note").textContent), "its admin note");
        ok(driver.querySelector('a[href="tel:+919876543212"]'), "call button works as usual");
      });
    });
  }, { timeoutMs: 15000 });

  test("admin key box: too many tries, and Cancel", function () {
    return withFrame("/index.html", function (f) {
      return homeReady(f).then(function () {
        tapCountdown(f, 5);
        typeKey(f, "999999");
        return waitFor(function () { return $(f, ".admin-message").textContent === A().locked; }, "locked message");
      }).then(function () {
        $(f, "#admin-box .btn-outline").click();
        ok(!$(f, "#admin-box"), "Cancel closes it");
      });
    });
  });

  test("a saved admin key that is no longer right ends admin mode", function () {
    return withFrame("about:blank", function (f) {
      localStorage.setItem("admin-key", "123456");
      f.src = "/index.html?sheet=stayon";
      return waitFor(function () { return $(f, "#status") && $(f, "#status").textContent === A().ended; }, "ended message").then(function () {
        eq(localStorage.getItem("admin-key"), null);
        ok(!stayTile(f), "no Stay tile");
      });
    });
  });

  // Dots, Show / Hide on the right, centred, digits only, never sent by itself.
  function checkKeyBox(f, input) {
    eq(input.getAttribute("inputmode"), "numeric", "number keypad");
    eq(input.getAttribute("maxlength"), "6");
    eq(input.type, "password", "dots");
    eq(f.contentWindow.getComputedStyle(input).textAlign, "center", "text in the middle");
    var toggle = input.parentNode.querySelector(".key-toggle");
    ok(toggle.querySelector("svg") && !toggle.textContent.trim(), "an eye icon, no words");
    eq(toggle.getAttribute("aria-label"), self.SITE_CONFIG.text.keyBox.show);
    var box = input.getBoundingClientRect(), t = toggle.getBoundingClientRect();
    ok(t.left > box.left + box.width / 2 && t.right <= box.right, "Show is on the right, inside the box");
    toggle.click();
    eq(input.type, "text", "Show shows the digits");
    eq(toggle.getAttribute("aria-label"), self.SITE_CONFIG.text.keyBox.hide);
    toggle.click();
    eq(input.type, "password", "Hide hides them again");
    input.value = "24 68";
    input.dispatchEvent(new Event("input"));
    eq(input.value, "2468", "only digits kept");
  }

  test("admin key box: dots with Show, number keypad, sent only by Open", function () {
    return withFrame("/index.html?sheet=stayon", function (f) {
      return homeReady(f).then(function () {
        tapCountdown(f, 5);
        var input = $(f, "#admin-key");
        checkKeyBox(f, input);
        input.value = "246810";
        input.dispatchEvent(new Event("input"));
        return new Promise(function (r) { setTimeout(r, 800); });
      }).then(function () {
        ok($(f, "#admin-box") && !stayTile(f), "6 digits alone send nothing");
        $(f, "#admin-box button[type=submit]").click();
        return waitFor(function () { return !$(f, "#admin-box") && stayTile(f); }, "admin mode on");
      });
    });
  });

  test("exit with no guest copy saved: no 'null' or lone 'weds', then the guest view", function () {
    return withFrame("about:blank", function (f) {
      localStorage.setItem("admin-key", "246810");
      f.src = "/index.html?sheet=stayon";
      return waitFor(function () { return stayTile(f); }, "admin home").then(function () {
        eq(localStorage.getItem("site-data"), null, "admin mode never writes the guest's copy");
        ok(localStorage.getItem("site-data-admin"), "it keeps its own");
        $(f, ".admin-exit").click();
        ok(!/null/.test(homeText(f)), "no 'null'");
        ok($(f, "#hero-names").hidden, "no lone 'weds'");
        ok(!stayTile(f), "Stay tile gone");
        return waitFor(function () { return /Ananya/.test($(f, "#hero-names").textContent) && !$(f, "#hero-names").hidden; }, "guest data");
      });
    });
  });

  test("an old admin copy saved as the guest's is moved aside", function () {
    return withFrame("about:blank", function (f) {
      localStorage.setItem("admin-key", "246810");
      localStorage.setItem("site-data", JSON.stringify({ savedAt: 1, raw: { accommodation: [["name", "room"], ["Old Admin Row", "1"]] } }));
      f.src = "/index.html?sheet=stayon";
      return waitFor(function () { return stayTile(f) && !$(f, "#hero-names").hidden; }, "admin home").then(function () {
        eq(localStorage.getItem("site-data"), null, "no admin rows left in the guest's copy");
      });
    });
  });

  test("gallery code: asked for, wrong code, then the right one opens the Gallery", function () {
    return withFrame("/index.html?mock=code#gallery", function (f) {
      return waitFor(function () { return $(f, '#gallery-body [data-g="code-input"]'); }, "code box", 8000).then(function () {
        eq($(f, '#gallery-body [data-g="state"]').textContent, C().title);
        ok(!$(f, '[data-g="code-message"]'), "no complaint the first time");
        $(f, '[data-g="code-input"]').value = "222222";
        $(f, "#gallery-body .code-form button[type=submit]").click();
        return waitFor(function () {
          var m = $(f, '[data-g="code-message"]');
          return m && m.textContent === C().wrong && $(f, '[data-g="code-input"]');
        }, "wrong code message", 8000);
      }).then(function () {
        eq(localStorage.getItem("gallery-code"), null, "a wrong code is not kept");
        $(f, '[data-g="code-input"]').value = "  135790 ";
        $(f, "#gallery-body .code-form button[type=submit]").click();
        return waitFor(function () { return $(f, '#gallery-body [data-g="grid"]') && $(f, "#gallery-body .g-tile, #gallery-body [data-g=tile]"); }, "grid", 8000);
      }).then(function () {
        eq(localStorage.getItem("gallery-code"), "135790", "kept for next time");
        eq($(f, '#gallery-body [data-g="code-input"]'), null, "box gone");
      });
    });
  }, { timeoutMs: 20000 });

  // Watches the Gallery's spot: true once the Gallery itself (its grid) has been put there.
  function watchGrid(f) {
    var seen = { grid: false };
    var body = $(f, "#gallery-body");
    var look = function () { if (body.querySelector('[data-g="grid"]')) seen.grid = true; };
    var obs = new f.contentWindow.MutationObserver(look);
    obs.observe(body, { childList: true, subtree: true });
    seen.stop = function () { look(); obs.disconnect(); };
    return seen;
  }

  test("gallery code: a wrong code never opens the Gallery, not even for a moment", function () {
    return withFrame("about:blank", function (f) {
      // A phone that saw photos before (its saved list would show at once).
      localStorage.setItem("gallery-saved", JSON.stringify({ photos: [{ id: "old1", by: "A", at: 1, hearts: 0 }], total: 1 }));
      localStorage.setItem("gallery-needs-code", "1");   // asked once before: the box comes first
      f.src = "/index.html?mock=code#gallery";
      var seen;
      return waitFor(function () { return $(f, '#gallery-body [data-g="code-input"]'); }, "code box", 8000).then(function () {
        seen = watchGrid(f);
        $(f, '[data-g="code-input"]').value = "222222";
        $(f, "#gallery-body .code-form button[type=submit]").click();
        ok($(f, '#gallery-body [data-g="code-input"]'), "the code box stays while the code is checked");
        return waitFor(function () {
          var m = $(f, '[data-g="code-message"]');
          return m && m.textContent === C().wrong;
        }, "wrong code message", 8000);
      }).then(function () {
        seen.stop();
        ok(!seen.grid, "the Gallery was never shown");
        ok(!galleryFilesLoaded(f), "its files were not even loaded");
        eq(localStorage.getItem("gallery-code"), null, "a wrong code is not kept");
      }).then(function () { localStorage.removeItem("gallery-saved"); },
        function (e) { localStorage.removeItem("gallery-saved"); throw e; });
    });
  }, { timeoutMs: 15000 });

  test("gallery code: a kept code that is no longer right (GALLERY_KEY changed) never opens the Gallery", function () {
    return withFrame("about:blank", function (f) {
      localStorage.setItem("gallery-saved", JSON.stringify({ photos: [{ id: "old1", by: "A", at: 1, hearts: 0 }], total: 1 }));
      localStorage.setItem("gallery-needs-code", "1");
      localStorage.setItem("gallery-code", "111111");
      f.src = "/index.html?mock=code#gallery";
      var seen;
      return waitFor(function () { return $(f, "#gallery-body"); }, "page", 8000).then(function () {
        seen = watchGrid(f);
        return waitFor(function () {
          var m = $(f, '[data-g="code-message"]');
          return m && m.textContent === C().wrong && $(f, '[data-g="code-input"]');
        }, "wrong code message", 8000);
      }).then(function () {
        seen.stop();
        ok(!seen.grid, "the Gallery was never shown");
        eq(localStorage.getItem("gallery-code"), null, "the old code is forgotten");
      }).then(function () { localStorage.removeItem("gallery-saved"); },
        function (e) { localStorage.removeItem("gallery-saved"); throw e; });
    });
  }, { timeoutMs: 15000 });

  test("gallery code: a kept right code opens the Gallery with one list request (the check is its first page)", function () {
    return withFrame("about:blank", function (f) {
      localStorage.setItem("gallery-code", "135790");
      localStorage.setItem("gallery-needs-code", "1");
      f.src = "/index.html?mock=code&early=0#gallery";
      return waitFor(function () { return $(f, "#gallery-body [data-g=tile]"); }, "photos", 8000).then(function () {
        var lists = f.contentWindow.performance.getEntriesByType("resource").filter(function (e) { return /mock-api\?mode=code$/.test(e.name); });
        eq(lists.length, 1, "one request to the backend");
      });
    });
  }, { timeoutMs: 15000 });

  test("gallery code: a busy backend is asked again, then the right code opens the Gallery", function () {
    return withFrame("about:blank", function (f) {
      localStorage.setItem("gallery-needs-code", "1");
      f.src = "/index.html?mock=code&early=0#gallery";
      var busy = 1;
      return waitFor(function () { return $(f, '#gallery-body [data-g="code-input"]'); }, "code box", 8000).then(function () {
        var w = f.contentWindow;
        var realFetch = w.fetch;
        w.fetch = function (url, init) {
          if (busy > 0 && init && /"action":"list"/.test(String(init.body))) {
            busy--;
            return w.Promise.resolve(new w.Response(JSON.stringify({ ok: false, code: "busy" }), { status: 200 }));
          }
          return realFetch.apply(w, arguments);
        };
        $(f, '[data-g="code-input"]').value = "135790";
        $(f, "#gallery-body .code-form button[type=submit]").click();
        return waitFor(function () { return $(f, '#gallery-body [data-g="grid"]'); }, "grid", 10000);
      }).then(function () {
        eq(busy, 0, "the busy answer was given");
        ok(!$(f, '[data-g="code-message"]'), "no complaint");
      });
    });
  }, { timeoutMs: 16000 });

  test("gallery code: can't be checked (offline): the box stays with the code typed, Gallery not opened", function () {
    return withFrame("about:blank", function (f) {
      var w;
      localStorage.setItem("gallery-needs-code", "1");
      f.src = "/index.html?mock=code#gallery";
      return waitFor(function () { return $(f, '#gallery-body [data-g="code-input"]'); }, "code box", 8000).then(function () {
        w = f.contentWindow;
        var realFetch = w.fetch;
        w.fetch = function () { return w.Promise.reject(new w.TypeError("Failed to fetch")); };
        $(f, '[data-g="code-input"]').value = "135790";
        var button = $(f, "#gallery-body .code-form button[type=submit]");
        button.click();
        ok(button.disabled, "Open can't be pressed twice while checking");
        eq(button.textContent, C().checking, "says it is checking");
        button.click();   // a second press does nothing
        return waitFor(function () {
          var m = $(f, '[data-g="code-message"]');
          return m && m.textContent === C().failed;
        }, "failed message", 8000).then(function () {
          eq($(f, '[data-g="code-input"]').value, "135790", "the typed code stays");
          ok(!button.disabled && button.textContent === C().open, "Open can be pressed again");
          ok(!galleryFilesLoaded(f), "the Gallery was not opened");
          eq(localStorage.getItem("gallery-code"), null, "an unchecked code is not kept");
          w.fetch = realFetch;   // back online: Open again opens it
          button.click();
          return waitFor(function () { return $(f, '#gallery-body [data-g="grid"]'); }, "grid", 8000);
        });
      }).then(function () {
        eq(localStorage.getItem("gallery-code"), "135790", "kept once it was right");
        ok(!$(f, '[data-g="code-message"]'), "no message left");
      });
    });
  }, { timeoutMs: 20000 });

  test("gallery code: the right code's answer is the Gallery's first page (no second list request)", function () {
    return withFrame("/index.html?mock=code&early=0#gallery", function (f) {
      var lists = 0;
      return waitFor(function () { return $(f, '#gallery-body [data-g="code-input"]'); }, "code box", 8000).then(function () {
        var w = f.contentWindow;
        var realFetch = w.fetch;
        w.fetch = function (url, init) {
          if (init && typeof init.body === "string" && /"action":"list"/.test(init.body)) lists++;
          return realFetch.apply(w, arguments);
        };
        $(f, '[data-g="code-input"]').value = "135790";
        $(f, "#gallery-body .code-form button[type=submit]").click();
        return waitFor(function () { return $(f, "#gallery-body [data-g=tile]"); }, "photos", 8000);
      }).then(function () {
        return new Promise(function (r) { setTimeout(r, 500); });
      }).then(function () {
        eq(lists, 1, "one list request: the check");
      });
    });
  }, { timeoutMs: 15000 });

  test("gallery code card: numbered steps with pictures, the code box last, Copy copies the word", function () {
    return withFrame("/index.html?mock=code#gallery", function (f) {
      var copied = [];
      var fail = false;
      return waitFor(function () { return $(f, '#gallery-body [data-g="code-input"]'); }, "code box", 8000).then(function () {
        var steps = doc(f).querySelectorAll('#gallery-body .code-steps > li');
        eq(steps.length, C().steps.length + 1, "one item per step, then the code box");
        ok(steps[steps.length - 1].querySelector('[data-g="code-input"]'), "the code box is the last step");
        C().steps.forEach(function (step, i) {
          var img = steps[i].querySelector("img");
          eq(img && img.getAttribute("src"), step.image, "picture of step " + (i + 1));
          eq(img.getAttribute("alt"), step.alt);
          ok(steps[i].textContent.indexOf("{") === -1, "no {copy} / {example} left in the words");
          if (step.example) eq(steps[i].querySelector("em").textContent, step.example, "the example in italics");
        });
        ok(!/Ask the family/.test($(f, "#gallery-body").textContent), "the old line is gone");
        // The copy button: a stand-in clipboard, so the test doesn't touch the PC's own.
        Object.defineProperty(f.contentWindow.navigator, "clipboard", { configurable: true, value: {
          writeText: function (t) { copied.push(t); return fail ? f.contentWindow.Promise.reject(new Error("no")) : f.contentWindow.Promise.resolve(); },
        } });
        var chip = $(f, '#gallery-body button[data-g="copy-word"]');
        ok(chip, "the copy word is a button");
        ok(chip.textContent.indexOf(C().copy) !== -1, "says Copy");
        chip.click();
        return waitFor(function () { return chip.textContent.indexOf(C().copied) !== -1; }, "Copied", 2000).then(function () {
          eq(copied.join(","), C().steps[1].copy, "copied the word");
          return waitFor(function () { return chip.textContent.indexOf(C().copied) === -1; }, "back to Copy", self.SITE_CONFIG.gallery.copiedMs + 2000);
        }).then(function () {
          fail = true;
          chip.click();
          return new Promise(function (r) { setTimeout(r, 300); });
        }).then(function () {
          ok(chip.textContent.indexOf(C().copied) === -1, "a refused copy doesn't say Copied");
          ok(chip.textContent.indexOf(C().steps[1].copy) !== -1, "the word is still there");
        });
      });
    });
  }, { timeoutMs: 16000 });

  test("gallery code: too many tries", function () {
    return withFrame("about:blank", function (f) {
      localStorage.setItem("gallery-code", "000000");
      f.src = "/index.html?mock=code#gallery";
      return waitFor(function () {
        var m = $(f, '[data-g="code-message"]');
        return m && m.textContent === C().tries;
      }, "tries message", 8000);
    });
  }, { timeoutMs: 12000 });

  test("gallery code box: dots with Show, number keypad, sent only by Open", function () {
    return withFrame("/index.html?mock=code#gallery", function (f) {
      return waitFor(function () { return $(f, '#gallery-body [data-g="code-input"]'); }, "code box", 8000).then(function (input) {
        checkKeyBox(f, input);
        input.value = "135790";
        input.dispatchEvent(new Event("input"));
        return new Promise(function (r) { setTimeout(r, 800); });
      }).then(function () {
        ok($(f, '#gallery-body [data-g="code-input"]'), "6 digits alone send nothing");
        $(f, "#gallery-body .code-form button[type=submit]").click();
        return waitFor(function () { return $(f, '#gallery-body [data-g="grid"]'); }, "grid", 8000);
      });
    });
  }, { timeoutMs: 12000 });

  test("gallery code: a phone already asked once gets the box at once, Gallery not opened", function () {
    return withFrame("about:blank", function (f) {
      localStorage.setItem("gallery-needs-code", "1");
      f.src = "/index.html?mock=code#gallery";
      return waitFor(function () { return $(f, '#gallery-body [data-g="code-input"]'); }, "code box", 8000).then(function () {
        ok(!galleryFilesLoaded(f), "the Gallery was never opened first");
        ok(!$(f, '[data-g="code-message"]'), "no complaint");
      });
    });
  }, { timeoutMs: 12000 });

  test("gallery code: the early list from Home learns it, so the Gallery asks at once", function () {
    return withFrame("/index.html?mock=code", function (f) {
      return waitFor(function () { return localStorage.getItem("gallery-needs-code") === "1"; }, "flag from early list", 8000).then(function () {
        f.contentWindow.location.hash = "gallery";
        return waitFor(function () { return $(f, '#gallery-body [data-g="code-input"]'); }, "code box", 500);
      }).then(function () {
        ok(!galleryFilesLoaded(f), "no loading screen, no Photos by me first");
      });
    });
  }, { timeoutMs: 12000 });

  test("gallery code removed in Apps Script: the early list forgets it was needed", function () {
    return withFrame("about:blank", function (f) {
      localStorage.setItem("gallery-needs-code", "1");
      f.src = "/index.html";
      return waitFor(function () { return localStorage.getItem("gallery-needs-code") === null; }, "flag cleared", 8000);
    });
  }, { timeoutMs: 12000 });

  test("no gallery code needed: no code box", function () {
    return withFrame("/index.html#gallery", function (f) {
      return waitFor(function () { return $(f, '#gallery-body [data-g="grid"]'); }, "grid", 8000).then(function () {
        ok(!$(f, '[data-g="code-input"]'), "no code box");
      });
    });
  }, { timeoutMs: 12000 });
})();
