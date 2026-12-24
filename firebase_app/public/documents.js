/* The Documents screen (admin only): files kept in the wedding account's Drive folder.

   Everything goes through the Apps Script with the admin key (docs_list, docs_upload,
   docs_get, docs_update, docs_delete; see apps-script/Code.gs handleDocs): no file is ever
   shared by a link. Contains no wording: all text comes from site-config.js
   (text.documents), the categories from the Sheet's Settings tab (doc_categories).

   self.WeddingDocs = the pure helpers (tested in tests/documents.test.js) and
   mount(box, ctx), which app.js calls once admin mode is on. */
(function () {
  "use strict";

  const NONE = "\u0000none";        // the "No category" chip
  const SAVED_KEY = "docs-list";    // the list, saved on the admin's phone (removed on Exit)
  const KB = 1024;
  const MB = 1024 * 1024;
  // Pictures every phone browser can show in the app (others are downloaded).
  const VIEWABLE = /^image\/(jpeg|png|gif|webp|avif|bmp)$/i;

  /* ---------- pure helpers ---------- */

  function splitList(text) {
    return String(text == null ? "" : text).split(",").map((s) => s.trim()).filter(Boolean);
  }

  function same(a, b) {
    return String(a).toLowerCase() === String(b).toLowerCase();
  }

  // The categories to offer: the Settings tab's list (or the defaults when it is blank),
  // then any others found on the documents, each once (capitals don't matter).
  function categoriesFrom(settingText, defaults, docs) {
    const out = [];
    const add = (c) => { if (c && !out.some((x) => same(x, c))) out.push(c); };
    (String(settingText || "").trim() ? splitList(settingText) : (defaults || [])).forEach(add);
    (docs || []).forEach((d) => (d.categories || []).forEach(add));
    return out;
  }

  function hasCategory(doc, cat) {
    return (doc.categories || []).some((c) => same(c, cat));
  }

  // { all, none, by: { category: count } } for the filter chips.
  function counts(docs, cats) {
    const by = {};
    (cats || []).forEach((c) => { by[c] = (docs || []).filter((d) => hasCategory(d, c)).length; });
    return { all: (docs || []).length, none: (docs || []).filter((d) => !(d.categories || []).length).length, by };
  }

  // The documents a chip shows: "" = all, NONE = those without a category.
  function filter(docs, chip) {
    if (!chip) return (docs || []).slice();
    if (chip === NONE) return (docs || []).filter((d) => !(d.categories || []).length);
    return (docs || []).filter((d) => hasCategory(d, chip));
  }

  // "820 KB", "2.1 MB", "14 MB"; "" when not known (0).
  function sizeText(bytes) {
    const n = Number(bytes) || 0;
    if (n <= 0) return "";
    if (n < MB) return Math.max(1, Math.round(n / KB)) + " KB";
    const mb = n / MB;
    return (mb < 10 ? mb.toFixed(1) : String(Math.round(mb))) + " MB";
  }

  // "pdf", "image" (one the app can show) or "file".
  function kindOf(mime, name) {
    if (/^application\/pdf$/i.test(mime || "") || /\.pdf$/i.test(name || "")) return "pdf";
    if (VIEWABLE.test(mime || "")) return "image";
    return "file";
  }

  function base64ToBytes(text) {
    const bin = atob(text);
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  }

  // A file's contents as base64 (without the data: prefix).
  function readBase64(file) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => {
        const s = String(reader.result || "");
        resolve(s.slice(s.indexOf(",") + 1));
      };
      reader.onerror = () => reject(reader.error || new Error("could not read the file"));
      reader.readAsDataURL(file);
    });
  }

  function codeError(code) {
    const err = new Error("Documents: " + code);
    err.code = code;
    return err;
  }

  /* ---------- the screen ---------- */

  // ctx: { cfg (SITE_CONFIG), text (text.documents), h, icon, fill, locale,
  //        adminKey(), onRefused(code), categoriesText(), name(), setName(s),
  //        storageGet, storageSet, storageRemove }
  function mount(box, ctx) {
    const C = ctx.cfg.documents;
    const T = ctx.text;
    const { h, icon, fill } = ctx;
    const maxText = sizeText(C.maxUploadBytes);
    let docs = loadSaved();
    let chip = "";
    let loading = false;
    let error = "";          // why the list couldn't be refreshed ("" = fine)
    let off = false;         // docs_off: no folder set in Config.gs
    let destroyed = false;
    let listRun = 0;
    let changes = 0;         // changes made here (upload, categories, delete): a list asked for before one is stale
    let overlay = null;      // the open panel (one at a time)
    let viewer = null;       // the full-screen picture
    let toastTimer = 0;
    const toast = h("div", { class: "doc-toast", role: "status", hidden: "" });
    document.body.append(toast);

    function loadSaved() {
      try {
        const saved = JSON.parse(ctx.storageGet(SAVED_KEY) || "null");
        return saved && Array.isArray(saved.docs) ? saved.docs : null;
      } catch (e) {
        return null;
      }
    }

    function save() {
      if (docs) ctx.storageSet(SAVED_KEY, JSON.stringify({ savedAt: Date.now(), docs }));
    }

    function message(code) {
      return fill(T.errors[code] || T.errors.unavailable, { max: maxText });
    }

    function showToast(text) {
      toast.textContent = text;
      toast.hidden = false;
      clearTimeout(toastTimer);
      toastTimer = setTimeout(() => { toast.hidden = true; }, C.toastMs);
    }

    // One request to the Apps Script with the admin key. Resolves its answer ({ ok: true, ... })
    // or throws an Error with .code (the backend's code, "offline" or "unavailable").
    // A refused admin key ends admin mode (app.js) and nothing more happens here.
    async function call(body, timeoutMs) {
      if (navigator.onLine === false) throw codeError("offline");
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), timeoutMs);
      let out;
      try {
        const res = await fetch(C.endpoint, {
          method: "POST",
          headers: { "Content-Type": "text/plain;charset=utf-8" },
          body: JSON.stringify(Object.assign({ admin: ctx.adminKey() }, body)),
          signal: controller.signal,
        });
        if (!res.ok) throw codeError("unavailable");
        out = JSON.parse(await res.text());
      } catch (err) {
        if (err.code) throw err;
        throw codeError(navigator.onLine === false ? "offline" : "unavailable");
      } finally {
        clearTimeout(timer);
      }
      if (destroyed) throw codeError("gone");
      if (!out || out.ok !== true) {
        const code = out && typeof out.code === "string" ? out.code : "unavailable";
        if (code === "admin") {
          destroyed = true;
          setTimeout(() => ctx.onRefused("admin"));
        }
        throw codeError(code);
      }
      return out;
    }

    /* ----- the list ----- */

    function refresh() {
      if (loading || destroyed) return;
      const run = ++listRun;
      const changesBefore = changes;
      let stale = false;
      loading = true;
      error = "";
      render();
      call({ action: "docs_list" }, C.requestTimeoutMs).then((out) => {
        if (run !== listRun || destroyed) return;
        // Read before a change made here meanwhile: it would bring that change back undone.
        if (changes !== changesBefore) return (stale = true);
        docs = Array.isArray(out.docs) ? out.docs : [];
        off = false;
        save();
      }, (err) => {
        if (run !== listRun || destroyed) return;
        if (err.code === "docs_off") off = true;
        else error = message(err.code);
      }).then(() => {
        if (run !== listRun || destroyed) return;
        loading = false;
        if (stale) refresh();
        else render();
      });
    }

    // A change made here: the list is patched at once, and a list answer already on its way is not used.
    function changed() {
      changes++;
      save();
    }

    function categories() {
      return categoriesFrom(ctx.categoriesText(), C.categories, docs);
    }

    function whenText(ms) {
      if (!(ms > 0)) return "";
      const d = new Date(ms);
      const fmt = (opts) => {
        try { return new Intl.DateTimeFormat(ctx.locale, opts).format(d); } catch (e) { return d.toLocaleString(); }
      };
      const time = fmt({ hour: "numeric", minute: "2-digit" });
      const now = new Date();
      const day = (x) => x.toDateString();
      if (day(d) === day(now)) return fill(T.today, { time });
      if (day(d) === day(new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1))) return fill(T.yesterday, { time });
      return fill(T.dayTime, { date: fmt({ day: "numeric", month: "short" }), time });
    }

    function metaText(doc) {
      return [doc.by ? fill(T.by, { name: doc.by }) : "", whenText(doc.at), sizeText(doc.size)].filter(Boolean).join(" · ");
    }

    function kindIcon(doc) {
      const kind = kindOf(doc.mime, doc.name);
      return h("span", { class: "doc-kind doc-kind-" + kind, role: "img", "aria-label": T.kinds[kind] },
        icon(kind === "image" ? "image" : "documents"), kind === "pdf" ? h("small", { "aria-hidden": "true" }, "PDF") : null);
    }

    function tags(doc) {
      const list = doc.categories || [];
      return h("span", { class: "doc-tags" },
        list.length ? list.map((c) => h("span", { class: "doc-tag" }, c)) : h("span", { class: "doc-tag is-none" }, T.none));
    }

    function render() {
      if (destroyed) return;
      const add = h("button", { class: "btn doc-add", type: "button", "data-d": "add", onclick: openUpload },
        icon("plus"), T.add);
      if (off) {
        return box.replaceChildren(h("div", { class: "coming-soon", "data-d": "off" }, icon("documents"),
          h("h3", null, T.offTitle), h("p", null, T.offBody),
          h("button", { class: "btn", type: "button", onclick: refresh }, T.tryAgain)));
      }
      if (!docs) {
        if (loading) {
          const bar = () => h("span", { "aria-hidden": "true" });
          return box.replaceChildren(h("div", { class: "loading-bars", role: "status", "aria-label": T.loading, "data-d": "loading" },
            bar(), bar(), bar()));
        }
        return box.replaceChildren(h("div", { class: "doc-error", "data-d": "error" },
          h("p", null, error || message("unavailable")),
          h("button", { class: "btn", type: "button", onclick: refresh }, T.tryAgain)));
      }
      const cats = categories();
      const n = counts(docs, cats);
      if (chip && chip !== NONE && !cats.some((c) => c === chip)) chip = "";
      if (chip === NONE && !n.none) chip = "";
      const chipButton = (value, label, count) => h("button", {
        class: "doc-chip" + (chip === value ? " is-on" : "") + (count ? "" : " is-empty"),
        type: "button", "aria-pressed": String(chip === value), "data-d": "chip", "data-chip": value === NONE ? "none" : value,
        onclick: () => { chip = value; render(); },
      }, label, h("small", null, String(count)));
      const shown = filter(docs, chip);
      // (replaceChildren would write a null as the word "null": leave the gaps out.)
      box.replaceChildren(...[
        add,
        error ? h("p", { class: "doc-error-line", role: "alert", "data-d": "error" }, error, " ",
          h("button", { class: "doc-link", type: "button", onclick: refresh }, T.tryAgain)) : null,
        h("div", { class: "doc-chips", role: "group", "aria-label": T.categories },
          chipButton("", T.all, n.all),
          cats.map((c) => chipButton(c, c, n.by[c])),
          n.none ? chipButton(NONE, T.none, n.none) : null),
        h("p", { class: "doc-count", "aria-live": "polite", "data-d": "count" },
          shown.length === 1 ? T.countOne : fill(T.count, { count: shown.length })),
        shown.length
          ? h("ul", { class: "doc-list", "data-d": "list" }, shown.map((doc) => h("li", null,
            h("button", { class: "doc-card", type: "button", "data-d": "doc", "data-id": doc.id, onclick: () => openDetails(doc) },
              kindIcon(doc),
              h("span", { class: "doc-main" },
                h("span", { class: "doc-name" }, doc.name),
                tags(doc),
                h("span", { class: "doc-meta" }, metaText(doc)))))))
          : h("p", { class: "message", "data-d": "empty" }, docs.length ? T.emptyFilter : T.empty),
      ].filter(Boolean));
    }

    /* ----- panels ----- */

    function closePanel() {
      if (overlay) overlay.remove();
      overlay = null;
      document.removeEventListener("keydown", onKey);
    }

    function onKey(event) {
      if (event.key !== "Escape") return;
      if (viewer) closeViewer();
      else closePanel();
    }

    function openPanel(title, kids, dataName) {
      closePanel();
      const close = h("button", { class: "doc-close", type: "button", "aria-label": T.close, onclick: closePanel }, "×");
      const sheet = h("div", { class: "doc-sheet", "data-d": dataName }, h("div", { class: "doc-sheet-head" }, title, close), kids);
      overlay = h("div", { class: "doc-overlay", role: "dialog", "aria-modal": "true",
        onclick: (event) => { if (event.target === overlay) closePanel(); } }, sheet);
      document.body.append(overlay);
      document.addEventListener("keydown", onKey);
      close.focus();
      return sheet;
    }

    function categoryBoxes(selected, onChange) {
      const cats = categories();
      selected.forEach((c) => { if (!cats.some((x) => same(x, c))) cats.push(c); });
      return h("fieldset", { class: "doc-cats", "data-d": "cats" },
        h("legend", null, T.categories),
        cats.map((c) => {
          const input = h("input", { type: "checkbox", value: c, onchange: onChange });
          input.checked = selected.some((x) => same(x, c));
          return h("label", { class: "doc-cat" }, input, h("span", null, c));
        }));
    }

    function ticked(fieldset) {
      return Array.from(fieldset.querySelectorAll("input:checked"), (i) => i.value);
    }

    /* ----- upload ----- */

    function openUpload() {
      const items = [];   // { file, state: ready | big | waiting | sending | done | failed, note }
      let running = false;
      const list = h("ul", { class: "doc-picked", "data-d": "picked" });
      const note = h("p", { class: "doc-note", role: "status" });
      const cats = categoryBoxes([], () => {});
      const hint = h("p", { class: "doc-hint" }, T.categoriesHint);
      const nameBox = h("div", { class: "doc-name-box" });
      const send = h("button", { class: "btn doc-send", type: "button", "data-d": "send", onclick: start });
      let nameInput = null;

      function showName(editing) {
        const name = ctx.name();
        if (name && (!editing || ctx.nameIsGoogle())) {
          nameInput = null;
          // The Google account's name (signed in in the Gallery) can't be changed here.
          return nameBox.replaceChildren(h("p", { class: "doc-added-by" }, fill(T.addedBy, { name }), " ",
            ctx.nameIsGoogle() ? null : h("button", { class: "doc-link", type: "button", onclick: () => showName(true) }, T.changeName)));
        }
        nameInput = h("input", { id: "doc-name", type: "text", autocomplete: "name",
          maxlength: String(ctx.cfg.gallery.nameMaxLength), value: name || "" });
        nameBox.replaceChildren(h("label", { for: "doc-name" }, T.nameLabel), nameInput, h("p", { class: "doc-hint" }, T.nameHint));
      }

      function picker(label, extra) {
        const input = h("input", Object.assign({ type: "file", class: "doc-file-input", tabindex: "-1", "aria-hidden": "true" }, extra));
        input.addEventListener("change", () => {
          take(Array.from(input.files || []));
          input.value = "";
        });
        return { input, button: h("button", { class: "btn btn-outline", type: "button", onclick: () => input.click() }, label) };
      }

      function take(files) {
        if (running) return;
        const room = C.maxFilesPerUpload - items.filter((i) => i.state !== "done").length;
        note.textContent = files.length > room ? fill(T.tooMany, { max: C.maxFilesPerUpload }) : "";
        files.slice(0, Math.max(0, room)).forEach((file) => {
          items.push({ file, state: file.size > C.maxUploadBytes ? "big" : "ready", note: "" });
        });
        draw();
      }

      function draw() {
        list.replaceChildren(...items.map((item, i) => {
          const state = item.state === "big" ? fill(T.tooLarge, { max: maxText }) :
            item.state === "waiting" ? T.waiting : item.state === "sending" ? T.uploading :
            item.state === "done" ? T.uploaded : item.state === "failed" ? T.uploadFailed + (item.note ? ": " + item.note : "") : "";
          return h("li", { class: "doc-pick is-" + item.state, "data-d": "pick", "data-state": item.state },
            h("span", { class: "doc-pick-name" }, item.file.name || "—"),
            h("span", { class: "doc-pick-meta" }, [sizeText(item.file.size), state].filter(Boolean).join(" · ")),
            !running && item.state !== "done" ? h("button", { class: "doc-pick-x", type: "button", "aria-label": T.remove,
              onclick: () => { items.splice(i, 1); draw(); } }, "×") : null);
        }));
        const todo = items.filter((i) => i.state === "ready" || i.state === "failed").length;
        const finished = items.length > 0 && items.every((i) => i.state === "done" || i.state === "big") && items.some((i) => i.state === "done");
        send.disabled = running || (!todo && !finished);
        choose.button.disabled = camera.button.disabled = running;   // files picked now would be lost
        send.textContent = finished && !todo ? T.allDone :
          items.some((i) => i.state === "failed") && !running ? T.retry :
          todo > 1 ? fill(T.uploadMany, { count: todo }) : T.upload;
      }

      async function start() {
        const todo = items.filter((i) => i.state === "ready" || i.state === "failed");
        if (!todo.length) {
          if (items.some((i) => i.state === "done")) closePanel();
          return;
        }
        if (nameInput) {
          const typed = nameInput.value.trim();
          if (typed) ctx.setName(typed);
          showName(false);
        }
        const chosen = ticked(cats);
        const by = ctx.name();
        running = true;
        todo.forEach((i) => { i.state = "waiting"; i.note = ""; });
        draw();
        for (const item of todo) {
          if (destroyed) return;
          item.state = "sending";
          draw();
          try {
            const data = await readBase64(item.file);
            const out = await call({ action: "docs_upload", name: item.file.name, mime: item.file.type,
              data, categories: chosen, by }, C.uploadTimeoutMs);
            item.state = "done";
            if (out.doc && docs) docs = [out.doc].concat(docs.filter((d) => d.id !== out.doc.id));
            changed();
          } catch (err) {
            if (destroyed || err.code === "admin") return;
            item.state = "failed";
            item.note = message(err.code);
          }
          draw();
          render();
        }
        running = false;
        draw();
        // Uploads made while the list was still unknown, or one that failed (a timed-out one
        // may still have reached Drive): ask for the list now.
        if (!docs || todo.some((i) => i.state === "failed")) refresh();
      }

      const choose = picker(T.chooseFiles, { multiple: "" });
      const camera = picker(T.takePhoto, { accept: "image/*", capture: "environment" });
      showName(false);
      openPanel(h("h3", null, T.panelTitle), [
        h("div", { class: "doc-pickers" }, choose.button, camera.button, choose.input, camera.input),
        note, list, cats, hint, nameBox, send,
      ], "upload");
      draw();
    }

    /* ----- one document ----- */

    function canShareKind(doc) {
      try {
        return typeof navigator.share === "function" && typeof navigator.canShare === "function" &&
          navigator.canShare({ files: [new File([new Uint8Array(1)], doc.name || "file", { type: doc.mime || "" })] });
      } catch (e) {
        return false;
      }
    }

    function openDetails(doc) {
      let file = null;          // the File, once fetched (kept while the panel is open)
      let fetching = null;      // its Promise
      const status = h("p", { class: "doc-status", role: "status", "data-d": "status" });
      const saveCats = h("button", { class: "btn btn-outline doc-save-cats", type: "button", "data-d": "save-cats", disabled: "",
        onclick: storeCategories }, T.saveCategories);
      const cats = categoryBoxes(doc.categories || [], () => {
        const now = ticked(cats).map((c) => c.toLowerCase()).sort().join("\n");
        const was = (doc.categories || []).map((c) => c.toLowerCase()).sort().join("\n");
        saveCats.disabled = now === was;
      });
      const kind = kindOf(doc.mime, doc.name);
      const view = kind === "image" ? h("button", { class: "btn", type: "button", "data-d": "view", onclick: viewIt }, icon("eye"), T.view) : null;
      const download = h("button", { class: "btn" + (view ? " btn-outline" : ""), type: "button", "data-d": "download", onclick: downloadIt },
        icon("download"), T.download);
      const share = canShareKind(doc) ? h("button", { class: "btn btn-outline", type: "button", "data-d": "share", onclick: shareIt },
        icon("share"), T.share) : null;
      const del = h("button", { class: "doc-delete", type: "button", "data-d": "delete", onclick: askDelete }, icon("trash"), T.delete);
      const actions = h("div", { class: "doc-actions" }, view, download, share);
      openPanel(h("div", { class: "doc-title" }, kindIcon(doc), h("h3", null, doc.name)), [
        h("p", { class: "doc-meta" }, metaText(doc)),
        actions, status, cats, saveCats, del,
      ], "details");
      const mine = overlay;
      // A file that arrives after this panel was closed (×, Back, another panel) does nothing.
      const open = () => !destroyed && overlay === mine;

      function busy(on) {
        [view, download, share, del, saveCats].forEach((b) => { if (b) b.classList.toggle("is-busy", on); });
      }

      function getFile() {
        if (file) return Promise.resolve(file);
        if (!fetching) {
          status.textContent = T.getting;
          busy(true);
          fetching = call({ action: "docs_get", id: doc.id }, C.downloadTimeoutMs).then((out) => {
            file = new File([base64ToBytes(out.data)], out.name || doc.name, { type: out.mime || doc.mime || "" });
            status.textContent = "";
            return file;
          }).catch((err) => {
            fetching = null;
            if (err.code !== "admin" && err.code !== "gone") status.textContent = message(err.code);
            throw err;
          }).finally(() => busy(false));
        }
        return fetching;
      }

      function viewIt() {
        getFile().then((f) => { if (open()) openViewer(f); }, () => {});
      }

      function downloadIt() {
        getFile().then((f) => {
          if (!open()) return;
          const url = URL.createObjectURL(f);
          const a = h("a", { href: url, download: f.name, hidden: "" });
          document.body.append(a);
          a.click();
          a.remove();
          setTimeout(() => URL.revokeObjectURL(url), 60000);
          showToast(T.saved);
        }, () => {});
      }

      // The phone's share sheet needs a recent tap: after a slow download it may refuse,
      // and the button then asks for one more tap (the file is ready by then).
      function shareIt() {
        const wasReady = !!file;
        getFile().then((f) => (open() ? navigator.share({ files: [f], title: f.name }) : null)).then(() => {
          share.replaceChildren(icon("share"), T.share);
        }, (err) => {
          if (!err || err.code) return;   // a download problem: already said in the status line
          if (err.name === "AbortError") return;   // closed the share sheet
          if (err.name === "NotAllowedError" && !wasReady) share.replaceChildren(icon("share"), T.shareAgain);
          else status.textContent = message("unavailable");
        });
      }

      function storeCategories() {
        const chosen = ticked(cats);
        saveCats.disabled = true;
        call({ action: "docs_update", id: doc.id, categories: chosen }, C.requestTimeoutMs).then((out) => {
          const fresh = out.doc || Object.assign({}, doc, { categories: chosen });
          doc.categories = fresh.categories;
          if (docs) docs = docs.map((d) => (d.id === doc.id ? fresh : d));
          changed();
          render();
          showToast(T.categoriesSaved);
        }, (err) => {
          if (err.code === "admin" || err.code === "gone") return;
          status.textContent = message(err.code);
          saveCats.disabled = false;
        });
      }

      function askDelete() {
        const keep = h("button", { class: "btn btn-outline", type: "button", onclick: () => confirm.replaceWith(del) }, T.confirmKeep);
        const yes = h("button", { class: "btn doc-delete-yes", type: "button", "data-d": "delete-yes", onclick: reallyDelete }, T.confirmDelete);
        const confirm = h("div", { class: "doc-confirm", role: "alertdialog", "data-d": "confirm" },
          h("p", null, h("strong", null, fill(T.confirmTitle, { name: doc.name }))), h("p", null, T.confirmBody),
          h("div", { class: "doc-confirm-actions" }, keep, yes));
        del.replaceWith(confirm);
        yes.focus();

        function reallyDelete() {
          yes.disabled = true;
          call({ action: "docs_delete", id: doc.id }, C.requestTimeoutMs).then(() => {
            if (docs) docs = docs.filter((d) => d.id !== doc.id);
            changed();
            closePanel();
            render();
            showToast(T.deleted);
          }, (err) => {
            if (err.code === "admin" || err.code === "gone") return;
            yes.disabled = false;
            status.textContent = message(err.code);
          });
        }
      }
    }

    /* ----- the full-screen picture ----- */

    function openViewer(f) {
      closeViewer();
      const url = URL.createObjectURL(f);
      const close = h("button", { class: "doc-close", type: "button", "aria-label": T.close, onclick: closeViewer }, "×");
      viewer = h("div", { class: "doc-viewer", role: "dialog", "aria-modal": "true", "aria-label": f.name, "data-d": "viewer" },
        h("div", { class: "doc-viewer-bar" }, h("span", null, f.name), close),
        h("img", { src: url, alt: f.name }));
      viewer.dataset.url = url;
      document.body.append(viewer);
      close.focus();
    }

    function closeViewer() {
      if (!viewer) return;
      URL.revokeObjectURL(viewer.dataset.url);
      viewer.remove();
      viewer = null;
    }

    render();

    return {
      show() {
        if (!destroyed) refresh();
      },
      hide() {
        closeViewer();
        closePanel();
      },
      update() {
        render();
      },
      destroy() {
        destroyed = true;
        closeViewer();
        closePanel();
        clearTimeout(toastTimer);
        toast.remove();
      },
    };
  }

  self.WeddingDocs = { NONE, SAVED_KEY, categoriesFrom, counts, filter, sizeText, kindOf, base64ToBytes, mount };
})();
