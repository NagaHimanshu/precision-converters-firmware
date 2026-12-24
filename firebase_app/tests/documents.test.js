// The Documents screen (admin only): public/documents.js helpers, then the real site in an
// iframe against the stand-in (tools/mock_docs.py; admin key "246810", seed: 4 documents).
(function () {
  "use strict";

  var D = function () { return self.WeddingDocs; };
  var T = function () { return self.SITE_CONFIG.text.documents; };
  var ADMIN = "246810";
  var KEYS = ["admin-key", "site-data", "site-data-admin", "docs-list", "gallery-name", "gallery-account"];
  function clean() { KEYS.forEach(function (k) { localStorage.removeItem(k); }); }

  function waitFor(fn, what, ms) {
    return new Promise(function (resolve, reject) {
      var start = Date.now();
      (function poll() {
        var v;
        try { v = fn(); } catch (e) { v = null; }
        if (v) return resolve(v);
        if (Date.now() - start > (ms || 6000)) return reject(new Error("timed out waiting for " + what));
        setTimeout(poll, 50);
      })();
    });
  }

  function reset() {
    return fetch("/docs-api", { method: "POST", body: JSON.stringify({ action: "docs_reset" }) });
  }

  // The site in an iframe; admin = start in admin mode (the key saved, as after typing it).
  function withFrame(url, admin, fn) {
    clean();
    if (admin) localStorage.setItem("admin-key", ADMIN);
    var f = document.createElement("iframe");
    f.style.cssText = "width:390px;height:760px";
    return reset().then(function () {
      document.body.appendChild(f);
      f.src = url;
      return fn(f);
    }).then(
      function () { f.remove(); clean(); },
      function (e) { f.remove(); clean(); throw e; }
    );
  }

  var $ = function (f, sel) { return f.contentDocument.querySelector(sel); };
  var $$ = function (f, sel) { return Array.from(f.contentDocument.querySelectorAll(sel)); };
  var names = function (f) { return $$(f, '[data-d="doc"] .doc-name').map(function (n) { return n.textContent; }); };
  var chips = function (f) {
    return $$(f, '[data-d="chip"]').map(function (c) { return c.firstChild.textContent + " " + c.querySelector("small").textContent; });
  };
  var chip = function (f, name) { return $(f, '[data-d="chip"][data-chip="' + name + '"]'); };
  var listed = function (f, n) {
    return waitFor(function () { return $$(f, '[data-d="doc"]').length === n; }, n + " documents");
  };
  var openCard = function (f, id) {
    $(f, '[data-d="doc"][data-id="' + id + '"]').click();
    return waitFor(function () { return $(f, '[data-d="details"]'); }, "details panel");
  };

  // Puts files into a file input as if picked on the phone.
  function pick(f, input, files) {
    var dt = new f.contentWindow.DataTransfer();
    files.forEach(function (x) { dt.items.add(new f.contentWindow.File([x.body], x.name, { type: x.type || "" })); });
    input.files = dt.files;
    input.dispatchEvent(new f.contentWindow.Event("change"));
  }

  /* ---------- helpers ---------- */

  test("docs helpers: categories, counts, filter", function () {
    var docs = [
      { id: "a", categories: ["Bills", "accommodation"] },
      { id: "b", categories: ["Food"] },
      { id: "c", categories: [] },
      { id: "d", categories: ["Decor from Drive"] },
    ];
    eq(D().categoriesFrom("Food, Bills ,, Accommodation", ["X"], docs), ["Food", "Bills", "Accommodation", "Decor from Drive"],
      "Settings first, then extras found on files; capitals don't make a second one");
    eq(D().categoriesFrom("  ", ["Event management", "Food"], []), ["Event management", "Food"], "defaults when blank");
    eq(D().categoriesFrom("", null, null), []);
    var n = D().counts(docs, ["Bills", "Accommodation", "Food", "Event management"]);
    eq(n, { all: 4, none: 1, by: { Bills: 1, Accommodation: 1, Food: 1, "Event management": 0 } });
    eq(D().filter(docs, "").map(function (d) { return d.id; }), ["a", "b", "c", "d"]);
    eq(D().filter(docs, "accommodation").map(function (d) { return d.id; }), ["a"], "capitals don't matter");
    eq(D().filter(docs, D().NONE).map(function (d) { return d.id; }), ["c"]);
  });

  test("docs helpers: size and kind", function () {
    eq(D().sizeText(0), "");
    eq(D().sizeText(300), "1 KB");
    eq(D().sizeText(820 * 1024), "820 KB");
    eq(D().sizeText(2.1 * 1024 * 1024), "2.1 MB");
    eq(D().sizeText(14.4 * 1024 * 1024), "14 MB");
    eq(D().sizeText(20971520), "20 MB");
    eq(D().kindOf("application/pdf", "x"), "pdf");
    eq(D().kindOf("application/octet-stream", "Bill.PDF"), "pdf");
    eq(D().kindOf("image/jpeg", "a.jpg"), "image");
    eq(D().kindOf("image/heic", "a.heic"), "file", "a picture the browser can't show is downloaded");
    eq(D().kindOf("application/msword", "a.doc"), "file");
    eq(Array.from(D().base64ToBytes("SGk=")), [72, 105]);
  });

  /* ---------- the screen ---------- */

  test("documents: guests see no tile and #documents goes home", function () {
    return withFrame("/index.html#documents", false, function (f) {
      return waitFor(function () { return $$(f, "#home-tiles .tile").length; }, "home").then(function () {
        ok(!$(f, '#home-tiles a[href="#documents"]'), "no Documents tile");
        ok($(f, "#view-documents").hidden, "the screen stays shut");
        ok(!$(f, "#view-home").hidden, "sent home");
        eq($(f, "#documents-body").children.length, 0, "nothing drawn");
        eq(localStorage.getItem("docs-list"), null);
      });
    });
  }, { timeoutMs: 10000 });

  test("documents: admin sees tile, list, chips filter", function () {
    return withFrame("/index.html?sheet=stayon", true, function (f) {
      return waitFor(function () { return $(f, '#home-tiles a[href="#documents"]'); }, "Documents tile").then(function (tile) {
        eq(tile.textContent, "Documents");
        tile.click();
        return listed(f, 4);
      }).then(function () {
        eq(names(f), ["Hotel booking - Townhall.pdf", "Lunch menu.jpg", "Decorator quote.docx", "Caterer advance receipt.pdf"],
          "newest first");
        eq(chips(f), ["All 4", "Bills 2", "Food 2", "Decor 0", "Accommodation 1", "No category 1"],
          "the Settings tab's order, then categories found on files");
        ok(/PDF/.test($(f, '[data-d="doc"] .doc-kind').textContent), "a PDF is marked PDF");
        ok(/By Naga/.test($(f, '[data-d="doc"] .doc-meta').textContent), "who added it");
        chip(f, "Food").click();
        eq(names(f), ["Lunch menu.jpg", "Caterer advance receipt.pdf"]);
        eq(chip(f, "Food").getAttribute("aria-pressed"), "true");
        eq($(f, '[data-d="count"]').textContent, "2 documents");
        ok(!/null|undefined/.test($(f, "#documents-body").textContent), "no stray null / undefined words");
        chip(f, "none").click();
        eq(names(f), ["Decorator quote.docx"]);
        eq($(f, '[data-d="count"]').textContent, "1 document");
        chip(f, "Decor").click();
        eq($(f, '[data-d="empty"]').textContent, T().emptyFilter);
        chip(f, "").click();
        eq(names(f).length, 4);
        ok(JSON.parse(localStorage.getItem("docs-list")).docs.length === 4, "saved on the admin's phone");
      });
    });
  }, { timeoutMs: 12000 });

  test("documents: upload with two categories shows in both", function () {
    return withFrame("/index.html#documents", true, function (f) {
      var panel;
      return listed(f, 4).then(function () {
        eq(chips(f), ["All 4", "Event management 0", "Food 2", "Bills 2", "Accommodation 1", "No category 1"],
          "no doc_categories in Settings: the defaults");
        $(f, '[data-d="add"]').click();
        return waitFor(function () { return $(f, '[data-d="upload"]'); }, "upload panel");
      }).then(function (p) {
        panel = p;
        ok(panel.querySelector('input[type=file][multiple]'), "several files at once");
        ok(panel.querySelector('input[type=file][capture]'), "camera");
        ok(!panel.querySelector('input[type=file][multiple]').hasAttribute("accept"), "any kind of file");
        ok($(f, "#doc-name"), "no name on this phone yet: asked");
        eq($(f, '[data-d="send"]').disabled, true, "nothing chosen yet");
        pick(f, panel.querySelector('input[type=file][multiple]'), [{ name: "Tent bill.pdf", type: "application/pdf", body: "%PDF-1 tent" }]);
        eq($$(f, '[data-d="pick"]').length, 1);
        panel.querySelectorAll('[data-d="cats"] input').forEach(function (i) {
          if (i.value === "Bills" || i.value === "Event management") i.click();
        });
        $(f, "#doc-name").value = " Tester ";
        $(f, '[data-d="send"]').click();
        return waitFor(function () { return $(f, '[data-d="pick"][data-state="done"]'); }, "uploaded");
      }).then(function () {
        eq(localStorage.getItem("gallery-name"), "Tester", "the name is remembered (the Gallery uses it too)");
        ok(/Added by Tester/.test(panel.textContent), "then shown instead of the box");
        eq($(f, '[data-d="send"]').textContent, T().allDone);
        eq(names(f)[0], "Tent bill.pdf", "on top of the list at once");
        eq(chips(f), ["All 5", "Event management 1", "Food 2", "Bills 3", "Accommodation 1", "No category 1"]);
        chip(f, "Event management").click();
        eq(names(f), ["Tent bill.pdf"]);
        chip(f, "Bills").click();
        ok(names(f).indexOf("Tent bill.pdf") === 0, "in both");
        ok(/Event management/.test($(f, '[data-d="doc"] .doc-tags').textContent), "tags on the card");
        $(f, '[data-d="send"]').click();
        ok(!$(f, '[data-d="upload"]'), "Done closes the panel");
        return fetch("/docs-api", { method: "POST", body: JSON.stringify({ action: "docs_list", admin: ADMIN }) }).then(function (r) { return r.json(); });
      }).then(function (body) {
        var d = body.docs[0];
        eq([d.name, d.by, d.categories, d.size], ["Tent bill.pdf", "Tester", ["Event management", "Bills"], 11], "what the backend got");
      });
    });
  }, { timeoutMs: 12000 });

  test("documents: edit categories, view, download and delete", function () {
    return withFrame("/index.html#documents", true, function (f) {
      var sheet;
      return listed(f, 4).then(function () {
        return openCard(f, "doc-menu");
      }).then(function (s) {
        sheet = s;
        ok($(f, '[data-d="view"]'), "a picture can be viewed");
        var save = $(f, '[data-d="save-cats"]');
        eq(save.disabled, true, "nothing changed yet");
        sheet.querySelectorAll('[data-d="cats"] input').forEach(function (i) {
          if (i.value === "Food" || i.value === "Accommodation") i.click();
        });
        eq(save.disabled, false);
        save.click();
        return waitFor(function () { return chips(f).indexOf("Food 1") >= 0; }, "list updated");
      }).then(function () {
        eq(chips(f), ["All 4", "Event management 0", "Food 1", "Bills 2", "Accommodation 2", "No category 1"]);
        ok(/Categories saved/.test($(f, ".doc-toast").textContent));
        $(f, '[data-d="view"]').click();
        return waitFor(function () { var img = $(f, '[data-d="viewer"] img'); return img && img.complete && img.naturalWidth > 0 && img; }, "picture shown");
      }).then(function (img) {
        ok(/^blob:/.test(img.src), "from the app's own copy, never a link to Drive");
        $(f, '[data-d="viewer"] .doc-close').click();
        ok(!$(f, '[data-d="viewer"]'), "closed");
        $(f, '[data-d="download"]').click();
        return waitFor(function () { return /Saved to Downloads/.test($(f, ".doc-toast").textContent) && !$(f, ".doc-toast").hidden; }, "saved");
      }).then(function () {
        $(f, '[data-d="delete"]').click();
        ok(/Delete “Lunch menu.jpg”\?/.test($(f, '[data-d="confirm"]').textContent), "asks first");
        $(f, '[data-d="delete-yes"]').click();
        return listed(f, 3);
      }).then(function () {
        ok(!$(f, '[data-d="details"]'), "panel closed");
        ok(names(f).indexOf("Lunch menu.jpg") < 0, "gone");
        eq(JSON.parse(localStorage.getItem("docs-list")).docs.length, 3, "and from the saved list");
      });
    });
  }, { timeoutMs: 14000 });

  test("documents: too large and too many", function () {
    return withFrame("/index.html?docsmax=10#documents", true, function (f) {
      var input;
      return listed(f, 4).then(function () {
        $(f, '[data-d="add"]').click();
        input = $(f, '[data-d="upload"] input[type=file][multiple]');
        pick(f, input, [{ name: "big.pdf", body: "12345678901" }, { name: "ok.pdf", body: "123" }]);
        var states = $$(f, '[data-d="pick"]').map(function (p) { return p.dataset.state; });
        eq(states, ["big", "ready"]);
        ok(/Too large/.test($$(f, '[data-d="pick"]')[0].textContent), "said before sending");
        $$(f, ".doc-pick-x")[1].click();
        eq($(f, '[data-d="send"]').disabled, true, "only a too-large file: nothing to send");
        var many = [];
        for (var i = 0; i < 12; i++) many.push({ name: "f" + i + ".txt", body: "x" });
        pick(f, input, many);
        eq($$(f, '[data-d="pick"]').length, 10, "at most maxFilesPerUpload");
        ok(/Only 10 files at a time/.test($(f, '[data-d="upload"] .doc-note').textContent));
      });
    });
  }, { timeoutMs: 10000 });

  test("documents: a failed upload can be tried again", function () {
    return withFrame("/index.html?docs=small#documents", true, function (f) {
      return listed(f, 4).then(function () {
        $(f, '[data-d="add"]').click();
        pick(f, $(f, '[data-d="upload"] input[type=file][multiple]'), [{ name: "huge.pdf", body: "x".repeat(1500) }]);
        $(f, '[data-d="send"]').click();
        return waitFor(function () { return $(f, '[data-d="pick"][data-state="failed"]'); }, "refused by the backend");
      }).then(function (row) {
        ok(/too large/i.test(row.textContent), row.textContent);
        eq($(f, '[data-d="send"]').textContent, T().retry);
        eq(names(f).length, 4, "nothing added");
      });
    });
  }, { timeoutMs: 10000 });

  test("documents: a list on its way doesn't undo a delete", function () {
    // slowlist: the list is read at once but answers 3 s later (out of date by then).
    return withFrame("/index.html?docs=slowlist#documents", true, function (f) {
      localStorage.setItem("docs-list", JSON.stringify({ docs: [
        { id: "doc-menu", name: "Lunch menu.jpg", mime: "image/jpeg", size: 9, at: 2, by: "", categories: ["Food"] },
        { id: "doc-hotel", name: "Hotel booking - Townhall.pdf", mime: "application/pdf", size: 9, at: 1, by: "", categories: [] },
      ] }));
      return listed(f, 2).then(function () {
        return openCard(f, "doc-menu");
      }).then(function () {
        $(f, '[data-d="delete"]').click();
        $(f, '[data-d="delete-yes"]').click();
        return waitFor(function () { return names(f).indexOf("Lunch menu.jpg") < 0; }, "deleted here");
      }).then(function () {
        return waitFor(function () { return names(f).length === 3; }, "the fresh list (asked again after the delete)", 12000);
      }).then(function () {
        ok(names(f).indexOf("Lunch menu.jpg") < 0, "the out-of-date list didn't bring it back");
      });
    });
  }, { timeoutMs: 16000 });

  test("documents: a picture fetched after its panel closed doesn't pop up", function () {
    return withFrame("/index.html?docs=slow#documents", true, function (f) {
      return listed(f, 4).then(function () {
        return openCard(f, "doc-menu");
      }).then(function () {
        $(f, '[data-d="view"]').click();
        $(f, '[data-d="details"] .doc-close').click();
        return new Promise(function (r) { setTimeout(r, 4000); });
      }).then(function () {
        ok(!$(f, '[data-d="viewer"]'), "no picture over the screen");
        ok($(f, ".doc-toast").hidden, "no toast either");
      });
    });
  }, { timeoutMs: 16000 });

  test("documents: a Google name can't be changed here; pickers wait while sending", function () {
    return withFrame("/index.html?docs=slow#documents", true, function (f) {
      localStorage.setItem("gallery-account", JSON.stringify({ name: "Google Naga" }));
      return listed(f, 4).then(function () {
        $(f, '[data-d="add"]').click();
        var panel = $(f, '[data-d="upload"]');
        ok(/Added by Google Naga/.test(panel.textContent), "the Google name");
        ok(!panel.querySelector(".doc-added-by .doc-link"), "no Change");
        ok(!$(f, "#doc-name"), "no name box");
        pick(f, panel.querySelector('input[type=file][multiple]'), [{ name: "a.pdf", body: "%PDF" }]);
        $(f, '[data-d="send"]').click();
        var pickers = panel.querySelectorAll(".doc-pickers .btn");
        ok(pickers[0].disabled && pickers[1].disabled, "Choose files / Take photo off while sending");
        return waitFor(function () { return $(f, '[data-d="pick"][data-state="done"]'); }, "sent", 8000);
      }).then(function () {
        var pickers = $(f, '[data-d="upload"]').querySelectorAll(".doc-pickers .btn");
        ok(!pickers[0].disabled && !pickers[1].disabled, "on again");
        eq(localStorage.getItem("gallery-name"), null, "the Gallery's typed name untouched");
      });
    });
  }, { timeoutMs: 16000 });

  test("documents: refused admin key ends admin mode", function () {
    return withFrame("/index.html?docs=refuse#documents", true, function (f) {
      return waitFor(function () { return !$(f, "#view-home").hidden && localStorage.getItem("admin-key") === null; }, "admin mode ended").then(function () {
        ok(!$(f, '#home-tiles a[href="#documents"]'), "no Documents tile");
        eq(localStorage.getItem("docs-list"), null);
        ok(/admin key was changed/.test($(f, "#status").textContent), "says why");
      });
    });
  }, { timeoutMs: 10000 });

  test("documents: Exit removes the saved list", function () {
    return withFrame("/index.html#documents", true, function (f) {
      return listed(f, 4).then(function () {
        ok(localStorage.getItem("docs-list"), "saved while in admin mode");
        f.contentWindow.location.hash = "";
        return waitFor(function () { return $(f, "#admin-bar") && !$(f, "#admin-bar").hidden; }, "admin bar");
      }).then(function () {
        $(f, ".admin-exit").click();
        eq(localStorage.getItem("docs-list"), null, "gone at once");
        ok(!$(f, '#home-tiles a[href="#documents"]'), "no tile");
        eq($(f, "#documents-body").children.length, 0, "screen emptied");
      });
    });
  }, { timeoutMs: 10000 });

  test("documents: docs_off shows not set up", function () {
    return withFrame("/index.html?docs=off#documents", true, function (f) {
      return waitFor(function () { return $(f, '[data-d="off"]'); }, "not set up card").then(function (card) {
        ok(card.textContent.indexOf(T().offTitle) >= 0);
        ok(!$(f, '[data-d="add"]'), "no Add button");
      });
    });
  }, { timeoutMs: 10000 });

  test("documents: the backend down shows try again", function () {
    return withFrame("/index.html?docs=down#documents", true, function (f) {
      return waitFor(function () { return $(f, '[data-d="error"]'); }, "error").then(function (box) {
        ok(box.textContent.indexOf(T().errors.unavailable) >= 0, box.textContent);
        ok(box.querySelector("button"), "Try again");
      });
    });
  }, { timeoutMs: 10000 });
})();
