'use strict';
// EDIT_ONLY_DO_NOT_EXPORT
// Write project files (index.html, album.json, notes/*.txt) straight into the
// project folder using the File System Access API (Chromium, http(s)/localhost).
// Grant the project root once; it is remembered across sessions. On file:// or
// unsupported browsers, every write falls back to a normal download.
(function () {
  var rootHandle = null; // FileSystemDirectoryHandle for the project folder

  /* ---- tiny IndexedDB kv so the folder is remembered across sessions ---- */
  function idb(cb) {
    var o = indexedDB.open('album-fs', 1);
    o.onupgradeneeded = function () { o.result.createObjectStore('kv'); };
    o.onsuccess = function () { cb(null, o.result); };
    o.onerror = function () { cb(o.error); };
  }
  function idbSet(key, val) {
    return new Promise(function (res) {
      idb(function (err, db) {
        if (err) return res(false);
        try {
          var tx = db.transaction('kv', 'readwrite');
          tx.objectStore('kv').put(val, key);
          tx.oncomplete = function () { db.close(); res(true); };
          tx.onerror = function () { db.close(); res(false); };
        } catch (e) { db.close(); res(false); }
      });
    });
  }
  function idbGet(key) {
    return new Promise(function (res) {
      idb(function (err, db) {
        if (err) return res(null);
        var tx = db.transaction('kv', 'readonly');
        var rq = tx.objectStore('kv').get(key);
        rq.onsuccess = function () { db.close(); res(rq.result || null); };
        rq.onerror = function () { db.close(); res(null); };
      });
    });
  }

  function download(filename, text, mime) {
    var blob = new Blob([text], { type: mime || 'text/plain;charset=utf-8' });
    var url = URL.createObjectURL(blob);
    var a = document.createElement('a');
    a.href = url; a.download = filename; document.body.appendChild(a);
    a.click(); document.body.removeChild(a);
    setTimeout(function () { URL.revokeObjectURL(url); }, 1000);
  }

  function supported() { return typeof window.showDirectoryPicker === 'function'; }
  function baseName(p) { return String(p || '').split('/').pop(); }
  function mimeFor(name) {
    if (/\.html?$/i.test(name)) return 'text/html;charset=utf-8';
    if (/\.json$/i.test(name)) return 'application/json;charset=utf-8';
    return 'text/plain;charset=utf-8';
  }

  function ensurePermission(handle) {
    if (!handle.queryPermission) return Promise.resolve(true);
    var opts = { mode: 'readwrite' };
    return handle.queryPermission(opts).then(function (p) {
      if (p === 'granted') return true;
      return handle.requestPermission(opts).then(function (q) { return q === 'granted'; });
    }).catch(function () { return false; });
  }

  // Resolve a FileSystemFileHandle for relpath (e.g. "index.html" or "notes/n.txt"),
  // creating intermediate directories as needed.
  function resolveFile(relpath) {
    var parts = String(relpath).split('/').filter(Boolean);
    var file = parts.pop();
    var dir = Promise.resolve(rootHandle);
    parts.forEach(function (seg) {
      dir = dir.then(function (d) { return d.getDirectoryHandle(seg, { create: true }); });
    });
    return dir.then(function (d) { return d.getFileHandle(file, { create: true }); });
  }

  var ProjectFS = {
    supported: supported,
    hasDir: function () { return !!rootHandle; },
    dirName: function () { return rootHandle ? rootHandle.name : null; },

    // Re-attach a previously-granted folder handle (no prompt yet).
    restore: function () {
      if (!supported()) return Promise.resolve(false);
      return idbGet('projectDir').then(function (h) {
        if (h && h.kind === 'directory') { rootHandle = h; return true; }
        return false;
      }).catch(function () { return false; });
    },

    // Ask the user to pick the project root folder. Must be called from a click.
    pickDir: function () {
      if (!supported()) return Promise.resolve({ ok: false, reason: 'unsupported' });
      return window.showDirectoryPicker({ mode: 'readwrite', id: 'album-project' })
        .then(function (h) { rootHandle = h; return idbSet('projectDir', h).then(function () { return { ok: true, name: h.name }; }); })
        .catch(function (e) { return { ok: false, reason: e && e.name === 'AbortError' ? 'cancel' : 'error' }; });
    },

    // Write text to <root>/<relpath>. Falls back to download if no folder / unsupported.
    // Resolves { ok, mode: 'fs'|'download', path }.
    write: function (relpath, text) {
      var fname = baseName(relpath);
      if (rootHandle) {
        return ensurePermission(rootHandle).then(function (ok) {
          if (!ok) { download(fname, text, mimeFor(fname)); return { ok: true, mode: 'download', path: fname }; }
          return resolveFile(relpath)
            .then(function (fh) { return fh.createWritable(); })
            .then(function (w) { return w.write(text).then(function () { return w.close(); }); })
            .then(function () { return { ok: true, mode: 'fs', path: rootHandle.name + '/' + relpath }; })
            .catch(function () { download(fname, text, mimeFor(fname)); return { ok: true, mode: 'download', path: fname }; });
        });
      }
      download(fname, text, mimeFor(fname));
      return Promise.resolve({ ok: true, mode: 'download', path: fname });
    }
  };

  window.ProjectFS = ProjectFS;
  window.NotesFS = ProjectFS; // back-compat alias
})();
