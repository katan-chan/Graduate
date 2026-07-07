const test = require('node:test');
const assert = require('node:assert');
const Core = require('../core.js');

/* ---- escapeHtml ---- */
test('escapeHtml escapes all five HTML-significant chars', () => {
  assert.strictEqual(Core.escapeHtml('a & b < c > d " e \' f'),
    'a &amp; b &lt; c &gt; d &quot; e &#39; f');
});
test('escapeHtml coerces non-strings', () => {
  assert.strictEqual(Core.escapeHtml(42), '42');
});

/* ---- helpers ---- */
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
test('safeJson preserves ordinary spaces (only escapes line separators)', () => {
  const s = Core.safeJson({ t: 'a b c' });
  assert.deepStrictEqual(JSON.parse(s), { t: 'a b c' });
  assert.ok(s.includes('a b c'));
});
test('safeJson escapes U+2028 / U+2029', () => {
  const s = Core.safeJson({ t: 'x y z' });
  assert.ok(s.includes('\\u2028'));
  assert.ok(s.includes('\\u2029'));
  assert.deepStrictEqual(JSON.parse(s), { t: 'x y z' });
});

/* ---- state ---- */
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
  assert.strictEqual(Core.loadState('{"version":1}').pages.length, 1);
});
test('loadState round-trips a valid state and stamps version', () => {
  const s = Core.createDefaultState();
  s.cover.recipient = 'Minh';
  const back = Core.loadState(JSON.stringify(s));
  assert.strictEqual(back.cover.recipient, 'Minh');
  assert.strictEqual(back.version, Core.STATE_VERSION);
});

/* ---- renderer (with tiny DOM stub) ---- */
function installDomStub() {
  function El(tag) {
    this.tagName = tag; this.children = []; this.attributes = {};
    this.style = { setProperty: function (k, v) { this['_' + k] = v; } };
    this.className = ''; this.textContent = '';
  }
  El.prototype.appendChild = function (c) { this.children.push(c); return c; };
  El.prototype.setAttribute = function (k, v) { this.attributes[k] = String(v); };
  El.prototype.getAttribute = function (k) { return this.attributes[k]; };
  global.document = { createElement: function (t) { return new El(t); } };
}
test('renderItemEl builds a note with user text via textContent (no HTML injection)', () => {
  installDomStub();
  const el = Core.renderItemEl({ id: 'n1', type: 'note', text: '<b>hi</b> & bye', x: 10, y: 20, w: 200, rotation: 0, z: 1, color: '#FFB5A7' });
  const flat = JSON.stringify(el);
  assert.ok(flat.includes('<b>hi</b> & bye'));
  delete global.document;
});
test('renderItemEl builds a photo img with encoded src + alt', () => {
  installDomStub();
  const el = Core.renderItemEl({ id: 'p1', type: 'photo', src: 'photos/ảnh 1.jpg', alt: 'me', caption: '', x: 0, y: 0, w: 240, rotation: 0, z: 1 });
  const flat = JSON.stringify(el);
  assert.ok(flat.includes('photos/' + encodeURIComponent('ảnh 1.jpg')));
  assert.ok(flat.includes('"alt":"me"'));
  delete global.document;
});

/* ---- export builder ---- */
test('buildExportHtml embeds data safely and is self-contained', () => {
  const s = Core.createDefaultState();
  s.pages[0].items.push({ id: 'n1', type: 'note', text: 'A </script><b>x</b> & B', x: 1, y: 1, w: 200, rotation: 0, z: 1 });
  const html = Core.buildExportHtml(s);
  assert.ok(html.startsWith('<!doctype html>'));
  assert.ok(html.includes('<style>'));
  assert.ok(html.includes('window.__ALBUM__'));
  assert.ok(!html.includes('A </script>'));
  assert.ok(html.includes('\\u003c'));
});
test('buildExportHtml contains NO edit-only code', () => {
  const html = Core.buildExportHtml(Core.createDefaultState());
  assert.ok(!html.includes(Core.EDIT_SENTINEL));
  assert.ok(!html.toLowerCase().includes('addphoto'));
});
test('buildViewerScript includes the renderer + encodeSrc + init call + nav', () => {
  const js = Core.buildViewerScript();
  assert.ok(js.includes('function renderItemEl'));
  assert.ok(js.includes('function encodeSrc'));
  assert.ok(js.includes('function initViewerNav'));
  assert.ok(js.includes('document.addEventListener("DOMContentLoaded",initViewer)'));
});
test('VIEW_NAV_JS defines initViewerNav and honors reduced motion', () => {
  assert.strictEqual(typeof Core.VIEW_NAV_JS, 'string');
  assert.ok(Core.VIEW_NAV_JS.includes('function initViewerNav'));
  assert.ok(Core.VIEW_NAV_JS.includes('prefers-reduced-motion'));
});
test('exported html carries nav + keyboard handling', () => {
  const html = Core.buildExportHtml(Core.createDefaultState());
  assert.ok(html.includes('initViewerNav'));
  assert.ok(html.includes('ArrowRight'));
});
