# Graduation Tribute Scrapbook — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A client-only, offline-capable HTML "flip-book scrapbook" to tribute a friend on graduation — draggable polaroid photos + notes, cute pink/yellow aesthetic, local edit mode, and one-click export to a self-contained page hostable on GitHub Pages.

**Architecture:** Vanilla HTML/CSS/JS, no build, no server. Dev uses separate files (`editor.html`, `styles.css`, `core.js`, `editor-app.js`) loaded via classic `<script>` tags (ES modules are blocked on `file://`). `core.js` is a UMD module holding all pure logic and the album renderer; it is unit-tested in Node with `node --test`. Export produces one self-contained `index.html` by inlining `VIEW_CSS`, serializing the renderer functions with `Function.prototype.toString()`, and embedding album data as escaped JSON — the viewer renders user text via `textContent`, so exported pages carry no edit code and no XSS surface.

**Tech Stack:** HTML5, CSS3 (custom properties, `transform: scale`, `@media prefers-reduced-motion`), vanilla ES2019 JS (Pointer Events, FileReader, Blob download), Google Fonts (Dancing Script + Quicksand), `node --test` for unit tests. No npm dependencies.

## Global Constraints

- No backend, no server, no build step, no npm runtime deps. Opens from `file://` and hosts on GitHub Pages unchanged.
- ES modules forbidden in `editor.html`/exported page (blocked on `file://`); use classic scripts only.
- No `fetch()` (blocked on `file://`); note `.txt` files read via `<input type=file>` + `FileReader.readAsText(file, 'UTF-8')`.
- All visible text color = `--ink: #4A3B35`. `--primary`/`--secondary` must NEVER be used as a text color (pastels fail WCAG AA as text).
- Photos: state stores relative path `photos/<name>`; DOM/export `src` built via segment encoding (`encodeURIComponent` on the filename only, slash preserved). Never route `file://` images through `canvas.toDataURL` (taints canvas).
- User text (notes/caption/title/closing) is untrusted: render via `textContent`/`setAttribute`; on export embed as escaped JSON, never HTML-concatenated.
- Fixed page canvas: **1040×720 px**. Render everywhere via `transform: scale(k)`. One page per view at all widths.
- Edit UI gated behind `location.protocol === 'file:'` (defense in depth) AND absent from export.
- Fonts: Dancing Script (titles) + Quicksand (body/notes) — both ship a `vietnamese` subset. Fallback stack `'Quicksand','Segoe UI',system-ui,sans-serif`. Blacklist Caveat/Sacramento (no VN glyphs).
- All decorative motion (confetti, float, hover-lift, page-flip) gated by `@media (prefers-reduced-motion: reduce)`.

---

### Task 1: Project scaffold + Node test harness + `escapeHtml`

**Files:**
- Create: `d:\Graduate\package.json`
- Create: `d:\Graduate\core.js`
- Create: `d:\Graduate\tests\core.test.js`
- Create: `d:\Graduate\.gitignore`
- Create dirs: `d:\Graduate\photos\`, `d:\Graduate\notes\`

**Interfaces:**
- Produces: `Core.escapeHtml(s: string) => string` (escapes `& < > " '`). UMD: `window.Core` in browser, `module.exports` in Node.

- [ ] **Step 1: Init git + folders**

```bash
cd /d/Graduate
git init
mkdir -p photos notes tests
printf 'node_modules/\n*.log\n.DS_Store\n' > .gitignore
# keep empty dirs in git
printf '# Bỏ ảnh vào đây. Tên file nên không dấu cho chắc.\n' > photos/README.txt
printf '# Mỗi note là 1 file .txt (UTF-8). Load qua nút trong edit mode.\n' > notes/README.txt
```

- [ ] **Step 2: Create `package.json`** (only to enable `node --test`; no deps)

```json
{
  "name": "graduation-tribute-scrapbook",
  "version": "0.1.0",
  "private": true,
  "type": "commonjs",
  "scripts": { "test": "node --test" }
}
```

- [ ] **Step 3: Write the failing test** — `tests/core.test.js`

```js
const test = require('node:test');
const assert = require('node:assert');
const Core = require('../core.js');

test('escapeHtml escapes all five HTML-significant chars', () => {
  assert.strictEqual(Core.escapeHtml('a & b < c > d " e \' f'),
    'a &amp; b &lt; c &gt; d &quot; e &#39; f');
});

test('escapeHtml coerces non-strings', () => {
  assert.strictEqual(Core.escapeHtml(42), '42');
});
```

- [ ] **Step 4: Run test to verify it fails**

Run: `cd /d/Graduate && node --test`
Expected: FAIL — `Cannot find module '../core.js'`.

- [ ] **Step 5: Create `core.js` with UMD wrapper + `escapeHtml`**

```js
(function (root, factory) {
  const CORE = factory();
  if (typeof module !== 'undefined' && module.exports) module.exports = CORE;
  else root.Core = CORE;
})(typeof window !== 'undefined' ? window : globalThis, function () {
  'use strict';

  function escapeHtml(s) {
    return String(s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }

  return { escapeHtml: escapeHtml };
});
```

- [ ] **Step 6: Run test to verify it passes**

Run: `cd /d/Graduate && node --test`
Expected: PASS — 2 tests, 0 failures.

- [ ] **Step 7: Commit**

```bash
cd /d/Graduate
git add -A
git commit -m "chore: scaffold project + node test harness + escapeHtml"
```

---

### Task 2: Pure helpers — `encodeSrc`, `hashStr`, `deterministicTilt`, `cascadePlacement`, `safeJson`

**Files:**
- Modify: `d:\Graduate\core.js`
- Modify: `d:\Graduate\tests\core.test.js`

**Interfaces:**
- Produces:
  - `Core.encodeSrc(src: string) => string` — encodes filename segment only, preserves `photos/` and slashes.
  - `Core.hashStr(s: string) => number` — 32-bit int hash.
  - `Core.deterministicTilt(id: string, range: number) => number` — value in `[-range, range]`, stable per id.
  - `Core.cascadePlacement(count: number) => {x:number,y:number}` — staggered default position inside 1040×720.
  - `Core.safeJson(obj: any) => string` — JSON with `< > & U+2028 U+2029` unicode-escaped (safe inside `<script>`).

- [ ] **Step 1: Write failing tests** — append to `tests/core.test.js`

```js
test('encodeSrc encodes filename but keeps folder slash', () => {
  assert.strictEqual(Core.encodeSrc('photos/ảnh 01#a.jpg'),
    'photos/' + encodeURIComponent('ảnh 01#a.jpg'));
  assert.ok(Core.encodeSrc('photos/ảnh 01#a.jpg').startsWith('photos/'));
});

test('encodeSrc handles no-folder input', () => {
  assert.strictEqual(Core.encodeSrc('a b.png'), encodeURIComponent('a b.png'));
});

test('deterministicTilt is stable and within range', () => {
  const a = Core.deterministicTilt('i1', 5);
  const b = Core.deterministicTilt('i1', 5);
  assert.strictEqual(a, b);
  assert.ok(a >= -5 && a <= 5);
});

test('cascadePlacement staggers and stays in bounds', () => {
  const p0 = Core.cascadePlacement(0);
  const p1 = Core.cascadePlacement(1);
  assert.notDeepStrictEqual(p0, p1);
  for (let n = 0; n < 50; n++) {
    const p = Core.cascadePlacement(n);
    assert.ok(p.x >= 0 && p.x <= 1040 && p.y >= 0 && p.y <= 720);
  }
});

test('safeJson unicode-escapes script-breaking chars', () => {
  const s = Core.safeJson({ t: 'A </script> <b> & tag' });
  assert.ok(!s.includes('</script>'));
  assert.ok(!s.includes('<b>'));
  assert.ok(s.includes('\\u003c'));
  assert.deepStrictEqual(JSON.parse(s), { t: 'A </script> <b> & tag' });
});
```

- [ ] **Step 2: Run to verify failure**

Run: `cd /d/Graduate && node --test`
Expected: FAIL — `Core.encodeSrc is not a function`.

- [ ] **Step 3: Implement helpers in `core.js`** (add before `return`, and add to returned object)

