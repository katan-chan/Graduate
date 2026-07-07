const test = require('node:test');
const assert = require('node:assert');
const Core = require('../core.js');

function realisticState() {
  const s = Core.createDefaultState();
  s.cover.recipient = 'Bảo Minh';
  s.cover.title = 'Chúc mừng tốt nghiệp';
  s.cover.date = '2026';
  s.closing.message = 'Ra trường rồi, "cứng cáp" & bay cao nhé <3';
  s.closing.signature = 'Nhóm bạn thân';
  s.pages = [
    { id: 'p1', items: [
      { id: 'ph1', type: 'photo', src: 'photos/ảnh vui.svg', alt: 'ngày tốt nghiệp', caption: 'Ngày ấy', x: 120, y: 90, rotation: -4, w: 260, z: 1, tape: 'washi', color: '#FFD670' },
      { id: 'nt1', type: 'note', text: 'Note có ký tự < & > và "trích dẫn" — phải hiện nguyên văn.', x: 500, y: 220, rotation: 1, w: 240, z: 2, color: '#FFB5A7' }
    ] },
    { id: 'p2', items: [
      { id: 'nt2', type: 'note', text: 'Trang 2 nè!', x: 200, y: 150, rotation: -1, w: 220, z: 1, color: '#A8E6CF' }
    ] }
  ];
  return s;
}

function extractScripts(html) {
  const out = [];
  const re = /<script>([\s\S]*?)<\/script>/g;
  let m;
  while ((m = re.exec(html)) !== null) out.push(m[1]);
  return out;
}

test('export: structural + safety invariants', () => {
  const html = Core.buildExportHtml(realisticState());
  assert.ok(html.startsWith('<!doctype html>'));
  assert.ok(html.includes('lang="vi"'));
  assert.ok(html.includes('charset="utf-8"'));
  assert.ok(html.includes('<style>'));
  assert.ok(html.includes('fonts.googleapis.com')); // fonts linked
  assert.ok(!html.includes(Core.EDIT_SENTINEL));
  assert.ok(!/editor-app|editor-io|wireExport|wireProjectIO|localStorage/.test(html));
  assert.ok(!html.toLowerCase().includes('addphoto'));
});

test('export: the two script blocks are SYNTACTICALLY VALID JS', () => {
  const html = Core.buildExportHtml(realisticState());
  const scripts = extractScripts(html);
  assert.strictEqual(scripts.length, 2, 'expected data script + viewer script');
  for (const body of scripts) {
    assert.doesNotThrow(function () { new Function(body); }, 'script body must parse as valid JS');
  }
});

test('export: data script, when run, reproduces the exact album state', () => {
  const state = realisticState();
  const html = Core.buildExportHtml(state);
  const dataScript = extractScripts(html)[0];
  const win = {};
  // running the data assignment is safe: it is just `window.__ALBUM__ = {...};`
  new Function('window', dataScript)(win);
  assert.deepStrictEqual(win.__ALBUM__, state);
});

test('export: user text with < & " is not present raw (neutralized in data blob)', () => {
  const html = Core.buildExportHtml(realisticState());
  // the literal note/closing text must not leak un-escaped into the HTML stream
  assert.ok(!html.includes('ký tự < &'));
  assert.ok(!html.includes('cáp" & bay'));
  // but round-trips correctly when the data script runs
  const win = {};
  new Function('window', extractScripts(html)[0])(win);
  assert.ok(win.__ALBUM__.pages[0].items[1].text.includes('< & >'));
  assert.ok(win.__ALBUM__.closing.message.includes('"cứng cáp" & bay'));
});

test('export: viewer script references the render + nav entry points', () => {
  const html = Core.buildExportHtml(realisticState());
  const viewer = extractScripts(html)[1];
  assert.ok(viewer.includes('function renderAlbum'));
  assert.ok(viewer.includes('function initViewerNav'));
  assert.ok(viewer.includes('DOMContentLoaded'));
});

test('export: viewer autoplays (setInterval) with configurable delay, no play button', () => {
  const s = realisticState();
  s.autoplayMs = 3000;
  const viewer = extractScripts(Core.buildExportHtml(s))[1];
  assert.ok(viewer.includes('setInterval'));
  assert.ok(viewer.includes('autoplayMs'));
  assert.ok(viewer.includes('startAuto'));
  // no dedicated play/pause control was added
  assert.ok(!/play\s*Btn|pauseBtn|aria-label='(Chạy|Tạm)/.test(viewer));
});
