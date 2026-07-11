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

  // Colorful in-page backdrop: pastel wash + blurred blobs + scattered confetti.
  // Deterministic per seed so positions are stable (live editor === export).
  function pageDeco(seed) {
    var ACC = ['#FF8FB1', '#FFD670', '#A8E6CF', '#FFB5A7', '#C9B6E4', '#A0D2EB', '#FF9A8B'];
    function rgba(hex, a) { var n = parseInt(hex.slice(1), 16); return 'rgba(' + ((n >> 16) & 255) + ',' + ((n >> 8) & 255) + ',' + (n & 255) + ',' + a + ')'; }
    var SHAPES = {
      dot: '<svg viewBox="0 0 10 10"><circle cx="5" cy="5" r="5" fill="_C_"/></svg>',
      heart: '<svg viewBox="0 0 32 30"><path d="M16 28C6 21 2 15 2 9 2 5 5 2 9 2 12 2 15 4 16 7 17 4 20 2 23 2 27 2 30 5 30 9 30 15 26 21 16 28Z" fill="_C_"/></svg>',
      star: '<svg viewBox="0 0 24 24"><path d="M12 0C13 8 16 11 24 12 16 13 13 16 12 24 11 16 8 13 0 12 8 11 11 8 12 0Z" fill="_C_"/></svg>',
      ring: '<svg viewBox="0 0 12 12"><circle cx="6" cy="6" r="4.4" fill="none" stroke="_C_" stroke-width="2"/></svg>'
    };
    var order = ['dot', 'heart', 'star', 'ring', 'dot', 'star', 'dot'];
    var st = Math.abs(hashStr(String(seed))) % 2147483647 || 7;
    function nx() { st = (st * 1103515245 + 12345) & 0x7fffffff; return st / 0x7fffffff; }
    var deco = document.createElement('div');
    deco.className = 'page-deco';
    var c1 = ACC[Math.floor(nx() * ACC.length)], c2 = ACC[Math.floor(nx() * ACC.length)], c3 = ACC[Math.floor(nx() * ACC.length)];
    deco.style.background =
      'radial-gradient(60% 55% at 14% 12%,' + rgba(c1, 0.30) + ',transparent 60%),' +
      'radial-gradient(58% 55% at 86% 86%,' + rgba(c2, 0.28) + ',transparent 60%),' +
      'radial-gradient(48% 48% at 80% 12%,' + rgba(c3, 0.20) + ',transparent 55%)';
    [[c1, 3, 5, 34], [c2, 73, 64, 40], [c3, 58, 3, 26]].forEach(function (b) {
      var el = document.createElement('span'); el.className = 'blob';
      el.style.background = b[0];
      el.style.left = b[1] + '%'; el.style.top = b[2] + '%';
      el.style.width = b[3] + '%'; el.style.height = b[3] + '%';
      deco.appendChild(el);
    });
    for (var i = 0; i < 18; i++) {
      var sh = order[Math.floor(nx() * order.length)];
      var col = ACC[Math.floor(nx() * ACC.length)];
      var sz = 10 + Math.floor(nx() * 20);
      var el2 = document.createElement('span');
      el2.className = 'confetti';
      el2.style.left = (3 + nx() * 93).toFixed(1) + '%';
      el2.style.top = (3 + nx() * 92).toFixed(1) + '%';
      el2.style.width = sz + 'px'; el2.style.height = sz + 'px';
      el2.style.transform = 'rotate(' + Math.floor(nx() * 90 - 45) + 'deg)';
      el2.style.opacity = (0.45 + nx() * 0.4).toFixed(2);
      el2.innerHTML = SHAPES[sh].split('_C_').join(col);
      deco.appendChild(el2);
    }
    return deco;
  }

  function renderPage(page, cw, ch) {
    cw = cw || PAGE_W; ch = ch || PAGE_H;
    const p = document.createElement('div');
    p.className = 'page';
    p.setAttribute('data-page-id', page.id);
    p.style.width = cw + 'px';
    p.style.height = ch + 'px';
    p.appendChild(pageDeco(page.id));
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
    cover.appendChild(pageDeco('cover'));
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
    cl.appendChild(pageDeco('closing'));
    const msg = document.createElement('div'); msg.className = 'closing-msg'; msg.textContent = state.closing.message || '';
    const sig = document.createElement('div'); sig.className = 'closing-sig'; sig.textContent = state.closing.signature || '';
    cl.appendChild(msg); cl.appendChild(sig);
    container.appendChild(cl);
  }

  function initDecor() {
    if (document.querySelector('.decor')) return;
    var d = document.createElement('div');
    d.className = 'decor';
    // Cute gradient stickers as inline SVG (self-contained; __U__ -> unique gradient ids).
    var S = [
      /* 0 heart   */ '<svg viewBox="0 0 100 100"><defs><linearGradient id="h__U__" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#FFB3CC"/><stop offset="1" stop-color="#FF6F9C"/></linearGradient></defs><path d="M50 86C22 66 8 50 8 32 8 18 19 8 32 8 41 8 47 13 50 20 53 13 59 8 68 8 81 8 92 18 92 32 92 50 78 66 50 86Z" fill="url(#h__U__)"/><ellipse cx="34" cy="27" rx="8" ry="6" fill="#fff" opacity=".5"/></svg>',
      /* 1 star    */ '<svg viewBox="0 0 100 100"><defs><linearGradient id="s__U__" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#FFEBA6"/><stop offset="1" stop-color="#FFC53D"/></linearGradient></defs><path d="M50 8 61 37 92 38 67 58 76 89 50 71 24 89 33 58 8 38 39 37Z" fill="url(#s__U__)" stroke="#FFB627" stroke-width="2.5" stroke-linejoin="round"/></svg>',
      /* 2 sparkle */ '<svg viewBox="0 0 100 100"><defs><radialGradient id="k__U__"><stop offset="0" stop-color="#fff"/><stop offset=".55" stop-color="#FFEFB0"/><stop offset="1" stop-color="#FFD670"/></radialGradient></defs><path d="M50 5C54 30 70 46 95 50 70 54 54 70 50 95 46 70 30 54 5 50 30 46 46 30 50 5Z" fill="url(#k__U__)"/></svg>',
      /* 3 flower  */ '<svg viewBox="0 0 100 100"><defs><radialGradient id="fp__U__" cx="50%" cy="30%"><stop offset="0" stop-color="#FFD9E4"/><stop offset="1" stop-color="#FF8FB1"/></radialGradient><radialGradient id="fc__U__"><stop offset="0" stop-color="#FFEAA0"/><stop offset="1" stop-color="#FFC94D"/></radialGradient></defs><g fill="url(#fp__U__)"><ellipse cx="50" cy="20" rx="14" ry="18"/><ellipse cx="79" cy="41" rx="14" ry="18" transform="rotate(72 79 41)"/><ellipse cx="68" cy="76" rx="14" ry="18" transform="rotate(144 68 76)"/><ellipse cx="32" cy="76" rx="14" ry="18" transform="rotate(216 32 76)"/><ellipse cx="21" cy="41" rx="14" ry="18" transform="rotate(288 21 41)"/></g><circle cx="50" cy="50" r="13" fill="url(#fc__U__)"/></svg>',
      /* 4 bow     */ '<svg viewBox="0 0 100 100"><defs><linearGradient id="b__U__" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#FFB9CD"/><stop offset="1" stop-color="#FF7EA4"/></linearGradient></defs><g fill="url(#b__U__)"><path d="M50 50C38 33 13 29 11 40 9 50 9 54 11 64 13 75 38 67 50 50Z"/><path d="M50 50C62 33 87 29 89 40 91 50 91 54 89 64 87 75 62 67 50 50Z"/><circle cx="50" cy="50" r="9"/></g><ellipse cx="30" cy="45" rx="4" ry="7" fill="#fff" opacity=".35"/></svg>',
      /* 5 cap     */ '<svg viewBox="0 0 100 100"><defs><linearGradient id="c__U__" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#7A6AA6"/><stop offset="1" stop-color="#4A3B6B"/></linearGradient></defs><path d="M50 24 93 40 50 56 7 40Z" fill="url(#c__U__)"/><path d="M28 47v13c0 8 44 8 44 0V47L50 56Z" fill="url(#c__U__)" opacity=".92"/><path d="M93 40v17" stroke="#4A3B6B" stroke-width="3" stroke-linecap="round"/><circle cx="93" cy="59" r="4.5" fill="#FFD670"/></svg>'
    ];
    var D = [[5, 6, 10, 46, 0], [2, 17, 80, 30, 1.2], [0, 88, 14, 40, 0.6],
      [3, 82, 78, 44, 2.1], [1, 10, 55, 30, 1.6], [0, 45, 5, 30, 0.3],
      [5, 92, 60, 38, 1.9], [2, 37, 90, 26, 0.9], [3, 25, 20, 34, 2.4],
      [0, 69, 88, 30, 1.1], [1, 60, 72, 26, 0.4], [4, 5, 86, 34, 1.7],
      [2, 95, 42, 26, 2.2], [4, 3, 32, 32, 1.4], [3, 90, 90, 30, 0.8],
      [1, 33, 40, 24, 2.7], [2, 52, 30, 22, 1.0], [0, 15, 34, 26, 3.0]];
    D.forEach(function (o, i) {
      var s = document.createElement('span');
      s.className = 'doodle' + (o[0] === 1 || o[0] === 2 ? ' twinkle' : '');
      s.style.left = o[1] + '%'; s.style.top = o[2] + '%';
      s.style.width = o[3] + 'px'; s.style.height = o[3] + 'px';
      s.style.animationDelay = o[4] + 's';
      s.innerHTML = S[o[0]].replace(/__U__/g, 'd' + i);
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
    ".doodle{position:absolute;opacity:.82;animation:floaty 6s ease-in-out infinite;will-change:transform;filter:drop-shadow(0 4px 7px rgba(74,59,53,.14));}",
    ".doodle svg{width:100%;height:100%;display:block;overflow:visible;}",
    ".doodle.twinkle{animation:floaty 6s ease-in-out infinite,twinkle 3.2s ease-in-out infinite;}",
    "@keyframes floaty{0%,100%{transform:translateY(0) rotate(-5deg);}50%{transform:translateY(-18px) rotate(6deg);}}",
    "@keyframes twinkle{0%,100%{opacity:.55;}50%{opacity:1;}}",
    ".stage{position:relative;z-index:1;display:flex;align-items:center;justify-content:center;min-height:100vh;overflow:hidden;padding:24px;}",
    "#album{position:relative;}",
    ".page{position:absolute;top:0;left:0;background:var(--paper);border-radius:14px;",
    "box-shadow:0 18px 40px rgba(74,59,53,.22);overflow:hidden;transform-origin:top left;",
    "background-image:radial-gradient(rgba(74,59,53,.035) 1px,transparent 1px);background-size:22px 22px;}",
    ".page.is-hidden{display:none;}",
    ".page-deco{position:absolute;inset:0;z-index:0;pointer-events:none;overflow:hidden;border-radius:inherit;}",
    ".page-deco .blob{position:absolute;border-radius:50%;filter:blur(42px);opacity:.4;}",
    ".page-deco .confetti{position:absolute;display:block;}",
    ".page-deco .confetti svg{width:100%;height:100%;display:block;overflow:visible;}",
    ".page-closing .closing-msg,.page-closing .closing-sig{position:relative;z-index:1;}",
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
    ".closing-msg{font-family:'Dancing Script',cursive;color:var(--ink);font-size:44px;white-space:pre-wrap;}.closing-sig{font-size:26px;font-family:'Dancing Script',cursive;opacity:.8;white-space:pre-wrap;}",
    ".page{transition:opacity .55s ease,transform .55s ease;}",
    ".page.turn-enter{opacity:0;transform:translateX(46px) rotate(1.2deg) scale(.98);}",
    "@media (prefers-reduced-motion: reduce){.page{transition:none;}.page.turn-enter{opacity:1;transform:none;}.doodle,.doodle.twinkle{animation:none;}}"
  ].join('');

  function buildViewerScript() {
    const fns = [encodeSrc, hashStr, deterministicTilt, pageDeco, renderItemEl, renderPage, renderAlbum, initDecor];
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
    initViewer: initViewer, initDecor: initDecor,
    VIEW_NAV_JS: VIEW_NAV_JS, EDIT_SENTINEL: EDIT_SENTINEL, VIEW_CSS: VIEW_CSS,
    buildViewerScript: buildViewerScript, buildExportHtml: buildExportHtml
  };
});