```js
  function encodeSrc(src) {
    const i = src.lastIndexOf('/');
    if (i === -1) return encodeURIComponent(src);
    return src.slice(0, i + 1) + encodeURIComponent(src.slice(i + 1));
  }

  function hashStr(s) {
    let h = 0;
    for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) | 0;
    return h;
  }

  function deterministicTilt(id, range) {
    const h = Math.abs(hashStr(String(id)));
    return ((h % 1000) / 1000 * 2 - 1) * range;
  }

  function cascadePlacement(count) {
    const base = 70, step = 28;
    const x = base + ((count * step) % 380);
    const y = base + ((count * step) % 260);
    return { x: x, y: y };
  }

  function safeJson(obj) {
    return JSON.stringify(obj)
      .replace(/</g, '\\u003c').replace(/>/g, '\\u003e')
      .replace(/&/g, '\\u0026')
      .replace(/ /g, '\\u2028').replace(/ /g, '\\u2029');
  }
```

Update the return statement:

```js
  return {
    escapeHtml: escapeHtml, encodeSrc: encodeSrc, hashStr: hashStr,
    deterministicTilt: deterministicTilt, cascadePlacement: cascadePlacement,
    safeJson: safeJson
  };
```

- [ ] **Step 4: Run to verify pass**

Run: `cd /d/Graduate && node --test`
Expected: PASS — all tests green.

- [ ] **Step 5: Commit**

```bash
cd /d/Graduate && git add -A && git commit -m "feat: pure helpers (encodeSrc, tilt, cascade, safeJson)"
```

---

### Task 3: State — `createDefaultState`, `migrate`, `loadState`

**Files:**
- Modify: `d:\Graduate\core.js`
- Modify: `d:\Graduate\tests\core.test.js`

**Interfaces:**
- Produces:
  - `Core.STATE_VERSION = 1`
  - `Core.createDefaultState() => AlbumState` — cover + closing + one empty page.
  - `Core.migrate(data) => AlbumState` — stamps version, future migration branch point.
  - `Core.loadState(raw: string|null) => AlbumState` — parse + validate + fallback to default on any corruption.
- AlbumState shape:
  `{ version:number, theme:{primary,secondary,accent}, cover:{recipient,title,date,heroPhoto}, closing:{message,signature}, pages:[{id,items:Item[]}] }`
  Item photo: `{id,type:'photo',src,alt,caption,x,y,rotation,w,z,tape,color}`
  Item note: `{id,type:'note',text,x,y,rotation,w,z,color}`

- [ ] **Step 1: Write failing tests** — append

```js
test('createDefaultState has cover, closing, one empty page', () => {
  const s = Core.createDefaultState();
  assert.strictEqual(s.version, Core.STATE_VERSION);
  assert.ok(s.cover && typeof s.cover.recipient === 'string');
  assert.ok(s.closing && typeof s.closing.message === 'string');
  assert.strictEqual(s.pages.length, 1);
  assert.deepStrictEqual(s.pages[0].items, []);
});

test('loadState returns default on null / bad JSON / wrong shape', () => {
  assert.strictEqual(Core.loadState(null).pages.length, 1);
  assert.strictEqual(Core.loadState('{not json').pages.length, 1);
  assert.strictEqual(Core.loadState('{"version":1}').pages.length, 1); // no pages array
});

test('loadState round-trips a valid state and stamps version', () => {
  const s = Core.createDefaultState();
  s.cover.recipient = 'Minh';
  const back = Core.loadState(JSON.stringify(s));
  assert.strictEqual(back.cover.recipient, 'Minh');
  assert.strictEqual(back.version, Core.STATE_VERSION);
});
```

- [ ] **Step 2: Run to verify failure**

Run: `cd /d/Graduate && node --test`
Expected: FAIL — `Core.createDefaultState is not a function`.

- [ ] **Step 3: Implement in `core.js`** (add before return)

```js
  const STATE_VERSION = 1;

  function createDefaultState() {
    return {
      version: STATE_VERSION,
      theme: { primary: '#FF8FB1', secondary: '#FFD670', accent: '#A8E6CF' },
      cover: { recipient: 'Tên bạn', title: 'Chúc mừng tốt nghiệp', date: '', heroPhoto: '' },
      closing: { message: 'Chúc cậu luôn hạnh phúc và thành công!', signature: '' },
      pages: [{ id: 'p1', items: [] }]
    };
  }

  function migrate(data) {
    // v1 is current. Future: if (data.version < 2) { ...transform... }
    data.version = STATE_VERSION;
    if (!data.theme) data.theme = createDefaultState().theme;
    if (!data.cover) data.cover = createDefaultState().cover;
    if (!data.closing) data.closing = createDefaultState().closing;
    return data;
  }

  function loadState(raw) {
    if (!raw) return createDefaultState();
    let data;
    try { data = JSON.parse(raw); } catch (e) { return createDefaultState(); }
    if (!data || typeof data !== 'object' || !Array.isArray(data.pages) || data.pages.length === 0) {
      return createDefaultState();
    }
    return migrate(data);
  }
```

Add to return object: `STATE_VERSION: STATE_VERSION, createDefaultState: createDefaultState, migrate: migrate, loadState: loadState`.

- [ ] **Step 4: Run to verify pass**

Run: `cd /d/Graduate && node --test`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
cd /d/Graduate && git add -A && git commit -m "feat: album state (default, migrate, loadState with corruption fallback)"
```

---

### Task 4: Renderer functions (live + serializable) — `renderItemEl`, `renderPage`, `initViewer`

**Files:**
- Modify: `d:\Graduate\core.js`
- Modify: `d:\Graduate\tests\core.test.js`

**Interfaces:**
- Produces (all self-contained — reference only each other, DOM globals, and `window.__ALBUM__`; safe to serialize with `.toString()`):
  - `Core.renderItemEl(item) => HTMLElement` — builds a `.item` div; photo → `<img>` with `encodeSrc` src, `alt`, `onerror` placeholder; note → text via `textContent`.
  - `Core.renderPage(page) => HTMLElement` — `.page` (1040×720) containing positioned items.
  - `Core.renderAlbum(container, state) => void` — clears container, appends cover + pages + closing.
  - `Core.initViewer() => void` — reads `window.__ALBUM__`, calls `renderAlbum`, wires flip nav (Task 6 adds nav; here just render).
  - `Core.PAGE_W = 1040`, `Core.PAGE_H = 720`.

> These functions must NOT reference module-scoped variables other than the other serialized functions and constants inlined by the export builder. `encodeSrc` and `deterministicTilt` are also serialized into the export (Task 5 builder handles this).

- [ ] **Step 1: Write failing tests** — append (Node has no DOM; test the pure output-shaping by injecting a tiny DOM stub)

```js
// Minimal DOM stub so renderItemEl/renderPage can run under node --test.
function installDomStub() {
  function El(tag) {
    this.tagName = tag; this.children = []; this.attributes = {};
    this.style = {}; this.className = ''; this.textContent = '';
  }
  El.prototype.appendChild = function (c) { this.children.push(c); return c; };
  El.prototype.setAttribute = function (k, v) { this.attributes[k] = String(v); };
  El.prototype.getAttribute = function (k) { return this.attributes[k]; };
  global.document = { createElement: function (t) { return new El(t); } };
}

test('renderItemEl builds a note with user text via textContent (no HTML injection)', () => {
  installDomStub();
  const el = Core.renderItemEl({ id: 'n1', type: 'note', text: '<b>hi</b> & bye', x: 10, y: 20, w: 200, rotation: 0, z: 1, color: '#FFB5A7' });
  // find the text-bearing child
  const flat = JSON.stringify(el);
  assert.ok(flat.includes('<b>hi</b> & bye')); // stored as textContent, not parsed
  delete global.document;
});

