'use strict';
// EDIT_ONLY_DO_NOT_EXPORT — this whole file is editor-only, never exported.
(function () {
  var LS_KEY = 'tribute-album-v1';
  var isLocal = location.protocol === 'file:' || location.hostname === 'localhost' || location.hostname === '127.0.0.1';
  var state, selectedId = null, undoStack = [], saveTimer = null, clipboard = null, editingId = null;
  var currentPageIndex = 0; // 0 = cover, 1..N = interior pages, N+1 = closing

  // Single source of truth for album look:
  document.getElementById('view-style').textContent = Core.VIEW_CSS;
  if (Core.initDecor) Core.initDecor(); // decorated background in editor preview too

  /* ---------- state load / save ---------- */
  function loadInitial() {
    var raw = null;
    try { raw = localStorage.getItem(LS_KEY); } catch (e) { raw = null; }
    state = Core.loadState(raw);
  }
  function status(msg) { var el = document.getElementById('tb-status'); if (el) el.textContent = msg || ''; }
  function autosave() {
    clearTimeout(saveTimer);
    saveTimer = setTimeout(function () {
      try { localStorage.setItem(LS_KEY, JSON.stringify(state)); status('Đã lưu tạm ' + new Date().toLocaleTimeString()); }
      catch (e) { status('⚠ Không lưu được localStorage — nhớ Lưu project .json'); }
    }, 400);
  }
  function pushUndo() { undoStack.push(JSON.stringify(state)); if (undoStack.length > 30) undoStack.shift(); }
  function undo() {
    if (!undoStack.length) { status('Không còn undo.'); return; }
    state = JSON.parse(undoStack.pop());
    selectedId = null; render(); autosave(); status('Đã hoàn tác.');
  }

  /* ---------- render ---------- */
  function render() {
    Core.renderAlbum(document.getElementById('album'), state);
    fitScale();
    if (document.body.classList.contains('mode-edit')) decorateForEdit();
    updatePageInfo();
  }
  function allPageEls() { return [].slice.call(document.querySelectorAll('#album .page')); }
  function cW() { return (state.canvas && state.canvas.w) || Core.PAGE_W; }
  function cH() { return (state.canvas && state.canvas.h) || Core.PAGE_H; }
  function fitScale() {
    var w = cW(), h = cH();
    var k = Math.min((window.innerWidth - 48) / w, (window.innerHeight - 96) / h, 1);
    if (k <= 0) k = 0.2;
    var album = document.getElementById('album');
    album.style.width = (w * k) + 'px';
    album.style.height = (h * k) + 'px';
    allPageEls().forEach(function (pg) { pg.style.transform = 'scale(' + k + ')'; });
    album._scale = k;
    showOnlyCurrentPage();
  }
  function showOnlyCurrentPage() {
    var pages = allPageEls();
    if (currentPageIndex >= pages.length) currentPageIndex = pages.length - 1;
    if (currentPageIndex < 0) currentPageIndex = 0;
    pages.forEach(function (p, i) { p.classList.toggle('is-hidden', i !== currentPageIndex); });
  }
  function updatePageInfo() {
    var info = document.getElementById('tb-pageinfo'); if (!info) return;
    var total = state.pages.length;
    if (currentPageIndex === 0) info.textContent = 'Bìa';
    else if (currentPageIndex === total + 1) info.textContent = 'Trang kết';
    else info.textContent = 'Trang ' + currentPageIndex + '/' + total;
  }

  /* ---------- item lookup (cover items + page items) ---------- */
  function itemArrays() {
    var arrs = [];
    if (state.cover) { if (!Array.isArray(state.cover.items)) state.cover.items = []; arrs.push(state.cover.items); }
    state.pages.forEach(function (p) { arrs.push(p.items); });
    return arrs;
  }
  function findItem(id) {
    var arrs = itemArrays();
    for (var a = 0; a < arrs.length; a++)
      for (var i = 0; i < arrs[a].length; i++)
        if (arrs[a][i].id === id) return { item: arrs[a][i], items: arrs[a] };
    return null;
  }
  function selectedRec() { return selectedId ? findItem(selectedId) : null; }
  function currentInteriorPage() {
    var interiorIdx = currentPageIndex - 1;
    if (interiorIdx < 0 || interiorIdx >= state.pages.length) return null;
    return state.pages[interiorIdx];
  }
  // items array for the currently shown board: cover (idx 0), a page, or null for closing
  function currentItems() {
    if (currentPageIndex === 0) { if (!Array.isArray(state.cover.items)) state.cover.items = []; return state.cover.items; }
    var pg = currentInteriorPage();
    return pg ? pg.items : null;
  }
  function removeItem(rec) { var i = rec.items.indexOf(rec.item); if (i >= 0) rec.items.splice(i, 1); }

  /* ---------- edit decoration + interactions ---------- */
  function decorateForEdit() {
    allPageEls().forEach(function (pageEl, i) {
      if (i !== currentPageIndex) return;
      [].slice.call(pageEl.querySelectorAll('.item')).forEach(function (el) {
        var id = el.getAttribute('data-id');
        bindDrag(el, id);
        if (id === selectedId) {
          el.classList.add('selected');
          if (!el.querySelector('.rotate-handle')) {
            var h = document.createElement('div'); h.className = 'rotate-handle'; el.appendChild(h);
            bindRotate(h, el, id);
          }
          if (!el.querySelector('.resize-handle')) {
            var rh = document.createElement('div'); rh.className = 'resize-handle'; el.appendChild(rh);
            bindResize(rh, el, id);
          }
        }
      });
    });
  }
  function selectItem(id) { selectedId = id; render(); }
  function defaultFont(item) {
    if (item.variant === 'v-title') return 56;
    if (item.variant === 'v-recipient') return 80;
    if (item.variant === 'v-date') return 22;
    return 20; // note-paper
  }

  function bindDrag(el, id) {
    if (el._dragBound) return; el._dragBound = true;
    el.addEventListener('pointerdown', function (ev) {
      if (ev.target.classList.contains('rotate-handle') || ev.target.classList.contains('resize-handle')) return;
      if (editingId || (ev.target && ev.target.isContentEditable)) return; // don't drag while editing text
      ev.preventDefault();
      if (selectedId !== id) selectItem(id);
      var rec = findItem(id); if (!rec) return;
      var scale = document.getElementById('album')._scale || 1;
      var startX = ev.clientX, startY = ev.clientY, ox = rec.item.x, oy = rec.item.y;
      var pre = JSON.stringify(state), moved = false;
      function move(e) {
        moved = true;
        var nx = ox + (e.clientX - startX) / scale;
        var ny = oy + (e.clientY - startY) / scale;
        rec.item.x = Math.max(0, Math.min(cW() - 20, nx));
        rec.item.y = Math.max(0, Math.min(cH() - 20, ny));
        el.style.left = rec.item.x + 'px'; el.style.top = rec.item.y + 'px';
      }
      function up() {
        document.removeEventListener('pointermove', move);
        document.removeEventListener('pointerup', up);
        if (moved) { undoStack.push(pre); if (undoStack.length > 30) undoStack.shift(); autosave(); }
      }
      document.addEventListener('pointermove', move);
      document.addEventListener('pointerup', up);
    });
  }

  function bindRotate(handle, el, id) {
    handle.addEventListener('pointerdown', function (ev) {
      ev.preventDefault(); ev.stopPropagation();
      var rec = findItem(id); if (!rec) return;
      var pre = JSON.stringify(state);
      var box = el.getBoundingClientRect();
      var cx = box.left + box.width / 2, cy = box.top + box.height / 2;
      function move(e) {
        var ang = Math.atan2(e.clientY - cy, e.clientX - cx) * 180 / Math.PI + 90;
        rec.item.rotation = Math.round(ang);
        el.style.transform = 'rotate(' + rec.item.rotation + 'deg)';
      }
      function up() {
        document.removeEventListener('pointermove', move);
        document.removeEventListener('pointerup', up);
        undoStack.push(pre); if (undoStack.length > 30) undoStack.shift(); autosave();
      }
      document.addEventListener('pointermove', move);
      document.addEventListener('pointerup', up);
    });
  }

  // resize handle: single-line text -> change FONT SIZE; wrap-note / photo -> change WIDTH
  function bindResize(handle, el, id) {
    handle.addEventListener('pointerdown', function (ev) {
      ev.preventDefault(); ev.stopPropagation();
      var rec = findItem(id); if (!rec) return;
      var pre = JSON.stringify(state);
      var scale = document.getElementById('album')._scale || 1;
      var sx = ev.clientX, w0 = rec.item.w || 200;
      function move(e) {
        var dx = (e.clientX - sx) / scale;
        var maxW = cW() - rec.item.x - 8; // keep box inside canvas
        rec.item.w = Math.round(Math.max(60, Math.min(maxW, w0 + dx)));
        el.style.width = rec.item.w + 'px';
      }
      function up() {
        document.removeEventListener('pointermove', move);
        document.removeEventListener('pointerup', up);
        undoStack.push(pre); if (undoStack.length > 30) undoStack.shift(); autosave(); render();
      }
      document.addEventListener('pointermove', move);
      document.addEventListener('pointerup', up);
    });
  }

  /* ---------- add items ---------- */
  function uid(prefix) { return prefix + '-' + Math.abs(Core.hashStr(prefix + state.pages.length + Date.now() + Math.round(performance.now()))).toString(36); }
  function addItemToCurrentPage(item) {
    var arr = currentItems();
    if (!arr) { alert('Trang kết không thêm được. Mở Bìa hoặc một trang trong để thêm ảnh/note.'); return; }
    var place = Core.cascadePlacement(arr.length);
    item.x = place.x; item.y = place.y;
    item.rotation = item.type === 'note' ? Core.deterministicTilt(item.id, 1.5) : Core.deterministicTilt(item.id, 5);
    item.z = arr.length + 1;
    pushUndo(); arr.push(item); selectedId = item.id; render(); autosave();
  }

  /* ---------- notes as real .txt files in the notes/ folder ---------- */
  var DEFAULT_NOTE = 'Viết lời nhắn ở đây…';
  function baseName(p) { return String(p || '').split('/').pop(); }
  function safeSlug(s) { return String(s).replace(/[^a-z0-9._-]+/gi, '') || 'x'; }
  function noteFileName(id) { return 'note-' + safeSlug(id) + '.txt'; }
  function captionFileName(src) { return 'cap-' + safeSlug(baseName(src).replace(/\.[^.]+$/, '')) + '.txt'; }

  function chooseNotesDir() {
    if (!window.NotesFS || !NotesFS.supported()) {
      status('Không hỗ trợ ghi thẳng (cần Chrome/Edge qua localhost). File sẽ tải về Downloads.');
      return;
    }
    NotesFS.pickDir().then(function (r) {
      if (r.ok) status('Đã chọn thư mục dự án "' + r.name + '" — Lưu/Note/Caption sẽ ghi thẳng vào đây.');
      else if (r.reason === 'cancel') status('Đã hủy chọn thư mục.');
      else status('Không chọn được thư mục — file sẽ tải về Downloads.');
    });
  }
  // Write text to <root>/<relpath>; onLinked(relpath|null) gets the stored path if ghi thẳng thành công.
  function writeNoteFile(relpath, text, onLinked) {
    if (!window.NotesFS) { onLinked && onLinked(null); return; }
    NotesFS.write(relpath, text).then(function (res) {
      if (res.mode === 'fs') { status('Đã ghi ' + res.path); onLinked && onLinked(relpath); }
      else { status('Đã tải ' + baseName(relpath) + ' về Downloads — kéo vào notes/. (Mở qua localhost để ghi thẳng.)'); onLinked && onLinked(null); }
    });
  }
  function createNote() {
    if (!currentItems()) { alert('Trang kết không thêm được. Mở Bìa hoặc một trang trong.'); return; }
    var item = { id: uid('nt'), type: 'note', text: DEFAULT_NOTE, w: 240, color: '#FFB5A7' };
    addItemToCurrentPage(item);
    writeNoteFile('notes/' + noteFileName(item.id), DEFAULT_NOTE, function (link) { if (link) { item.file = link; autosave(); } });
  }

  /* ---------- clipboard: copy / cut / paste (duplicate) ---------- */
  function copyItem() {
    var r = selectedRec(); if (!r) { status('Chọn 1 item để copy.'); return; }
    clipboard = JSON.stringify(r.item); status('Đã copy item.');
  }
  function cutItem() {
    var r = selectedRec(); if (!r) { status('Chọn 1 item để cut.'); return; }
    clipboard = JSON.stringify(r.item);
    pushUndo();
    removeItem(r);
    selectedId = null; render(); autosave(); status('Đã cut item.');
  }
  function pasteItem() {
    if (!clipboard) { status('Chưa copy item nào.'); return; }
    var arr = currentItems();
    if (!arr) { alert('Trang kết không thêm item được. Mở Bìa hoặc trang trong để dán.'); return; }
    pushUndo();
    var it = JSON.parse(clipboard);
    it.id = uid(it.type === 'note' ? 'nt' : 'ph');
    it.x = Math.max(0, Math.min(cW() - 40, (it.x || 60) + 26));
    it.y = Math.max(0, Math.min(cH() - 40, (it.y || 60) + 26));
    it.z = arr.reduce(function (m, x) { return Math.max(m, x.z || 0); }, 0) + 1;
    arr.push(it); selectedId = it.id; render(); autosave(); status('Đã dán (duplicate).');
  }

  /* ---------- font size + canvas size ---------- */
  function adjustFont(d) {
    var r = selectedRec(); if (!r || r.item.type !== 'note') { status('Chọn 1 note/chữ.'); return; }
    var f = Math.max(8, Math.min(240, (r.item.fontSize || defaultFont(r.item)) + d));
    pushUndo(); r.item.fontSize = f; render(); autosave(); status('Cỡ chữ: ' + f + 'px');
  }
  function setCanvas(val) {
    var p = String(val).split('x'), w = parseInt(p[0], 10), h = parseInt(p[1], 10);
    if (!w || !h) return;
    pushUndo(); state.canvas = { w: w, h: h };
    itemArrays().forEach(function (arr) {
      arr.forEach(function (it) {
        if (it.w) it.w = Math.min(it.w, w - 16);
        it.x = Math.max(0, Math.min(w - (it.w || 60), it.x));
        it.y = Math.max(0, Math.min(h - 40, it.y));
      });
    });
    render(); autosave(); status('Canvas ' + w + '×' + h);
  }

  /* ---------- toolbar wiring ---------- */
  var toolbarBound = false;
  function bindToolbar() {
    if (toolbarBound) return; toolbarBound = true;

    document.getElementById('btn-prev-page').addEventListener('click', function () { currentPageIndex--; render(); });
    document.getElementById('btn-next-page').addEventListener('click', function () { currentPageIndex++; render(); });

    document.getElementById('btn-add-photo').addEventListener('click', function () { document.getElementById('file-photo').click(); });
    document.getElementById('file-photo').addEventListener('change', function (e) {
      var f = e.target.files[0]; if (!f) return;
      var name = f.name;
      addItemToCurrentPage({ id: uid('ph'), type: 'photo', src: 'photos/' + name, alt: '', caption: '', w: 260, color: '#FFD670', tape: 'washi' });
      status('Đã thêm ảnh. Nhớ chép "' + name + '" vào folder photos/ cạnh editor.html.');
      e.target.value = '';
    });

    document.getElementById('btn-add-note').addEventListener('click', createNote);
    document.getElementById('btn-load-note').addEventListener('click', function () { document.getElementById('file-notes').click(); });
    document.getElementById('btn-notes-dir').addEventListener('click', chooseNotesDir);
    document.getElementById('file-notes').addEventListener('change', function (e) {
      var files = [].slice.call(e.target.files); if (!files.length) return;
      files.forEach(function (f) {
        var r = new FileReader();
        r.onload = function () { addItemToCurrentPage({ id: uid('nt'), type: 'note', text: String(r.result), w: 240, color: '#FFB5A7' }); };
        r.readAsText(f, 'UTF-8');
      });
      e.target.value = '';
    });

    document.getElementById('btn-add-page').addEventListener('click', function () {
      pushUndo();
      state.pages.push({ id: uid('pg'), items: [] });
      currentPageIndex = state.pages.length; // land on new interior page (cover=0)
      render(); autosave();
    });
    document.getElementById('btn-del-page').addEventListener('click', function () {
      var pg = currentInteriorPage(); if (!pg) { alert('Chọn một trang trong để xóa.'); return; }
      if (state.pages.length <= 1) { alert('Cần ít nhất 1 trang.'); return; }
      if (!confirm('Xóa trang này và toàn bộ item trên đó?')) return;
      pushUndo();
      state.pages = state.pages.filter(function (p) { return p.id !== pg.id; });
      currentPageIndex = Math.max(1, currentPageIndex - 1);
      render(); autosave();
    });

    document.getElementById('btn-front').addEventListener('click', function () {
      var r = selectedRec(); if (!r) { status('Chọn 1 item trước.'); return; } pushUndo();
      var maxZ = r.items.reduce(function (m, it) { return Math.max(m, it.z || 0); }, 0);
      r.item.z = maxZ + 1; render(); autosave();
    });
    document.getElementById('btn-back').addEventListener('click', function () {
      var r = selectedRec(); if (!r) { status('Chọn 1 item trước.'); return; } pushUndo();
      var minZ = r.items.reduce(function (m, it) { return Math.min(m, it.z || 0); }, 999);
      r.item.z = minZ - 1; render(); autosave();
    });
    document.getElementById('btn-caption').addEventListener('click', function () {
      var r = selectedRec(); if (!r || r.item.type !== 'photo') { status('Chọn 1 ảnh trước.'); return; }
      var c = prompt('Caption dưới ảnh:', r.item.caption || '');
      if (c === null) return; pushUndo(); r.item.caption = c; r.item.alt = r.item.alt || c; render(); autosave();
      if (c.trim()) writeNoteFile('notes/' + captionFileName(r.item.src), c, function (link) { if (link) { r.item.capFile = link; autosave(); } });
    });
    document.getElementById('btn-del-item').addEventListener('click', function () {
      var r = selectedRec(); if (!r) { status('Chọn 1 item trước.'); return; } pushUndo();
      removeItem(r);
      selectedId = null; render(); autosave();
    });
    document.getElementById('btn-font-dec').addEventListener('click', function () { adjustFont(-4); });
    document.getElementById('btn-font-inc').addEventListener('click', function () { adjustFont(4); });
    var csel = document.getElementById('canvas-size');
    csel.value = cW() + 'x' + cH();
    csel.addEventListener('change', function (e) { setCanvas(e.target.value); });
    document.getElementById('btn-copy').addEventListener('click', copyItem);
    document.getElementById('btn-cut').addEventListener('click', cutItem);
    document.getElementById('btn-paste').addEventListener('click', pasteItem);
    document.getElementById('accent-color').addEventListener('input', function (e) {
      var r = selectedRec();
      if (r) { pushUndo(); r.item.color = e.target.value; render(); autosave(); }
      else { state.theme.accent = e.target.value; status('Đặt màu accent chung. Chọn 1 item để đổi màu riêng.'); }
    });

    document.getElementById('btn-closing').addEventListener('click', function () {
      pushUndo();
      var m = prompt('Lời nhắn kết:', state.closing.message); if (m !== null) state.closing.message = m;
      var s = prompt('Ký tên:', state.closing.signature); if (s !== null) state.closing.signature = s;
      currentPageIndex = state.pages.length + 1; render(); autosave();
    });

    document.getElementById('btn-preview').addEventListener('click', function () {
      if (document.body.classList.contains('mode-edit')) enterPreview(); else enterEdit();
    });

    if (typeof wireProjectIO === 'function') wireProjectIO({
      getState: function () { return state; },
      setState: function (s) { state = s; selectedId = null; currentPageIndex = 0; render(); autosave(); },
      status: status
    });
    if (typeof wireExport === 'function') wireExport({ getState: function () { return state; }, status: status });
  }

  /* ---------- modes ---------- */
  function enterEdit() {
    document.body.className = 'mode-edit';
    document.getElementById('toolbar').hidden = false;
    document.getElementById('btn-preview').textContent = '👁 Preview';
    bindToolbar(); render();
  }
  function enterPreview() {
    document.body.className = 'mode-view'; selectedId = null;
    document.getElementById('btn-preview').textContent = '✏ Sửa tiếp';
    render();
  }
  function showHostedHint() {
    var h = document.getElementById('edit-hint'); h.hidden = false;
    h.textContent = 'Đang xem online — chế độ sửa chỉ bật khi mở editor.html bằng máy (file://).';
  }

  /* ---------- keyboard ---------- */
  document.addEventListener('keydown', function (e) {
    if (!document.body.classList.contains('mode-edit')) return;
    var tag = (e.target && e.target.tagName) || '';
    if (tag === 'INPUT' || tag === 'TEXTAREA') return;
    if (editingId || (e.target && e.target.isContentEditable)) return; // typing in a note
    var ctrl = e.ctrlKey || e.metaKey, k = e.key.toLowerCase();
    if (ctrl && k === 'z') { e.preventDefault(); undo(); }
    else if (ctrl && k === 'c') { if (selectedId) { e.preventDefault(); copyItem(); } }
    else if (ctrl && k === 'x') { if (selectedId) { e.preventDefault(); cutItem(); } }
    else if (ctrl && k === 'v') { if (clipboard) { e.preventDefault(); pasteItem(); } }
    else if (e.key === 'Delete' && selectedId) { document.getElementById('btn-del-item').click(); }
    else if (e.key === 'ArrowRight') { currentPageIndex++; render(); }
    else if (e.key === 'ArrowLeft') { currentPageIndex--; render(); }
  });

  // Insert plain text (incl. real "\n") at the caret inside a contenteditable, so the
  // break survives as a newline char (textContent keeps it; CSS white-space:pre-wrap shows it).
  function insertTextAtCaret(str) {
    var sel = window.getSelection(); if (!sel || !sel.rangeCount) return;
    var r = sel.getRangeAt(0); r.deleteContents();
    var tn = document.createTextNode(str);
    r.insertNode(tn);
    r.setStartAfter(tn); r.collapse(true);
    sel.removeAllRanges(); sel.addRange(r);
  }
  // Shared keydown for inline editing: Shift+Enter = newline, Enter = commit, Esc = cancel.
  function inlineKey(e, el, before) {
    if (e.key === 'Enter' && e.shiftKey) { e.preventDefault(); insertTextAtCaret('\n'); }
    else if (e.key === 'Enter') { e.preventDefault(); el.blur(); }
    else if (e.key === 'Escape') { e.preventDefault(); el.textContent = before; el.blur(); }
  }
  function inlinePaste(e) {
    e.preventDefault();
    var cd = e.clipboardData || window.clipboardData;
    insertTextAtCaret(cd ? cd.getData('text') : '');
  }

  // double-click a note / cover text -> edit words INLINE (no dialog box)
  function startInlineEdit(itemEl, rec) {
    var textEl = itemEl.querySelector('.note-paper,.cover-text'); if (!textEl) return;
    editingId = rec.item.id;
    itemEl.classList.add('editing');
    textEl.setAttribute('contenteditable', 'true');
    textEl.focus();
    var range = document.createRange(); range.selectNodeContents(textEl);
    var sel = window.getSelection(); sel.removeAllRanges(); sel.addRange(range);
    var before = rec.item.text || '';
    status('Shift+Enter = xuống dòng · Enter = xong · Esc = hủy');
    function finish() {
      textEl.removeEventListener('blur', finish);
      textEl.removeEventListener('keydown', onkey);
      textEl.removeEventListener('paste', inlinePaste);
      textEl.removeAttribute('contenteditable');
      itemEl.classList.remove('editing');
      editingId = null;
      var t = textEl.textContent;
      if (t !== before) {
        pushUndo(); rec.item.text = t;
        if (rec.item.variant === 'v-title') state.cover.title = t;
        else if (rec.item.variant === 'v-recipient') state.cover.recipient = t;
        else if (rec.item.variant === 'v-date') state.cover.date = t;
        autosave();
        if (rec.item.file && window.NotesFS) NotesFS.write(rec.item.file, t); // keep .txt in sync
      }
      render();
    }
    function onkey(e) { inlineKey(e, textEl, before); }
    textEl.addEventListener('blur', finish);
    textEl.addEventListener('keydown', onkey);
    textEl.addEventListener('paste', inlinePaste);
  }
  // Inline edit for the closing page (message + signature) — same feel as notes.
  function startClosingEdit(el, field) {
    editingId = 'closing-' + field;
    el.classList.add('editing-closing');
    el.setAttribute('contenteditable', 'true');
    el.focus();
    var range = document.createRange(); range.selectNodeContents(el);
    var sel = window.getSelection(); sel.removeAllRanges(); sel.addRange(range);
    var before = state.closing[field] || '';
    status('Shift+Enter = xuống dòng · Enter = xong · Esc = hủy');
    function finish() {
      el.removeEventListener('blur', finish);
      el.removeEventListener('keydown', onkey);
      el.removeEventListener('paste', inlinePaste);
      el.removeAttribute('contenteditable');
      el.classList.remove('editing-closing');
      editingId = null;
      var t = el.textContent;
      if (t !== before) { pushUndo(); state.closing[field] = t; autosave(); }
      render();
    }
    function onkey(e) { inlineKey(e, el, before); }
    el.addEventListener('blur', finish);
    el.addEventListener('keydown', onkey);
    el.addEventListener('paste', inlinePaste);
  }
  document.addEventListener('dblclick', function (e) {
    if (!document.body.classList.contains('mode-edit')) return;
    var cl = e.target.closest && e.target.closest('.closing-msg,.closing-sig');
    if (cl) { startClosingEdit(cl, cl.classList.contains('closing-msg') ? 'message' : 'signature'); return; }
    var el = e.target.closest && e.target.closest('.item'); if (!el) return;
    var r = findItem(el.getAttribute('data-id')); if (!r || r.item.type !== 'note') return;
    startInlineEdit(el, r);
  });

  window.addEventListener('resize', fitScale);

  /* ---------- boot ---------- */
  loadInitial();
  document.body.className = 'mode-view';
  render();
  if (isLocal) { enterEdit(); }
  else { showHostedHint(); }
  if (window.NotesFS) NotesFS.restore(); // re-attach a previously granted notes/ folder (permission re-asked on first write)

  // test/debug bridge
  window.__EDITOR__ = {
    get state() { return state; },
    render: render, status: status,
    addPhotoByName: function (name) { addItemToCurrentPage({ id: uid('ph'), type: 'photo', src: 'photos/' + name, alt: '', caption: '', w: 260, color: '#FFD670', tape: 'washi' }); },
    addNoteText: function (t) { addItemToCurrentPage({ id: uid('nt'), type: 'note', text: t, w: 240, color: '#FFB5A7' }); },
    createNote: createNote,
    goPage: function (i) { currentPageIndex = i; render(); },
    select: selectItem,
    copy: copyItem, cut: cutItem, paste: pasteItem
  };
})();
