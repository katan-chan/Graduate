(function (root, factory) {
  const CORE = factory();
  if (typeof module !== 'undefined' && module.exports) module.exports = CORE;
  else root.Core = CORE;
})(typeof window !== 'undefined' ? window : globalThis, function () {
  'use strict';

  /* ---------- pure helpers ---------- */

  function escapeHtml(s) {
    return String(s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }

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
    var LS = String.fromCharCode(0x2028), PS = String.fromCharCode(0x2029);
    return JSON.stringify(obj)
      .replace(/</g, '\\u003c').replace(/>/g, '\\u003e')
      .replace(/&/g, '\\u0026')
      .split(LS).join('\\u2028')
      .split(PS).join('\\u2029');
  }

  /* ---------- state ---------- */

  const STATE_VERSION = 1;

  // cover title/recipient/date as draggable note items (variant-styled, transparent)
  function coverItems(title, recipient, date) {
    return [
      { id: 'cv-title', type: 'note', variant: 'v-title', text: title || '', x: 220, y: 232, w: 600, rotation: 0, z: 2, color: '#4A3B35' },
      { id: 'cv-recipient', type: 'note', variant: 'v-recipient', text: recipient || '', x: 220, y: 320, w: 600, rotation: 0, z: 3, color: '#FF8FB1' },
      { id: 'cv-date', type: 'note', variant: 'v-date', text: date || '', x: 460, y: 470, w: 120, rotation: 0, z: 1, color: '#4A3B35' }
    ];
  }

  function createDefaultState() {
    return {
      version: STATE_VERSION,
      canvas: { w: 1040, h: 720 },
      theme: { primary: '#FF8FB1', secondary: '#FFD670', accent: '#A8E6CF' },
      cover: { recipient: 'Tên bạn', title: 'Chúc mừng tốt nghiệp', date: '', heroPhoto: '', items: coverItems('Chúc mừng tốt nghiệp', 'Tên bạn', '') },
      closing: { message: 'Chúc cậu luôn hạnh phúc và thành công!', signature: '' },
      pages: [{ id: 'p1', items: [] }]
    };
  }

  function migrate(data) {
    // v1 is current. Future: if (data.version < 2) { ...transform... }
    data.version = STATE_VERSION;
    if (!data.canvas || !data.canvas.w) data.canvas = { w: 1040, h: 720 };
    if (!data.theme) data.theme = createDefaultState().theme;
    if (!data.cover) data.cover = createDefaultState().cover;
    if (!data.closing) data.closing = createDefaultState().closing;
    if (data.cover && !Array.isArray(data.cover.items)) {
      data.cover.items = coverItems(data.cover.title, data.cover.recipient, data.cover.date);
    }
    // Text always wraps to fit its box now; drop any legacy 1-line flag.
    function stripNowrap(items) { if (Array.isArray(items)) items.forEach(function (it) { delete it.nowrap; }); }
    if (data.cover) stripNowrap(data.cover.items);
    if (Array.isArray(data.pages)) data.pages.forEach(function (p) { stripNowrap(p.items); });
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

  /* ---------- renderer (live + serializable) ---------- */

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
      if (item.variant) {
        note.className = 'cover-text ' + item.variant;
        if (item.color) note.style.color = item.color;
      } else {
        note.className = 'note-paper';
        if (item.color) note.style.setProperty('--note-color', item.color);
      }
      if (item.fontSize) note.style.fontSize = item.fontSize + 'px';
      note.textContent = item.text || '';
      el.appendChild(note);
    }
    return el;
  }

  function renderPage(page, cw, ch) {
    cw = cw || PAGE_W; ch = ch || PAGE_H;
    const p = document.createElement('div');
    p.className = 'page';
    p.setAttribute('data-page-id', page.id);
    p.style.width = cw + 'px';
    p.style.height = ch + 'px';
    (page.items || []).slice().sort(function (a, b) { return (a.z || 0) - (b.z || 0); })
      .forEach(function (it) { p.appendChild(renderItemEl(it)); });
    return p;
  }

  function renderAlbum(container, state) {
    container.textContent = '';
    var cw = (state.canvas && state.canvas.w) || PAGE_W;
    var ch = (state.canvas && state.canvas.h) || PAGE_H;
    // cover — draggable title/recipient/date note items
    const cover = document.createElement('div');
    cover.className = 'page page-cover';
    cover.style.width = cw + 'px'; cover.style.height = ch + 'px';
    ((state.cover && state.cover.items) || []).slice()
      .sort(function (a, b) { return (a.z || 0) - (b.z || 0); })
      .forEach(function (it) { cover.appendChild(renderItemEl(it)); });
    container.appendChild(cover);
    // interior pages
    (state.pages || []).forEach(function (pg) { container.appendChild(renderPage(pg, cw, ch)); });
    // closing
    const cl = document.createElement('div');
    cl.className = 'page page-closing';
    cl.style.width = cw + 'px'; cl.style.height = ch + 'px';
    const msg = document.createElement('div'); msg.className = 'closing-msg'; msg.textContent = state.closing.message || '';
    const sig = document.createElement('div'); sig.className = 'closing-sig'; sig.textContent = state.closing.signature || '';
    cl.appendChild(msg); cl.appendChild(sig);
    container.appendChild(cl);
  }

  function initDecor() {
    if (document.querySelector('.decor')) return;
    var d = document.createElement('div');
    d.className = 'decor';
    var D = [['🎓', 5, 12, 40, 0], ['✨', 18, 82, 26, 1.2], ['💛', 89, 16, 32, 0.6],
      ['🌸', 82, 80, 34, 2.1], ['⭐', 11, 58, 24, 1.6], ['💕', 46, 6, 26, 0.3],
      ['🎓', 93, 62, 30, 1.9], ['✨', 38, 92, 22, 0.9], ['🌸', 27, 22, 24, 2.4],
      ['💛', 70, 90, 26, 1.1], ['⭐', 62, 74, 22, 0.4], ['💕', 7, 88, 28, 1.7],
      ['✨', 96, 44, 22, 2.2], ['🎀', 3, 34, 26, 1.4], ['🎀', 90, 88, 24, 0.8]];
    D.forEach(function (o) {
      var s = document.createElement('span');
      s.className = 'doodle';
      s.textContent = o[0];
      s.style.left = o[1] + '%'; s.style.top = o[2] + '%';
      s.style.fontSize = o[3] + 'px'; s.style.animationDelay = o[4] + 's';
      d.appendChild(s);
    });
    document.body.appendChild(d);
  }

  function initViewer() {
    const state = window.__ALBUM__;
    const container = document.getElementById('album');
    initDecor();
    renderAlbum(container, state);
    if (typeof initViewerNav === 'function') initViewerNav();
  }

  /* ---------- flip navigation (serialized verbatim into export) ---------- */

  const VIEW_NAV_JS = [
    "function initViewerNav(){",
    "  var pages=[].slice.call(document.querySelectorAll('#album .page'));",
    "  if(!pages.length)return;",
    "  var reduce=window.matchMedia&&window.matchMedia('(prefers-reduced-motion: reduce)').matches;",
    "  var idx=0;",
    "  function fit(){",
    "    var C=(window.__ALBUM__&&window.__ALBUM__.canvas)||{w:PAGE_W,h:PAGE_H};",
    "    var k=Math.min((window.innerWidth-48)/C.w,(window.innerHeight-64)/C.h,1);",
    "    var album=document.getElementById('album');",
    "    album.style.width=(C.w*k)+'px';album.style.height=(C.h*k)+'px';",
    "    pages.forEach(function(pg){pg.style.transform='scale('+k+')';});",
    "  }",
    "  var DELAY=(window.__ALBUM__&&window.__ALBUM__.autoplayMs)||3000;var timer=null;",
    "  function startAuto(){if(pages.length>1)timer=setInterval(function(){go(idx>=pages.length-1?0:idx+1);},DELAY);}",
    "  function resetAuto(){if(timer){clearInterval(timer);timer=null;}startAuto();}",
    "  function show(){pages.forEach(function(pg,i){pg.classList.toggle('is-hidden',i!==idx);});}",
    "  function go(i){if(i<0||i>=pages.length)return;var cur=pages[i];idx=i;show();if(!reduce){cur.classList.add('turn-enter');requestAnimationFrame(function(){requestAnimationFrame(function(){cur.classList.remove('turn-enter');});});}}",
    "  document.addEventListener('keydown',function(e){if(e.key==='ArrowRight'||e.key===' '){e.preventDefault();resetAuto();go(idx+1);}else if(e.key==='ArrowLeft'){resetAuto();go(idx-1);}});",
    "  var sx=null;var stage=document.querySelector('.stage')||document.body;",
    "  stage.addEventListener('touchstart',function(e){sx=e.touches[0].clientX;},{passive:true});",
    "  stage.addEventListener('touchend',function(e){if(sx===null)return;var dx=e.changedTouches[0].clientX-sx;if(Math.abs(dx)>50){resetAuto();go(idx+(dx<0?1:-1));}sx=null;},{passive:true});",
    "  stage.addEventListener('click',function(e){if(e.target.closest&&e.target.closest('.nav'))return;var r=stage.getBoundingClientRect();if(e.clientX>r.left+r.width*0.7){resetAuto();go(idx+1);}else if(e.clientX<r.left+r.width*0.3){resetAuto();go(idx-1);}});",
    "  window.addEventListener('resize',fit);fit();show();startAuto();",
    "}"
  ].join('\n');

  /* ---------- export builder ---------- */

  const EDIT_SENTINEL = 'EDIT_ONLY_DO_NOT_EXPORT';

  const VIEW_CSS = [
    ":root{--paper:#FFF9F0;--ink:#4A3B35;--primary:#FF8FB1;--secondary:#FFD670;",
    "--mint:#A8E6CF;--peach:#FFB5A7;--lavender:#C9B6E4;--sky:#A0D2EB;--coral:#FF9A8B;--tape-color:var(--secondary);--note-color:var(--peach);}",
    "*{box-sizing:border-box;}",
    "html,body{margin:0;height:100%;color:var(--ink);font-family:'Quicksand','Segoe UI',system-ui,sans-serif;}",
    "body{background:radial-gradient(900px 640px at 12% 8%,#FFE3EF,transparent 60%),radial-gradient(820px 560px at 88% 92%,#FFF3CE,transparent 60%),radial-gradient(700px 520px at 78% 6%,#E7F6EE,transparent 55%),linear-gradient(135deg,#FDEFEF 0%,#F6ECDD 55%,#EFEBF7 100%);background-attachment:fixed;}",
    ".decor{position:fixed;inset:0;pointer-events:none;z-index:0;overflow:hidden;}",
    ".doodle{position:absolute;opacity:.5;line-height:1;animation:floaty 6s ease-in-out infinite;will-change:transform;}",
    "@keyframes floaty{0%,100%{transform:translateY(0) rotate(-5deg);}50%{transform:translateY(-18px) rotate(6deg);}}",
    ".stage{position:relative;z-index:1;display:flex;align-items:center;justify-content:center;min-height:100vh;overflow:hidden;padding:24px;}",
    "#album{position:relative;}",
    ".page{position:absolute;top:0;left:0;background:var(--paper);border-radius:14px;",
    "box-shadow:0 18px 40px rgba(74,59,53,.22);overflow:hidden;transform-origin:top left;",
    "background-image:radial-gradient(rgba(74,59,53,.035) 1px,transparent 1px);background-size:22px 22px;}",
    ".page.is-hidden{display:none;}",
    ".item{position:absolute;}",
    ".polaroid{background:#fff;padding:12px 12px 44px;border-radius:6px;box-shadow:0 8px 18px rgba(74,59,53,.22);position:relative;}",
    ".polaroid img{display:block;width:100%;height:auto;border-radius:2px;background:#f0e8db;}",
    ".polaroid .caption{position:absolute;left:0;right:0;bottom:10px;text-align:center;font-size:18px;color:var(--ink);}",
    ".polaroid::before{content:'';position:absolute;top:-14px;left:50%;transform:translateX(-50%) rotate(-4deg);",
    "width:78px;height:26px;background:var(--tape-color);opacity:.75;border-radius:2px;box-shadow:0 2px 4px rgba(0,0,0,.08);}",
    ".img-missing{min-height:120px;display:flex;align-items:center;justify-content:center;padding:10px;",
    "background:repeating-linear-gradient(45deg,#f6ede0,#f6ede0 8px,#efe2d0 8px,#efe2d0 16px);color:var(--ink);font-size:13px;word-break:break-all;border-radius:2px;}",
    ".note-paper{background:var(--note-color);color:var(--ink);padding:16px 18px;border-radius:4px;",
    "box-shadow:0 6px 14px rgba(74,59,53,.18);border:1px solid rgba(74,59,53,.12);line-height:1.5;",
    "font-size:20px;max-height:520px;overflow:hidden;white-space:pre-wrap;word-wrap:break-word;}",
    ".page-closing{display:flex;flex-direction:column;align-items:center;justify-content:center;text-align:center;gap:14px;padding:60px;}",
    ".cover-text{background:transparent;box-shadow:none;border:none;padding:4px 10px;text-align:center;line-height:1.15;white-space:pre-wrap;word-wrap:break-word;color:var(--ink);}",
    ".cover-text.v-title{font-family:'Dancing Script',cursive;font-size:56px;}",
    ".cover-text.v-recipient{font-family:'Dancing Script',cursive;font-size:80px;text-shadow:0 2px 0 rgba(255,255,255,.6);}",
    ".cover-text.v-date{font-size:22px;opacity:.85;}",
    ".closing-msg{font-family:'Dancing Script',cursive;color:var(--ink);font-size:44px;}.closing-sig{font-size:26px;font-family:'Dancing Script',cursive;opacity:.8;}",
    ".page{transition:opacity .55s ease,transform .55s ease;}",
    ".page.turn-enter{opacity:0;transform:translateX(46px) rotate(1.2deg) scale(.98);}",
    "@media (prefers-reduced-motion: reduce){.page{transition:none;}.page.turn-enter{opacity:1;transform:none;}.doodle{animation:none;}}"
  ].join('');

  function buildViewerScript() {
    const fns = [encodeSrc, hashStr, deterministicTilt, renderItemEl, renderPage, renderAlbum, initDecor];
    let src = 'var PAGE_W=' + PAGE_W + ',PAGE_H=' + PAGE_H + ';\n';
    src += fns.map(function (f) { return f.toString(); }).join('\n') + '\n';
    src += VIEW_NAV_JS + '\n';
    src += 'function initViewer(){var s=window.__ALBUM__;initDecor();renderAlbum(document.getElementById("album"),s);if(typeof initViewerNav==="function")initViewerNav();}\n';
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

  return {
    escapeHtml: escapeHtml, encodeSrc: encodeSrc, hashStr: hashStr,
    deterministicTilt: deterministicTilt, cascadePlacement: cascadePlacement,
    safeJson: safeJson,
    STATE_VERSION: STATE_VERSION, createDefaultState: createDefaultState,
    migrate: migrate, loadState: loadState,
    PAGE_W: PAGE_W, PAGE_H: PAGE_H,
    renderItemEl: renderItemEl, renderPage: renderPage, renderAlbum: renderAlbum,
    initViewer: initViewer,
    VIEW_NAV_JS: VIEW_NAV_JS, EDIT_SENTINEL: EDIT_SENTINEL, VIEW_CSS: VIEW_CSS,
    buildViewerScript: buildViewerScript, buildExportHtml: buildExportHtml
  };
});