test('renderItemEl builds a photo img with encoded src + alt + onerror', () => {
  installDomStub();
  const el = Core.renderItemEl({ id: 'p1', type: 'photo', src: 'photos/ảnh 1.jpg', alt: 'me', caption: '', x: 0, y: 0, w: 240, rotation: 0, z: 1 });
  const flat = JSON.stringify(el);
  assert.ok(flat.includes('photos/' + encodeURIComponent('ảnh 1.jpg')));
  assert.ok(flat.includes('"alt":"me"'));
  delete global.document;
});
```

- [ ] **Step 2: Run to verify failure**

Run: `cd /d/Graduate && node --test`
Expected: FAIL — `Core.renderItemEl is not a function`.

- [ ] **Step 3: Implement renderer in `core.js`** (add before return; keep self-contained)

```js
  const PAGE_W = 1040, PAGE_H = 720;

  function renderItemEl(item) {
    const el = document.createElement('div');
    el.className = 'item item-' + item.type;
    el.setAttribute('data-id', item.id);
    el.style.left = item.x + 'px';
    el.style.top = item.y + 'px';
    el.style.width = item.w + 'px';
    el.style.zIndex = item.z || 1;
    el.style.transform = 'rotate(' + (item.rotation || 0) + 'deg)';

    if (item.type === 'photo') {
      const frame = document.createElement('div');
      frame.className = 'polaroid tape-' + (item.tape || 'washi');
      if (item.color) frame.style.setProperty('--tape-color', item.color);
      const img = document.createElement('img');
      img.setAttribute('loading', 'lazy');
      img.setAttribute('alt', item.alt || item.caption || '');
      img.setAttribute('src', encodeSrc(item.src));
      img.setAttribute('onerror',
        "this.classList.add('img-missing');this.replaceWith(Object.assign(document.createElement('div'),{className:'img-missing',textContent:this.getAttribute('src')}));");
      frame.appendChild(img);
      if (item.caption) {
        const cap = document.createElement('div');
        cap.className = 'caption';
        cap.textContent = item.caption;
        frame.appendChild(cap);
      }
      el.appendChild(frame);
    } else {
      const note = document.createElement('div');
      note.className = 'note-paper';
      if (item.color) note.style.setProperty('--note-color', item.color);
      note.textContent = item.text || '';
      el.appendChild(note);
    }
    return el;
  }

  function renderPage(page) {
    const p = document.createElement('div');
    p.className = 'page';
    p.setAttribute('data-page-id', page.id);
    p.style.width = PAGE_W + 'px';
    p.style.height = PAGE_H + 'px';
    (page.items || []).slice().sort(function (a, b) { return (a.z || 0) - (b.z || 0); })
      .forEach(function (it) { p.appendChild(renderItemEl(it)); });
    return p;
  }

  function renderAlbum(container, state) {
    container.textContent = '';
    // cover
    const cover = document.createElement('div');
    cover.className = 'page page-cover';
    cover.style.width = PAGE_W + 'px'; cover.style.height = PAGE_H + 'px';
    const rec = document.createElement('div'); rec.className = 'cover-recipient'; rec.textContent = state.cover.recipient || '';
    const ttl = document.createElement('div'); ttl.className = 'cover-title'; ttl.textContent = state.cover.title || '';
    const dt = document.createElement('div'); dt.className = 'cover-date'; dt.textContent = state.cover.date || '';
    cover.appendChild(ttl); cover.appendChild(rec); cover.appendChild(dt);
    container.appendChild(cover);
    // interior pages
    (state.pages || []).forEach(function (pg) { container.appendChild(renderPage(pg)); });
    // closing
    const cl = document.createElement('div');
    cl.className = 'page page-closing';
    cl.style.width = PAGE_W + 'px'; cl.style.height = PAGE_H + 'px';
    const msg = document.createElement('div'); msg.className = 'closing-msg'; msg.textContent = state.closing.message || '';
    const sig = document.createElement('div'); sig.className = 'closing-sig'; sig.textContent = state.closing.signature || '';
    cl.appendChild(msg); cl.appendChild(sig);
    container.appendChild(cl);
  }

  function initViewer() {
    const state = window.__ALBUM__;
    const container = document.getElementById('album');
    renderAlbum(container, state);
    // Nav wiring added in Task 6 (initViewerNav). Call if present.
    if (typeof initViewerNav === 'function') initViewerNav();
  }
```

Add to return object: `PAGE_W, PAGE_H, renderItemEl, renderPage, renderAlbum, initViewer`.

- [ ] **Step 4: Run to verify pass**

Run: `cd /d/Graduate && node --test`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
cd /d/Graduate && git add -A && git commit -m "feat: DRY album renderer (item/page/album/initViewer)"
```

---

### Task 5: `VIEW_CSS` + export builder — `buildViewerScript`, `buildExportHtml`

**Files:**
- Modify: `d:\Graduate\core.js`
- Modify: `d:\Graduate\tests\core.test.js`

**Interfaces:**
- Produces:
  - `Core.VIEW_CSS: string` — album appearance (paper, polaroid, note, page, cover, closing, flip transitions, reduced-motion). Single source of truth, used by editor preview (injected) and export.
  - `Core.EDIT_SENTINEL = 'EDIT_ONLY_DO_NOT_EXPORT'` — string that appears only in edit code; export must not contain it.
  - `Core.buildViewerScript() => string` — concatenated source of the serializable functions + `initViewer()` call.
  - `Core.buildExportHtml(state) => string` — full self-contained `index.html` (inline VIEW_CSS + viewer script + `window.__ALBUM__` via `safeJson`).

- [ ] **Step 1: Write failing tests** — append

```js
test('buildExportHtml embeds data safely and is self-contained', () => {
  const s = Core.createDefaultState();
  s.pages[0].items.push({ id: 'n1', type: 'note', text: 'A </script><b>x</b> & B', x: 1, y: 1, w: 200, rotation: 0, z: 1 });
  const html = Core.buildExportHtml(s);
  assert.ok(html.startsWith('<!doctype html>'));
  assert.ok(html.includes('<style>'));
  assert.ok(html.includes('window.__ALBUM__'));
  // raw script-break must be neutralized inside the data blob
  assert.ok(!html.includes('A </script>'));
  assert.ok(html.includes('\\u003c'));
});

test('buildExportHtml contains NO edit-only code', () => {
  const html = Core.buildExportHtml(Core.createDefaultState());
  assert.ok(!html.includes(Core.EDIT_SENTINEL));
  assert.ok(!html.toLowerCase().includes('addphoto'));
});

test('buildViewerScript includes the renderer + encodeSrc + init call', () => {
  const js = Core.buildViewerScript();
  assert.ok(js.includes('function renderItemEl'));
  assert.ok(js.includes('function encodeSrc'));
  assert.ok(js.includes('initViewer();'));
});
```

- [ ] **Step 2: Run to verify failure**

Run: `cd /d/Graduate && node --test`
Expected: FAIL — `Core.buildExportHtml is not a function`.

- [ ] **Step 3: Implement in `core.js`** (add before return)

