// Monkey test: the real site in an iframe, driven by random taps, typing, uploads, Back,
// hash jumps and screen sizes, in many backend modes. After every step it checks what must
// always hold (no uncaught errors, no "undefined"/"NaN"/"{placeholder}" shown, nothing wider
// than the screen, one screen at a time, guests never see admin parts, a wrong gallery code
// never shows the Gallery). Same seed = same run, so a failure can be replayed.
// Query: seed (default: random), steps (per scenario, default 80), only (scenario names,
// comma-separated), report=0 (don't post the log).
(function () {
  "use strict";

  var q = new URLSearchParams(location.search);
  var SEED = Number(q.get("seed")) || Math.floor(Math.random() * 1e9);
  var STEPS = Number(q.get("steps")) || 80;
  var ONLY = (q.get("only") || "").split(",").filter(Boolean);
  var RIGHT_CODE = "135790";   // tools/mock_gallery.py (mode code)
  var ADMIN_KEY = "246810";    // tools/mock_sheet.py

  var SCENARIOS = [
    { name: "guest-ok", url: "/index.html?mock=ok" },
    { name: "guest-code", url: "/index.html?mock=code#gallery", code: true },
    { name: "guest-code-known", url: "/index.html?mock=code#gallery", code: true,
      storage: { "gallery-needs-code": "1", "gallery-saved": JSON.stringify({ photos: [{ id: "old1", by: "A", at: 1 }], total: 1 }) } },
    { name: "guest-code-stale", url: "/index.html?mock=code#gallery", code: true, storage: { "gallery-code": "111111" } },
    { name: "guest-flaky", url: "/index.html?mock=flaky#gallery" },
    { name: "guest-busy", url: "/index.html?mock=busy#gallery" },
    { name: "guest-down", url: "/index.html?mock=down#gallery" },
    { name: "guest-html", url: "/index.html?mock=html#gallery" },
    { name: "guest-empty", url: "/index.html?mock=empty&fresh=1#gallery" },
    { name: "guest-full", url: "/index.html?mock=full#gallery" },
    { name: "guest-paused", url: "/index.html?mock=ok&sheet=paused#gallery" },
    { name: "guest-ratelimit", url: "/index.html?mock=ratelimit#gallery" },
    { name: "guest-badthumbs", url: "/index.html?mock=badthumbs#gallery" },
    { name: "guest-none", url: "/index.html?mock=none" },
    { name: "guest-hidden", url: "/index.html?sheet=hidden" },
    { name: "guest-nosignin", url: "/index.html?mock=ok&noclient=1&gis=broken#gallery" },
    { name: "guest-stayon", url: "/index.html?sheet=stayon" },
    { name: "admin-ok", url: "/index.html?sheet=stayon&docs=ok", admin: true },
    { name: "admin-docs-down", url: "/index.html?docs=down#documents", admin: true },
    { name: "admin-docs-small", url: "/index.html?docs=small&docsmax=3000#documents", admin: true },
    { name: "admin-docs-refuse", url: "/index.html?docs=refuse#documents", admin: true },
    { name: "admin-docs-empty", url: "/index.html?docs=empty#documents", admin: true },
  ].filter(function (s) { return !ONLY.length || ONLY.indexOf(s.name) !== -1; });

  var ROUTES = ["", "program", "stay", "venues", "gallery", "documents", "contacts", "zzz", "gallery/x", "%20", "program?x=1"];
  var TEXTS = ["", " ", "   ", "0", "1", "12345", "123456", "1234567890123", "135790", "246810", " 135790 ",
    "abc", "Ananya", "ananya ", "ANANYA", "null", "undefined", "NaN", "{name}", "%s %d", "<b>x</b>",
    "<img src=x onerror=parent.monkeyXss()>", "\"'\\`", "😀🎉👰🏽‍♀️", "مرحبا", "日本語", "\u200b\u200b", "a\nb",
    new Array(400).join("long "), "-1", "1e9", "0x1F", "../../etc/passwd", "😀".repeat(80)];
  var WIDTHS = [280, 320, 360, 390, 412, 600, 800, 1100];

  /* ---------- seeded random ---------- */

  var rngState = 0;
  function seedRng(n) { rngState = (n >>> 0) || 1; }
  function rnd() {   // mulberry32
    rngState = (rngState + 0x6D2B79F5) >>> 0;
    var t = rngState;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }
  function pick(a) { return a[Math.floor(rnd() * a.length)]; }
  function chance(p) { return rnd() < p; }

  /* ---------- log ---------- */

  function logLine(text) {
    document.getElementById("log").appendChild(document.createTextNode(text + "\n"));
  }

  var sleep = function (ms) { return new Promise(function (r) { setTimeout(r, ms); }); };

  /* ---------- the iframe ---------- */

  var f = null;
  var errors = [];          // uncaught errors / console.error from the site
  var xss = [];
  self.monkeyXss = function () { xss.push("script ran from typed text"); };
  var hooked = null;        // the window the hooks are on
  var typedNow = [];        // everything typed in this scenario (it may be shown back, that's fine)

  function hook() {
    var w = f.contentWindow;
    if (!w || hooked === w) return;
    hooked = w;
    try {
      w.addEventListener("error", function (e) {
        if (e && e.target && e.target !== w && (e.target.tagName === "IMG" || e.target.tagName === "SCRIPT")) return;
        errors.push("uncaught: " + (e.message || e) + (e.filename ? " @" + e.filename.replace(location.origin, "") + ":" + e.lineno : ""));
      });
      w.addEventListener("unhandledrejection", function (e) {
        var r = e.reason;
        errors.push("unhandled rejection: " + (r && r.stack ? String(r.stack).split("\n").slice(0, 3).join(" | ") : r));
      });
      var cerr = w.console.error;
      w.console.error = function () {
        errors.push("console.error: " + Array.prototype.map.call(arguments, String).join(" "));
        return cerr.apply(w.console, arguments);
      };
      // No real dialogs or new windows (they would block or leave the page).
      w.alert = function () { xss.push("alert()"); };
      w.confirm = function () { return chance(0.5); };
      w.prompt = function () { return null; };
      w.open = function () { return null; };
    } catch (e) { /* another origin: the step brings it back */ }
  }

  function doc() { try { return f.contentDocument; } catch (e) { return null; } }
  function onSite() {
    var d = doc();
    return !!(d && d.readyState !== "loading" && /\/(index\.html)?$/.test(f.contentWindow.location.pathname) && d.getElementById("app"));
  }

  function load(url) {
    return new Promise(function (resolve) {
      var done = false;
      var finish = function () { if (!done) { done = true; hook(); resolve(); } };
      f.onload = finish;
      f.src = url;
      setTimeout(finish, 8000);
    });
  }

  /* ---------- what can be done ---------- */

  function visible(el) {
    if (!el || !el.isConnected || el.closest("[hidden]")) return false;
    var w = f.contentWindow;
    var st = w.getComputedStyle(el);
    if (st.visibility === "hidden" || st.display === "none" || Number(st.opacity) === 0 && el.tagName !== "INPUT") return false;
    var r = el.getBoundingClientRect();
    return r.width > 0 && r.height > 0;
  }

  // Links that leave the site (phone, maps, WhatsApp, other sites, downloads) are not tapped.
  function stays(el) {
    var a = el.closest("a");
    if (!a) return true;
    if (a.hasAttribute("download") || (a.target && a.target !== "_self")) return false;
    var href = a.getAttribute("href") || "";
    if (!href || href.charAt(0) === "#") return true;
    try {
      var u = new URL(href, f.contentWindow.location.href);
      return u.origin === location.origin && /\/(index\.html|privacy\.html)?$/.test(u.pathname);
    } catch (e) { return false; }
  }

  function tappables() {
    var d = doc();
    var all = d.querySelectorAll("a[href], button, [role=button], input:not([type=file]), select, textarea, summary, label, [data-g=tile], [tabindex], .tile, img, h1, p");
    return Array.prototype.filter.call(all, function (el) {
      return visible(el) && !el.disabled && stays(el);
    });
  }

  function inputs() {
    return Array.prototype.filter.call(doc().querySelectorAll("input:not([type=file]):not([type=checkbox]):not([type=radio]), textarea"),
      function (el) { return visible(el) && !el.disabled && !el.readOnly; });
  }

  function describe(el) {
    if (!el) return "?";
    var s = el.tagName.toLowerCase();
    if (el.id) s += "#" + el.id;
    var g = el.getAttribute("data-g");
    if (g) s += "[data-g=" + g + "]";
    else if (el.className && typeof el.className === "string") s += "." + el.className.trim().split(/\s+/).slice(0, 2).join(".");
    var t = (el.getAttribute("aria-label") || el.textContent || el.value || "").trim().replace(/\s+/g, " ").slice(0, 24);
    return t ? s + ' "' + t + '"' : s;
  }

  function fire(el, type, init) {
    var w = f.contentWindow;
    var Ctor = /^key/.test(type) ? w.KeyboardEvent : /^(pointer|click|mouse)/.test(type) ? w.MouseEvent : w.Event;
    el.dispatchEvent(new Ctor(type, Object.assign({ bubbles: true, cancelable: true }, init || {})));
  }

  // A small real PNG, or bytes that only claim to be a picture.
  function makeFile(kind) {
    var w = f.contentWindow;
    if (kind === "png") {
      return new Promise(function (resolve) {
        var c = w.document.createElement("canvas");
        c.width = 20 + Math.floor(rnd() * 600);
        c.height = 20 + Math.floor(rnd() * 600);
        var g = c.getContext("2d");
        g.fillStyle = "hsl(" + Math.floor(rnd() * 360) + ",70%,60%)";
        g.fillRect(0, 0, c.width, c.height);
        c.toBlob(function (b) { resolve(new w.File([b], "pic" + Math.floor(rnd() * 100) + ".png", { type: "image/png" })); }, "image/png");
      });
    }
    var size = kind === "empty" ? 0 : kind === "big" ? 3000000 : 50 + Math.floor(rnd() * 5000);
    var bytes = new Uint8Array(size);
    for (var i = 0; i < Math.min(size, 5000); i++) bytes[i] = Math.floor(rnd() * 256);
    var types = { junk: "image/jpeg", empty: "image/png", big: "image/jpeg", text: "text/plain", pdf: "application/pdf", heic: "image/heic" };
    var names = { junk: "broken.jpg", empty: "empty.png", big: "huge.jpg", text: "notes.txt", pdf: "doc.pdf", heic: "IMG_0001.HEIC" };
    return Promise.resolve(new w.File([bytes], names[kind], { type: types[kind] }));
  }

  var ACTIONS = [
    { w: 40, name: "tap", run: function () {
      var list = tappables();
      if (!list.length) return "nothing to tap";
      var el = pick(list);
      var what = describe(el);
      el.click();
      if (chance(0.15)) el.click();   // a quick double tap
      return "tap " + what;
    } },
    { w: 12, name: "type", run: function () {
      var list = inputs();
      if (!list.length) return "nothing to type in";
      var el = pick(list);
      var text = chance(0.5) ? pick(TEXTS) : String(Math.floor(rnd() * 1e6)).padStart(6, "0");
      el.focus();
      typedNow.push(text);
      el.value = text;
      fire(el, "input");
      fire(el, "change");
      var form = el.form;
      var sent = form && chance(0.6);
      if (sent) {
        if (typeof form.requestSubmit === "function") form.requestSubmit(); else fire(form, "submit");
      }
      return "type " + JSON.stringify(text.slice(0, 30)) + " in " + describe(el) + (sent ? " + Enter" : "");
    } },
    { w: 6, name: "upload", run: function () {
      var list = Array.prototype.filter.call(doc().querySelectorAll("input[type=file]"), function (el) { return !el.disabled; });
      if (!list.length) return "no file box";
      var el = pick(list);
      var kinds = [];
      var n = 1 + Math.floor(rnd() * (chance(0.2) ? 12 : 3));
      for (var i = 0; i < n; i++) kinds.push(pick(["png", "png", "png", "junk", "empty", "big", "text", "pdf", "heic"]));
      return Promise.all(kinds.map(makeFile)).then(function (files) {
        var dt = new f.contentWindow.DataTransfer();
        files.forEach(function (x) { dt.items.add(x); });
        try { el.files = dt.files; } catch (e) { return "could not set files"; }
        fire(el, "change");
        return "upload [" + kinds.join(",") + "] into " + describe(el);
      });
    } },
    { w: 7, name: "back", run: function () { f.contentWindow.history.back(); return "Back"; } },
    { w: 2, name: "forward", run: function () { f.contentWindow.history.forward(); return "Forward"; } },
    { w: 7, name: "hash", run: function () { var r = pick(ROUTES); f.contentWindow.location.hash = r; return "go #" + r; } },
    { w: 4, name: "escape", run: function () { fire(doc().activeElement || doc().body, "keydown", { key: "Escape" }); return "Escape"; } },
    { w: 4, name: "resize", run: function () { var w = pick(WIDTHS); f.style.width = w + "px"; return "width " + w; } },
    { w: 3, name: "wait", run: function () { return sleep(1500 + rnd() * 2500).then(function () { return "wait"; }); } },
    { w: 2, name: "hide-show", run: function () {
      // The phone's screen off and on again (visibilitychange with the page still visible here).
      fire(doc(), "visibilitychange");
      return "visibilitychange";
    } },
    { w: 1, name: "reload", run: function () {
      return load(f.contentWindow.location.href).then(function () { return "reload"; });
    } },
    { w: 1, name: "storage-junk", run: function () {
      // Something else wrote junk where the site keeps its things (old version, full storage).
      var key = pick(["gallery-saved", "gallery-pending-hearts", "gallery-account", "gallery-name", "gallery-device", "site-data"]);
      var val = pick(["{", "null", "[]", "\"x\"", "{\"photos\":5}", "{\"photos\":[{\"id\":7}]}", "{\"name\":{}}"]);
      localStorage.setItem(key, val);
      return "storage " + key + " = " + val;
    } },
  ];
  var TOTAL_W = ACTIONS.reduce(function (n, a) { return n + a.w; }, 0);
  function pickAction(sc) {
    // In code scenarios, now and then type the right code (else the Gallery is never reached).
    if (sc.code && chance(0.05)) {
      return { name: "right-code", run: function () {
        var el = doc().querySelector('[data-g="code-input"]');
        if (!el || !visible(el)) return "no code box";
        el.value = RIGHT_CODE;
        fire(el, "input");
        el.form.requestSubmit();
        return "type the right code + Open";
      } };
    }
    var n = rnd() * TOTAL_W;
    for (var i = 0; i < ACTIONS.length; i++) {
      n -= ACTIONS[i].w;
      if (n < 0) return ACTIONS[i];
    }
    return ACTIONS[0];
  }

  /* ---------- what must always hold ---------- */

  var BAD_TEXT = /\bundefined\b|\bNaN\b|\[object \w+\]|\{[a-zA-Z_]+\}|\bnull\b|Invalid Date|Infinity/;

  function checks(sc, typed) {
    var out = [];
    if (errors.length) out = out.concat(errors.splice(0));
    if (xss.length) out = out.concat(xss.splice(0).map(function (x) { return "XSS: " + x; }));
    if (!onSite()) return out;
    var d = doc();
    var w = f.contentWindow;
    // Text shown: only what is visible, minus what the monkey typed itself.
    var shown = d.body.innerText;
    typed.forEach(function (t) { if (t) shown = shown.split(t).join(""); });
    var m = shown.match(BAD_TEXT);
    if (m) {
      var at = shown.indexOf(m[0]);
      out.push("bad text shown: " + JSON.stringify(shown.slice(Math.max(0, at - 40), at + 40)));
    }
    // Wider than the screen (sideways scrolling on a phone).
    var de = d.documentElement;
    if (de.scrollWidth > de.clientWidth + 1) {
      var widest = null;
      Array.prototype.forEach.call(d.querySelectorAll("body *"), function (el) {
        var r = el.getBoundingClientRect();
        if (r.right > de.clientWidth + 1 && r.width > 0 && w.getComputedStyle(el).position !== "fixed" && (!widest || r.right > widest.r)) widest = { el: el, r: r.right };
      });
      out.push("page wider than the screen (" + de.scrollWidth + " > " + de.clientWidth + ")" + (widest ? ": " + describe(widest.el) : ""));
    }
    // One screen at a time (once the site is up).
    var views = Array.prototype.filter.call(d.querySelectorAll("main > .view"), function (v) { return !v.hidden; });
    if (views.length > 1) out.push("several screens shown: " + views.map(function (v) { return v.id; }).join(","));
    // Ids are unique (two copies of something mounted).
    var ids = {};
    Array.prototype.forEach.call(d.querySelectorAll("[id]"), function (el) {
      if (ids[el.id]) out.push("duplicate id #" + el.id);
      ids[el.id] = true;
    });
    var grids = d.querySelectorAll('#gallery-body [data-g="grid"]').length;
    if (grids > 1) out.push(grids + " gallery grids at once");
    // Guests: no admin parts.
    if (!localStorage.getItem("admin-key")) {
      if (d.querySelector('#home-tiles a[href="#stay"], #home-tiles a[href="#documents"]')) out.push("guest sees an admin tile");
      ["view-stay", "view-documents"].forEach(function (id) {
        var v = d.getElementById(id);
        if (v && !v.hidden && v.innerText.trim().length > 0 && d.querySelector("#" + id + " .stay-list li, #" + id + " [data-d]"))
          out.push("guest sees " + id + " content");
      });
    }
    // Gallery code: the Gallery is there only once the right code was accepted.
    if (sc.code && /mock=code/.test(w.location.search) && d.querySelector('#gallery-body [data-g="grid"]') && localStorage.getItem("gallery-code") !== RIGHT_CODE)
      out.push("Gallery shown without the right code (code kept: " + localStorage.getItem("gallery-code") + ")");
    return out;
  }

  /* ---------- run ---------- */

  function clearStorage() {
    for (var i = localStorage.length - 1; i >= 0; i--) {
      var k = localStorage.key(i);
      if (k) localStorage.removeItem(k);
    }
  }

  async function runScenario(sc, seed) {
    seedRng(seed);
    clearStorage();
    if (sc.admin) localStorage.setItem("admin-key", ADMIN_KEY);
    Object.keys(sc.storage || {}).forEach(function (k) { localStorage.setItem(k, sc.storage[k]); });
    errors = [];
    xss = [];
    hooked = null;
    // A new iframe each time: Back must not walk into the last scenario's page.
    if (f) f.remove();
    f = document.createElement("iframe");
    f.style.cssText = "width:390px;height:740px;border:1px solid #999";
    document.body.appendChild(f);
    await load(sc.url);
    await sleep(600);
    var history = [];
    var typed = typedNow = [];
    var found = {};
    for (var step = 1; step <= STEPS; step++) {
      hook();
      var action = pickAction(sc);
      var said;
      try {
        if (!onSite()) {
          said = "back to the site";
          if (chance(0.5)) f.contentWindow.history.back(); else await load(sc.url.split("#")[0]);
        } else {
          said = await action.run();
        }
      } catch (e) {
        said = action.name + " threw in the monkey: " + e;
      }
      history.push(step + ". " + said);
      await sleep(chance(0.3) ? 20 : 120 + rnd() * 400);
      hook();
      var problems = checks(sc, typed);
      problems.forEach(function (p) {
        var key = p.replace(/\d+/g, "#").slice(0, 80);
        if (found[key]) return;
        found[key] = true;
        logLine("FAIL " + sc.name + " (seed " + seed + ", step " + step + ") - " + p);
        logLine("  last steps: " + history.slice(-8).join(" / "));
      });
    }
    // Let things settle, then one last look.
    await sleep(1500);
    checks(sc, typed).forEach(function (p) {
      var key = p.replace(/\d+/g, "#").slice(0, 80);
      if (!found[key]) { found[key] = true; logLine("FAIL " + sc.name + " (seed " + seed + ", at the end) - " + p); }
    });
    var n = Object.keys(found).length;
    if (!n) logLine("PASS " + sc.name + " (seed " + seed + ", " + STEPS + " steps)");
    return n;
  }

  async function main() {
    logLine("monkey seed=" + SEED + " steps=" + STEPS);
    var pass = 0, fail = 0;
    for (var i = 0; i < SCENARIOS.length; i++) {
      var n;
      try {
        n = await runScenario(SCENARIOS[i], SEED + i * 7919);
      } catch (e) {
        logLine("FAIL " + SCENARIOS[i].name + " - the monkey itself broke: " + (e && e.stack || e));
        n = 1;
      }
      if (n) fail++; else pass++;
    }
    clearStorage();
    logLine("RESULT pass=" + pass + " fail=" + fail);
    if (q.get("report") === "0") return;
    fetch("/tests/result", { method: "POST", body: document.getElementById("log").textContent }).catch(function () {});
  }

  window.addEventListener("load", function () { main(); });
})();
