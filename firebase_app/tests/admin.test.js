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