```js
  const EDIT_SENTINEL = 'EDIT_ONLY_DO_NOT_EXPORT';

  const VIEW_CSS = [
    ":root{--paper:#FFF9F0;--ink:#4A3B35;--primary:#FF8FB1;--secondary:#FFD670;",
    "--mint:#A8E6CF;--peach:#FFB5A7;--lavender:#C9B6E4;--sky:#A0D2EB;--coral:#FF9A8B;--tape-color:var(--secondary);--note-color:var(--peach);}",
    "*{box-sizing:border-box;}",
    "html,body{margin:0;height:100%;background:#F3E9DA;color:var(--ink);",
    "font-family:'Quicksand','Segoe UI',system-ui,sans-serif;}",
    ".stage{display:flex;align-items:center;justify-content:center;min-height:100vh;overflow:hidden;padding:24px;}",
    "#album{position:relative;}",
    ".page{position:absolute;top:0;left:0;background:var(--paper);border-radius:14px;",
    "box-shadow:0 18px 40px rgba(74,59,53,.22);overflow:hidden;transform-origin:top left;",
    "background-image:radial-gradient(rgba(74,59,53,.035) 1px,transparent 1px);background-size:22px 22px;}",
    ".page.is-hidden{display:none;}",
    ".item{position:absolute;}",
    ".polaroid{background:#fff;padding:12px 12px 44px;border-radius:6px;box-shadow:0 8px 18px rgba(74,59,53,.22);position:relative;}",
    ".polaroid img{display:block;width:100%;height:auto;border-radius:2px;}",
    ".polaroid .caption{position:absolute;left:0;right:0;bottom:10px;text-align:center;font-size:18px;color:var(--ink);}",
    ".polaroid::before{content:'';position:absolute;top:-14px;left:50%;transform:translateX(-50%) rotate(-4deg);",
    "width:78px;height:26px;background:var(--tape-color);opacity:.75;border-radius:2px;box-shadow:0 2px 4px rgba(0,0,0,.08);}",
    ".img-missing{min-height:120px;display:flex;align-items:center;justify-content:center;padding:10px;",
    "background:repeating-linear-gradient(45deg,#f6ede0,#f6ede0 8px,#efe2d0 8px,#efe2d0 16px);color:var(--ink);font-size:13px;word-break:break-all;border-radius:2px;}",
    ".note-paper{background:var(--note-color);color:var(--ink);padding:16px 18px;border-radius:4px;",
    "box-shadow:0 6px 14px rgba(74,59,53,.18);border:1px solid rgba(74,59,53,.12);line-height:1.5;",
    "font-size:20px;max-height:520px;overflow:hidden;white-space:pre-wrap;word-wrap:break-word;}",
    ".page-cover,.page-closing{display:flex;flex-direction:column;align-items:center;justify-content:center;text-align:center;gap:14px;padding:60px;}",
    ".cover-title,.closing-msg{font-family:'Dancing Script',cursive;color:var(--ink);}",
    ".cover-title{font-size:56px;}.cover-recipient{font-size:80px;font-family:'Dancing Script',cursive;color:var(--primary);text-shadow:0 2px 0 rgba(255,255,255,.6);}",
    ".cover-date{font-size:22px;opacity:.75;}",
    ".closing-msg{font-size:44px;}.closing-sig{font-size:26px;font-family:'Dancing Script',cursive;opacity:.8;}",
    ".nav{position:fixed;bottom:22px;left:50%;transform:translateX(-50%);display:flex;align-items:center;gap:14px;",
    "background:rgba(255,255,255,.82);padding:10px 16px;border-radius:999px;box-shadow:0 8px 20px rgba(74,59,53,.2);}",
    ".nav button{border:0;background:var(--primary);color:#fff;width:40px;height:40px;border-radius:50%;font-size:20px;cursor:pointer;}",
    ".nav button:focus-visible,.nav .dot:focus-visible{outline:2px solid var(--ink);outline-offset:2px;}",
    ".nav .dots{display:flex;gap:6px;}",
    ".nav .dot{width:10px;height:10px;border-radius:50%;background:rgba(74,59,53,.25);border:0;padding:0;cursor:pointer;}",
    ".nav .dot.active{background:var(--primary);}",
    ".page{transition:opacity .45s ease,transform .45s ease;}",
    ".page.turn-enter{opacity:0;transform:translateX(40px) rotateY(8deg);}",
    "@media (prefers-reduced-motion: reduce){.page{transition:none;}.page.turn-enter{opacity:1;transform:none;}}"
  ].join('');

  function buildViewerScript() {
    const fns = [encodeSrc, hashStr, deterministicTilt, renderItemEl, renderPage, renderAlbum];
    let src = fns.map(function (f) { return f.toString(); }).join('\n');
    // inline constants the functions rely on
    src = 'var PAGE_W=' + PAGE_W + ',PAGE_H=' + PAGE_H + ';\n' + src + '\n';
    // viewer bootstrap + nav (defined as a string template in Task 6: VIEW_NAV_JS)
    src += (typeof VIEW_NAV_JS === 'string' ? VIEW_NAV_JS : '') + '\n';
    src += 'function initViewer(){var s=window.__ALBUM__;renderAlbum(document.getElementById("album"),s);if(typeof initViewerNav==="function")initViewerNav();}\n';
    src += 'document.addEventListener("DOMContentLoaded",initViewer);';
    return src;
  }

  const FONT_LINK = '<link rel="preconnect" href="https://fonts.googleapis.com">' +
    '<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>' +
    '<link href="https://fonts.googleapis.com/css2?family=Dancing+Script:wght@500;700&family=Quicksand:wght@400;500;600&display=swap&subset=vietnamese" rel="stylesheet">';

  function buildExportHtml(state) {
    return '<!doctype html>' +
      '<html lang="vi"><head><meta charset="utf-8">' +
      '<meta name="viewport" content="width=device-width,initial-scale=1">' +
      '<title>' + escapeHtml((state.cover && state.cover.title) || 'Album') +
      ' ' + escapeHtml((state.cover && state.cover.recipient) || '') + '</title>' +
      FONT_LINK +
      '<style>' + VIEW_CSS + '</style></head>' +
      '<body><div class="stage"><div id="album"></div></div>' +
      '<script>window.__ALBUM__=' + safeJson(state) + ';</' + 'script>' +
      '<script>' + buildViewerScript() + '</' + 'script>' +
      '</body></html>';
  }
```

Add to return object: `VIEW_CSS, EDIT_SENTINEL, buildViewerScript, buildExportHtml`.

> Note: `VIEW_NAV_JS` / `initViewerNav` are added in Task 6. `buildViewerScript` already tolerates their absence (the `typeof` guards), so tests here pass now; Task 6 fills nav in.

- [ ] **Step 4: Run to verify pass**

Run: `cd /d/Graduate && node --test`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
cd /d/Graduate && git add -A && git commit -m "feat: VIEW_CSS + self-contained export builder (safeJson data, no edit code)"
```

---

### Task 6: Flip navigation — `VIEW_NAV_JS` / `initViewerNav` (arrows, keys, dots, swipe, reduced-motion)

**Files:**
- Modify: `d:\Graduate\core.js`
- Modify: `d:\Graduate\tests\core.test.js`

**Interfaces:**
- Produces:
  - `Core.VIEW_NAV_JS: string` — source (as a string) defining `initViewerNav()`: shows one `.page` at a time, builds a `.nav` bar (prev/next + dots), wires `←/→/Space`, click-corner, touch swipe, and honors `prefers-reduced-motion`.
- Consumes: `buildViewerScript()` (Task 5) already appends `VIEW_NAV_JS` and calls `initViewerNav()`.

- [ ] **Step 1: Write failing tests** — append

```js
test('VIEW_NAV_JS defines initViewerNav and honors reduced motion', () => {
  assert.strictEqual(typeof Core.VIEW_NAV_JS, 'string');
  assert.ok(Core.VIEW_NAV_JS.includes('function initViewerNav'));
  assert.ok(Core.VIEW_NAV_JS.includes('prefers-reduced-motion'));
});

test('buildViewerScript now inlines the nav', () => {
  const js = Core.buildViewerScript();
  assert.ok(js.includes('function initViewerNav'));
});

test('exported html carries nav + keyboard handling', () => {
  const html = Core.buildExportHtml(Core.createDefaultState());
  assert.ok(html.includes('initViewerNav'));
  assert.ok(html.includes('ArrowRight'));
});
```

- [ ] **Step 2: Run to verify failure**

Run: `cd /d/Graduate && node --test`
Expected: FAIL — `VIEW_NAV_JS` is undefined / not a string.

- [ ] **Step 3: Implement `VIEW_NAV_JS` in `core.js`** (add BEFORE `buildViewerScript`, as a string constant so it serializes verbatim)

```js
  const VIEW_NAV_JS = [
    "function initViewerNav(){",
    "  var pages=[].slice.call(document.querySelectorAll('#album .page'));",
    "  if(!pages.length)return;",
    "  var reduce=window.matchMedia&&window.matchMedia('(prefers-reduced-motion: reduce)').matches;",
    "  var idx=0;",
    "  function fit(){",
    "    var p=pages[0];var pad=48;",
    "    var k=Math.min((window.innerWidth-pad)/PAGE_W,(window.innerHeight-120)/PAGE_H,1);",
    "    var album=document.getElementById('album');",
    "    album.style.width=(PAGE_W*k)+'px';album.style.height=(PAGE_H*k)+'px';",
    "    pages.forEach(function(pg){pg.style.transform='scale('+k+')';});",
    "  }",
    "  var nav=document.createElement('div');nav.className='nav';",
    "  var prev=document.createElement('button');prev.textContent='‹';prev.setAttribute('aria-label','Trang trước');",
    "  var next=document.createElement('button');next.textContent='›';next.setAttribute('aria-label','Trang sau');",
    "  var dots=document.createElement('div');dots.className='dots';",
    "  var dotEls=pages.map(function(_,i){var d=document.createElement('button');d.className='dot';d.setAttribute('aria-label','Trang '+(i+1));d.addEventListener('click',function(){go(i);});dots.appendChild(d);return d;});",
    "  nav.appendChild(prev);nav.appendChild(dots);nav.appendChild(next);document.body.appendChild(nav);",
    "  function show(){pages.forEach(function(pg,i){pg.classList.toggle('is-hidden',i!==idx);});dotEls.forEach(function(d,i){d.classList.toggle('active',i===idx);});}",
    "  function go(i){if(i<0||i>=pages.length)return;var cur=pages[i];idx=i;show();if(!reduce){cur.classList.add('turn-enter');requestAnimationFrame(function(){requestAnimationFrame(function(){cur.classList.remove('turn-enter');});});}}",
    "  prev.addEventListener('click',function(){go(idx-1);});",
    "  next.addEventListener('click',function(){go(idx+1);});",
    "  document.addEventListener('keydown',function(e){if(e.key==='ArrowRight'||e.key===' '){e.preventDefault();go(idx+1);}else if(e.key==='ArrowLeft'){go(idx-1);}});",
    "  var sx=null;var stage=document.querySelector('.stage')||document.body;",
    "  stage.addEventListener('touchstart',function(e){sx=e.touches[0].clientX;},{passive:true});",
    "  stage.addEventListener('touchend',function(e){if(sx===null)return;var dx=e.changedTouches[0].clientX-sx;if(Math.abs(dx)>50){go(idx+(dx<0?1:-1));}sx=null;},{passive:true});",
    "  stage.addEventListener('click',function(e){var r=stage.getBoundingClientRect();if(e.clientX>r.left+r.width*0.7)go(idx+1);else if(e.clientX<r.left+r.width*0.3)go(idx-1);});",
    "  window.addEventListener('resize',fit);fit();show();",
    "}"
  ].join('\n');
```

- [ ] **Step 4: Run to verify pass**

Run: `cd /d/Graduate && node --test`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
cd /d/Graduate && git add -A && git commit -m "feat: flip navigation (arrows/keys/dots/swipe/corner) + reduced-motion + scale-to-fit"
```

---

### Task 7: `editor.html` shell + `styles.css` + live preview render

**Files:**
- Create: `d:\Graduate\editor.html`
- Create: `d:\Graduate\styles.css`

**Interfaces:**
- Consumes: `Core.loadState`, `Core.createDefaultState`, `Core.renderAlbum`, `Core.VIEW_CSS`, `Core.PAGE_W/H` (via `editor-app.js` in Task 8).
- Produces: DOM anchors used by `editor-app.js`: `#album` (render target), `#view-style` (holds injected `VIEW_CSS`), `#toolbar` (edit chrome), `body.mode-edit`/`body.mode-view` classes.

- [ ] **Step 1: Create `editor.html`**

```html
<!doctype html>
<html lang="vi">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width,initial-scale=1">
  <title>Album tri ân — Editor</title>
  <link rel="preconnect" href="https://fonts.googleapis.com">
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
  <link href="https://fonts.googleapis.com/css2?family=Dancing+Script:wght@500;700&family=Quicksand:wght@400;500;600&display=swap&subset=vietnamese" rel="stylesheet">
  <style id="view-style"></style>   <!-- filled from Core.VIEW_CSS at boot -->
  <link rel="stylesheet" href="styles.css">   <!-- editor chrome only -->
</head>
<body class="mode-view">
  <div id="toolbar" hidden>
    <span class="tb-brand">🎓 Album</span>
    <button id="btn-add-photo">+ Ảnh</button>
    <button id="btn-add-note">+ Note (.txt)</button>
    <button id="btn-add-page">+ Trang</button>
    <button id="btn-del-page">Xóa trang</button>
    <span class="tb-sep"></span>
    <button id="btn-front">Đưa lên trước</button>
    <button id="btn-back">Đưa ra sau</button>
    <button id="btn-del-item">Xóa item</button>
    <span class="tb-sep"></span>
    <label class="tb-swatch">Accent <input type="color" id="accent-color" value="#A8E6CF"></label>
    <button id="btn-cover">Sửa bìa</button>
    <button id="btn-closing">Sửa trang kết</button>
    <span class="tb-sep"></span>
    <button id="btn-save-proj">💾 Lưu project</button>
    <button id="btn-load-proj">📂 Mở project</button>
    <button id="btn-preview">👁 Preview</button>
    <button id="btn-export">⬇ Export HTML</button>
    <span id="tb-status" class="tb-status"></span>
  </div>
  <div id="edit-hint" hidden></div>
  <div class="stage"><div id="album"></div></div>

  <input type="file" id="file-photo" accept="image/*" hidden>
  <input type="file" id="file-notes" accept=".txt,text/plain" multiple hidden>
  <input type="file" id="file-proj" accept=".json,application/json" hidden>

  <script src="core.js"></script>
  <script src="editor-app.js"></script>
</body>
</html>
```

- [ ] **Step 2: Create `styles.css`** (editor chrome only — album look comes from injected `VIEW_CSS`)

```css
/* Editor chrome. EDIT_ONLY_DO_NOT_EXPORT — never shipped to export. */
#toolbar{position:fixed;top:0;left:0;right:0;z-index:9999;display:flex;flex-wrap:wrap;gap:8px;
  align-items:center;padding:8px 12px;background:rgba(255,255,255,.94);
  box-shadow:0 2px 12px rgba(74,59,53,.18);font-family:'Quicksand',system-ui,sans-serif;color:#4A3B35;}
#toolbar button,#toolbar label{font:inherit;border:1px solid rgba(74,59,53,.2);background:#fff;
  color:#4A3B35;border-radius:10px;padding:6px 10px;cursor:pointer;}
#toolbar button:hover{background:#FFF3D6;}
#toolbar button:focus-visible,#toolbar input:focus-visible{outline:2px solid #4A3B35;outline-offset:2px;}
.tb-brand{font-weight:600;font-family:'Dancing Script',cursive;font-size:22px;}
.tb-sep{width:1px;height:22px;background:rgba(74,59,53,.2);}
.tb-status{margin-left:auto;font-size:13px;opacity:.75;}
body.mode-edit .stage{padding-top:64px;}
/* selection + drag handles, only in edit mode */
body.mode-edit .item{cursor:grab;}
body.mode-edit .item.selected{outline:2px dashed var(--primary);outline-offset:4px;}
.rotate-handle{position:absolute;top:-26px;left:50%;transform:translateX(-50%);width:20px;height:20px;
  border-radius:50%;background:#fff;border:2px solid var(--primary);cursor:grab;display:none;}
body.mode-edit .item.selected .rotate-handle{display:block;}
#edit-hint{position:fixed;bottom:16px;left:16px;z-index:9999;background:rgba(74,59,53,.9);color:#fff;
  padding:8px 12px;border-radius:10px;font-family:'Quicksand',sans-serif;font-size:13px;max-width:320px;}
@media (prefers-reduced-motion: reduce){*{scroll-behavior:auto;}}
```

- [ ] **Step 3: Manual verify (no logic yet, just structure)**

Open `d:\Graduate\editor.html` in Chrome (double-click → `file://`). Expected: page loads, fonts apply, no console errors except (acceptable) that `editor-app.js` does nothing yet. Toolbar hidden (still `mode-view`).

- [ ] **Step 4: Commit**

```bash
cd /d/Graduate && git add -A && git commit -m "feat: editor.html shell + editor chrome styles"
```

---

### Task 8: `editor-app.js` — boot, mode gating, render, add photo/note, selection, drag/rotate, z-order, pages, undo, autosave

**Files:**
- Create: `d:\Graduate\editor-app.js`

**Interfaces:**
- Consumes: global `Core`.
- Produces: the interactive editor. Internal state: `state` (AlbumState), `selectedId`, `undoStack`, `currentPageEl`.

> This is the largest task. It is split into checkpointed steps but committed once at the end (single interactive deliverable). Each step is additive to `editor-app.js`.

- [ ] **Step 1: Boot — inject VIEW_CSS, load state, gate edit to `file://`, render**

```js
'use strict';
(function () {
  // EDIT_ONLY_DO_NOT_EXPORT — this whole file is editor-only, never exported.
  var LS_KEY = 'tribute-album-v1';
  var isLocal = location.protocol === 'file:' || location.hostname === 'localhost' || location.hostname === '127.0.0.1';
  var state, selectedId = null, undoStack = [], saveTimer = null;

  // Single source of truth for album look:
  document.getElementById('view-style').textContent = Core.VIEW_CSS;

  function loadInitial() {
    var raw = null;
    try { raw = localStorage.getItem(LS_KEY); } catch (e) { raw = null; }
    state = Core.loadState(raw);
  }

  function status(msg) {
    var el = document.getElementById('tb-status'); if (el) el.textContent = msg || '';
  }

  function autosave() {
    clearTimeout(saveTimer);
    saveTimer = setTimeout(function () {
      try { localStorage.setItem(LS_KEY, JSON.stringify(state)); status('Đã lưu tạm ' + new Date().toLocaleTimeString()); }
      catch (e) { status('⚠ Không lưu được localStorage — nhớ Lưu project .json'); }
    }, 400);
  }

  function pushUndo() {
    undoStack.push(JSON.stringify(state));
    if (undoStack.length > 30) undoStack.shift();
  }
  function undo() {
    if (!undoStack.length) return;
    state = JSON.parse(undoStack.pop());
    selectedId = null; render(); autosave();
  }

  function render() {
    Core.renderAlbum(document.getElementById('album'), state);
    if (document.body.classList.contains('mode-edit')) decorateForEdit();
    fitScale();
  }

  // scale current page to viewport (edit mode shows one page too)
  function fitScale() {
    var pages = [].slice.call(document.querySelectorAll('#album .page'));
    var k = Math.min((window.innerWidth - 48) / Core.PAGE_W, (window.innerHeight - 130) / Core.PAGE_H, 1);
    var album = document.getElementById('album');
    album.style.width = (Core.PAGE_W * k) + 'px';
    album.style.height = (Core.PAGE_H * k) + 'px';
    pages.forEach(function (pg) { pg.style.transform = 'scale(' + k + ')'; });
    album._scale = k;
    showOnlyCurrentPage();
  }

  var currentPageIndex = 0;
  function allPageEls() { return [].slice.call(document.querySelectorAll('#album .page')); }
  function showOnlyCurrentPage() {
    var pages = allPageEls();
    if (currentPageIndex >= pages.length) currentPageIndex = pages.length - 1;
    if (currentPageIndex < 0) currentPageIndex = 0;
    pages.forEach(function (p, i) { p.classList.toggle('is-hidden', i !== currentPageIndex); });
  }

  window.addEventListener('resize', fitScale);

  loadInitial();
  document.body.className = 'mode-view';
  render();

  if (isLocal) { document.getElementById('toolbar').hidden = false; enterEdit(); }
  else { showHostedHint(); }

  function showHostedHint() {
    var h = document.getElementById('edit-hint'); h.hidden = false;
    h.textContent = 'Đang xem online — chế độ sửa chỉ bật khi mở file bằng máy (file://).';
  }
```

> The IIFE stays open; later steps append inside it and it is closed in the final step.

- [ ] **Step 2: Mode toggle + edit decoration (selection outline, rotate handle) + interior-page index helpers**

```js
  function enterEdit() { document.body.className = 'mode-edit'; render(); bindToolbar(); }
  function enterPreview() { document.body.className = 'mode-view'; selectedId = null; render(); }

  function decorateForEdit() {
    var items = [].slice.call(document.querySelectorAll('#album .page .item'));
    items.forEach(function (el) {
      var id = el.getAttribute('data-id');
      if (id === selectedId) {
        el.classList.add('selected');
        var h = document.createElement('div'); h.className = 'rotate-handle';
        el.appendChild(h);
        bindRotate(h, el, id);
      }
      bindDrag(el, id);
    });
  }

  // find item + its page by id
  function findItem(id) {
    for (var pi = 0; pi < state.pages.length; pi++) {
      var arr = state.pages[pi].items;
      for (var i = 0; i < arr.length; i++) if (arr[i].id === id) return { item: arr[i], page: state.pages[pi] };
    }
    return null;
  }

  // which interior page is currently shown? cover=index0, pages start at 1
  function currentInteriorPage() {
    // pages array of DOM: [cover, ...interiorPages, closing]
    var interiorIdx = currentPageIndex - 1;
    if (interiorIdx < 0 || interiorIdx >= state.pages.length) return null;
    return state.pages[interiorIdx];
  }
```

- [ ] **Step 3: Add photo (real path + onerror already in renderer) and add notes from `.txt` (UTF-8)**

```js
  function uid(prefix) { return prefix + '-' + Math.abs(Core.hashStr(prefix + state.pages.length + Date.now())).toString(36); }

  function addItemToCurrentPage(item) {
    var pg = currentInteriorPage();
    if (!pg) { alert('Hãy mở một trang trong (không phải bìa/trang kết) để thêm.'); return; }
    var place = Core.cascadePlacement(pg.items.length);
    item.x = place.x; item.y = place.y;
    item.rotation = item.type === 'note' ? Core.deterministicTilt(item.id, 1.5) : Core.deterministicTilt(item.id, 5);
    item.z = pg.items.length + 1;
    pushUndo(); pg.items.push(item); selectedId = item.id; render(); autosave();
  }

  document.getElementById('btn-add-photo').addEventListener('click', function () {
    document.getElementById('file-photo').click();
  });
  document.getElementById('file-photo').addEventListener('change', function (e) {
    var f = e.target.files[0]; if (!f) return;
    var name = f.name;
    addItemToCurrentPage({ id: uid('ph'), type: 'photo', src: 'photos/' + name, alt: '', caption: '', w: 260, color: '#FFD670', tape: 'washi' });
    status('Đã thêm ảnh. Nhớ chép "' + name + '" vào folder photos/ cạnh editor.html.');
    e.target.value = '';
  });

  document.getElementById('btn-add-note').addEventListener('click', function () {
    document.getElementById('file-notes').click();
  });
  document.getElementById('file-notes').addEventListener('change', function (e) {
    var files = [].slice.call(e.target.files); if (!files.length) return;
    files.forEach(function (f) {
      var r = new FileReader();
      r.onload = function () {
        addItemToCurrentPage({ id: uid('nt'), type: 'note', text: String(r.result), w: 240, color: '#FFB5A7' });
      };
      r.readAsText(f, 'UTF-8');
    });
    e.target.value = '';
  });
```

- [ ] **Step 4: Selection + drag (pointer events, scale-aware) + rotate**

```js
  function bindDrag(el, id) {
    el.addEventListener('pointerdown', function (ev) {
      if (ev.target.classList.contains('rotate-handle')) return;
      ev.preventDefault();
      selectedId = id; decorateSelection();
      var rec = findItem(id); if (!rec) return;
      var scale = document.getElementById('album')._scale || 1;
      var startX = ev.clientX, startY = ev.clientY, ox = rec.item.x, oy = rec.item.y;
      var moved = false;
      function move(e) {
        moved = true;
        var nx = ox + (e.clientX - startX) / scale;
        var ny = oy + (e.clientY - startY) / scale;
        rec.item.x = Math.max(0, Math.min(Core.PAGE_W - 20, nx));
        rec.item.y = Math.max(0, Math.min(Core.PAGE_H - 20, ny));
        el.style.left = rec.item.x + 'px'; el.style.top = rec.item.y + 'px';
      }
      function up() {
        document.removeEventListener('pointermove', move);
        document.removeEventListener('pointerup', up);
        if (moved) { pushUndo(); autosave(); }
      }
      pushUndoLater();
      document.addEventListener('pointermove', move);
      document.addEventListener('pointerup', up);
    });
  }
  function pushUndoLater() { /* snapshot taken lazily on first move via up() */ }

  function bindRotate(handle, el, id) {
    handle.addEventListener('pointerdown', function (ev) {
      ev.preventDefault(); ev.stopPropagation();
      var rec = findItem(id); if (!rec) return;
      var box = el.getBoundingClientRect();
      var cx = box.left + box.width / 2, cy = box.top + box.height / 2;
      function move(e) {
        var ang = Math.atan2(e.clientY - cy, e.clientX - cx) * 180 / Math.PI + 90;
        rec.item.rotation = Math.round(ang);
        el.style.transform = 'rotate(' + rec.item.rotation + 'deg)';
      }
      function up() { document.removeEventListener('pointermove', move); document.removeEventListener('pointerup', up); pushUndo(); autosave(); }
      document.addEventListener('pointermove', move); document.addEventListener('pointerup', up);
    });
  }

  function decorateSelection() {
    var items = [].slice.call(document.querySelectorAll('#album .item'));
    items.forEach(function (el) {
      var sel = el.getAttribute('data-id') === selectedId;
      el.classList.toggle('selected', sel);
      if (sel && !el.querySelector('.rotate-handle')) {
        var h = document.createElement('div'); h.className = 'rotate-handle'; el.appendChild(h);
        bindRotate(h, el, selectedId);
      }
    });
  }
```

- [ ] **Step 5: z-order, delete item, add/delete page, page nav in edit, undo key, accent color, cover/closing edit**

```js
  function selectedRec() { return selectedId ? findItem(selectedId) : null; }

  document.getElementById('btn-front').addEventListener('click', function () {
    var r = selectedRec(); if (!r) return; pushUndo();
    var maxZ = r.page.items.reduce(function (m, it) { return Math.max(m, it.z || 0); }, 0);
    r.item.z = maxZ + 1; render(); autosave();
  });
  document.getElementById('btn-back').addEventListener('click', function () {
    var r = selectedRec(); if (!r) return; pushUndo();
    var minZ = r.page.items.reduce(function (m, it) { return Math.min(m, it.z || 0); }, 999);
    r.item.z = minZ - 1; render(); autosave();
  });
  document.getElementById('btn-del-item').addEventListener('click', function () {
    var r = selectedRec(); if (!r) return; pushUndo();
    r.page.items = r.page.items.filter(function (it) { return it.id !== selectedId; });
    selectedId = null; render(); autosave();
  });

  document.getElementById('btn-add-page').addEventListener('click', function () {
    pushUndo();
    var id = 'p-' + Math.abs(Core.hashStr('page' + Date.now())).toString(36);
    state.pages.push({ id: id, items: [] });
    currentPageIndex = state.pages.length; // land on the new interior page (cover=0)
    render(); autosave();
  });
  document.getElementById('btn-del-page').addEventListener('click', function () {
    var pg = currentInteriorPage(); if (!pg) { alert('Chọn một trang trong để xóa.'); return; }
    if (state.pages.length <= 1) { alert('Cần ít nhất 1 trang.'); return; }
    if (!confirm('Xóa trang này và toàn bộ item trên đó?')) return;
    pushUndo();
    state.pages = state.pages.filter(function (p) { return p.id !== pg.id; });
    currentPageIndex = Math.max(0, currentPageIndex - 1);
    render(); autosave();
  });

  document.getElementById('accent-color').addEventListener('input', function (e) {
    var r = selectedRec();
    if (r && r.item.type === 'note') { pushUndo(); r.item.color = e.target.value; }
    else if (r && r.item.type === 'photo') { pushUndo(); r.item.color = e.target.value; }
    else { state.theme.accent = e.target.value; }
    render(); autosave();
  });

  document.getElementById('btn-cover').addEventListener('click', function () {
    pushUndo();
    state.cover.recipient = prompt('Tên người nhận:', state.cover.recipient) || state.cover.recipient;
    state.cover.title = prompt('Tiêu đề:', state.cover.title) || state.cover.title;
    state.cover.date = prompt('Ngày (vd 2026):', state.cover.date) || state.cover.date;
    currentPageIndex = 0; render(); autosave();
  });
  document.getElementById('btn-closing').addEventListener('click', function () {
    pushUndo();
    state.closing.message = prompt('Lời nhắn kết:', state.closing.message) || state.closing.message;
    state.closing.signature = prompt('Ký tên:', state.closing.signature) || state.closing.signature;
    currentPageIndex = allPageEls().length - 1; render(); autosave();
  });

  document.addEventListener('keydown', function (e) {
    if (!document.body.classList.contains('mode-edit')) return;
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') { e.preventDefault(); undo(); }
    else if (e.key === 'Delete' && selectedId) { document.getElementById('btn-del-item').click(); }
    else if (e.key === 'ArrowRight') { currentPageIndex++; showOnlyCurrentPage(); }
    else if (e.key === 'ArrowLeft') { currentPageIndex--; showOnlyCurrentPage(); }
  });
```

- [ ] **Step 6: `bindToolbar` (preview/save/load/export wiring stubs → real in Task 9) + close IIFE**

```js
  function bindToolbar() {
    // idempotent guard
    if (bindToolbar._done) return; bindToolbar._done = true;
    document.getElementById('btn-preview').addEventListener('click', function () {
      if (document.body.classList.contains('mode-edit')) enterPreview(); else enterEdit();
    });
    // save/load/export wired in Task 9
    if (typeof wireProjectIO === 'function') wireProjectIO({
      getState: function () { return state; },
      setState: function (s) { state = s; selectedId = null; render(); autosave(); },
      status: status
    });
    if (typeof wireExport === 'function') wireExport({ getState: function () { return state; }, status: status });
  }

  // expose a tiny bridge for Task 9 modules loaded in same file scope
  window.__EDITOR__ = { get state() { return state; }, render: render, status: status };
})();
```

- [ ] **Step 7: Manual verify (core edit loop)**

1. Put 1–2 image files into `d:\Graduate\photos\` (e.g. `test1.jpg`).
2. Open `editor.html` via `file://`. Toolbar visible, `mode-edit`.
3. Click **+ Trang** → **+ Ảnh** → pick `test1.jpg`. Expected: polaroid appears; if filename mismatched, a hatched placeholder shows the path.
4. Drag it — moves under cursor 1:1 despite scaling. Select → rotate handle appears → rotate works.
5. Create a `.txt` in `notes/` with Vietnamese + a `<` char; **+ Note** → pick it. Expected: text shows literally (including `<`), diacritics correct.
6. Reload page. Expected: layout persists (localStorage). Ctrl+Z undoes last change.

- [ ] **Step 8: Commit**

```bash
cd /d/Graduate && git add -A && git commit -m "feat: editor interactions (add/drag/rotate/z-order/pages/undo/autosave)"
```

---

### Task 9: Project Save/Load (.json) + Export (download index.html)

**Files:**
- Create: `d:\Graduate\editor-io.js`
- Modify: `d:\Graduate\editor.html` (add `<script src="editor-io.js"></script>` before `editor-app.js`)

**Interfaces:**
- Produces (globals, called by `editor-app.js` `bindToolbar`):
  - `window.wireProjectIO({getState,setState,status})` — wires `#btn-save-proj` (download `album.json`), `#btn-load-proj` + `#file-proj` (read `.json` via FileReader, `Core.loadState`).
  - `window.wireExport({getState,status})` — wires `#btn-export`: build via `Core.buildExportHtml`, download `index.html`.
- Consumes: `Core.buildExportHtml`, `Core.loadState`.

> Load order matters: `editor-io.js` defines the `wire*` globals; `editor-app.js` calls them from `bindToolbar`. Add the script tag ABOVE `editor-app.js`.

- [ ] **Step 1: Edit `editor.html`** — insert before the `editor-app.js` line:

```html
  <script src="editor-io.js"></script>
```

(Final script order: `core.js`, `editor-io.js`, `editor-app.js`.)

- [ ] **Step 2: Create `editor-io.js`**

```js
'use strict';
// EDIT_ONLY_DO_NOT_EXPORT
(function () {
  function download(filename, text, mime) {
    var blob = new Blob([text], { type: mime || 'text/plain;charset=utf-8' });
    var url = URL.createObjectURL(blob);
    var a = document.createElement('a');
    a.href = url; a.download = filename; document.body.appendChild(a);
    a.click(); document.body.removeChild(a);
    setTimeout(function () { URL.revokeObjectURL(url); }, 1000);
  }

  window.wireProjectIO = function (api) {
    document.getElementById('btn-save-proj').addEventListener('click', function () {
      download('album.json', JSON.stringify(api.getState(), null, 2), 'application/json;charset=utf-8');
      api.status('Đã tải album.json — giữ file này làm bản gốc.');
    });
    document.getElementById('btn-load-proj').addEventListener('click', function () {
      document.getElementById('file-proj').click();
    });
    document.getElementById('file-proj').addEventListener('change', function (e) {
      var f = e.target.files[0]; if (!f) return;
      var r = new FileReader();
      r.onload = function () {
        var s = Core.loadState(String(r.result));
        api.setState(s); api.status('Đã mở project.');
      };
      r.readAsText(f, 'UTF-8');
      e.target.value = '';
    });
  };

  window.wireExport = function (api) {
    document.getElementById('btn-export').addEventListener('click', function () {
      var s = api.getState();
      var interior = s.pages.reduce(function (n, p) { return n + p.items.length; }, 0);
      if (interior === 0 && !s.cover.recipient) { alert('Album trống — thêm ảnh/note trước khi export.'); return; }
      var html = Core.buildExportHtml(s);
      download('index.html', html, 'text/html;charset=utf-8');
      api.status('Đã export index.html. Đẩy index.html + folder photos/ lên GitHub.');
    });
  };
})();
```

- [ ] **Step 3: Manual verify (export integrity)**

1. In editor, click **Export HTML** → downloads `index.html`.
2. Move downloaded `index.html` into `d:\Graduate\` (next to `photos/`).
3. Serve over HTTP to simulate host: `cd /d/Graduate && python -m http.server 8000` → open `http://localhost:8000/index.html`.
4. Expected: cover + pages + closing render; photos load (encoded paths); notes show literal text incl. `<`; flip nav (arrows/keys/dots/swipe) works; no toolbar.
5. Verify no edit code shipped:

```bash
cd /d/Graduate && grep -c "EDIT_ONLY_DO_NOT_EXPORT" index.html    # expect 0
cd /d/Graduate && grep -ci "addphoto\|editor-app\|wireExport" index.html   # expect 0
```

- [ ] **Step 4: Commit**

```bash
cd /d/Graduate && git add -A && git commit -m "feat: project save/load (.json) + export to self-contained index.html"
```

---

### Task 10: README + GitHub Pages docs + final QA sweep + reduced-motion/a11y verification

**Files:**
- Create: `d:\Graduate\README.md`

**Interfaces:** none (documentation + verification).

- [ ] **Step 1: Create `README.md`**

````markdown
# 🎓 Album tri ân tốt nghiệp

Album ảnh dạng lật, cute, tự sắp bố cục — chạy offline, host free trên GitHub Pages.

## Làm album (trên máy bạn)
1. Bỏ ảnh vào folder `photos/` (tên file không dấu cho chắc).
2. (Tùy chọn) Soạn note trong các file `.txt` (lưu **UTF-8**), để trong `notes/`.
3. Mở `editor.html` bằng cách **double-click** (chạy `file://`). Thanh công cụ hiện ra.
4. **+ Trang** → **+ Ảnh** (chọn ảnh đã bỏ trong `photos/`) → kéo/xoay/sắp xếp.
   **+ Note** để nạp file `.txt`. **Sửa bìa** / **Sửa trang kết** cho lời nhắn.
5. **💾 Lưu project** → tải `album.json` (bản gốc, mở lại bằng **📂 Mở project**).
6. **👁 Preview** để xem thử sạch.

## Xuất & host
1. Bấm **⬇ Export HTML** → tải `index.html`.
2. Đặt `index.html` (vừa tải) + folder `photos/` vào repo GitHub.
3. Repo → **Settings → Pages** → Source: `main`, folder `/ (root)` → Save.
4. Sau ~1 phút truy cập `https://<user>.github.io/<repo>/`.

## Lưu ý
- Chế độ **sửa chỉ chạy khi mở bằng `file://`** trên máy; bản host chỉ để xem.
- `localStorage` là bản lưu tạm; **bản gốc là `album.json`** — nhớ Lưu project.
- Ảnh phải nằm trong `photos/` với **đúng tên** như khi thêm.
- Note file lưu UTF-8 để dấu tiếng Việt không lỗi.
````

- [ ] **Step 2: Run full unit test suite**

Run: `cd /d/Graduate && node --test`
Expected: PASS — all Core tests green.

- [ ] **Step 3: Accessibility + reduced-motion manual sweep**

1. In OS settings enable "reduce motion" (Windows: Settings → Accessibility → Visual effects → Animation off). Reload hosted `index.html`. Expected: page flips are instant cuts, no confetti/float.
2. Keyboard-only: Tab to nav buttons → `:focus-visible` outline visible; `←/→/Space` flips pages.
3. Contrast spot-check: note/title/caption text is `--ink` (#4A3B35) on paper/pastel — legible.
4. Screen reader (optional, NVDA): images announce `alt`/caption; empty-alt decorative images skipped.

- [ ] **Step 4: Cross-scenario manual QA**

1. Missing photo: rename a file in `photos/` after adding → reload → hatched placeholder with filename, layout intact.
2. Long note: load a `.txt` with ~500 words → note clamps height, text stays readable, no page overflow.
3. Corrupt localStorage: in devtools `localStorage.setItem('tribute-album-v1','{bad')` → reload editor → falls back to sample album (no white screen).
4. Special chars: note containing `<script>alert(1)</script>` → renders as literal text in editor AND in exported page (view source: appears unicode-escaped in `__ALBUM__`, rendered via textContent). No alert fires.

- [ ] **Step 5: Commit + tag**

```bash
cd /d/Graduate && git add -A && git commit -m "docs: README (usage + GitHub Pages) + QA sweep"
git tag v1.0.0
```

---

## Self-Review

**1. Spec coverage:**
- §4 architecture (editor.html/index.html split, canvas+scale, file:// img) → Tasks 5,7,8; export Task 9. ✔
- §5 modes (view/edit/preview, edit gated file://, export template-string+Blob) → Tasks 8 (gating), 8/9 (preview/export). ✔
- §6 data model (cover/closing/pages/items, alt, selectedId, undo) → Tasks 3,4,8. ✔
- §7 add photo real path+onerror, encodeSrc, notes .txt UTF-8, cascade placement → Tasks 2,4,8. ✔
- §8 palette + `--ink` + note swatch (no cream) → Task 5 VIEW_CSS + Task 8 accent. ✔
- §9 fonts (Dancing Script + Quicksand, VN subset, fallback, blacklist) → Tasks 5,7 (font links). ✔
- §10 cover/closing design, polaroid object-fit, note ±1.5°, nav affordances, focus-visible, reduced-motion, alt, special states → Tasks 4,5,6,8,10. ✔
- §11 file structure → all tasks; README Task 10. ✔
- §12 robustness (localStorage file:// unreliable → json save/load, corruption fallback, undo, mount-on-flip via one-page show, UTF-8, no canvas taint) → Tasks 3,6,8,9. ✔
- §13 testing → node tests Tasks 1–6; manual sweeps Tasks 7–10. ✔

**2. Placeholder scan:** No "TBD/TODO"; every code step has full code; manual-verify steps give exact commands + expected observations. `pushUndoLater()` is an intentional no-op with a comment (snapshot taken on drag-end) — not a placeholder. ✔

**3. Type consistency:** `Core.*` names (`escapeHtml, encodeSrc, hashStr, deterministicTilt, cascadePlacement, safeJson, STATE_VERSION, createDefaultState, migrate, loadState, PAGE_W, PAGE_H, renderItemEl, renderPage, renderAlbum, initViewer, VIEW_CSS, VIEW_NAV_JS, EDIT_SENTINEL, buildViewerScript, buildExportHtml`) are defined once and reused consistently. `wireProjectIO`/`wireExport` defined in Task 9, called in Task 8 `bindToolbar` (load order fixed in Task 9 Step 1). Item shape (`id,type,src,alt,caption,x,y,rotation,w,z,tape,color` / `text`) consistent across renderer + editor. ✔

**Note on ordering:** Task 8 references `wireProjectIO`/`wireExport` guarded by `typeof ... === 'function'`, and Task 9 adds the script + defines them. If executed strictly in order, Task 8's Step 7 manual verify runs before Save/Load/Export exist — those buttons are inert until Task 9. This is expected and called out; core edit loop is fully testable at Task 8.
