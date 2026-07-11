'use strict';
// EDIT_ONLY_DO_NOT_EXPORT
// Write note/caption text as real .txt files into the chosen notes/ folder.
// Uses the File System Access API (Chromium, http(s)/localhost). On file:// or
// unsupported browsers, every write falls back to a normal .txt download.
(function () {
  var dirHandle = null; // FileSystemDirectoryHandle for notes/, once granted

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
        var tx = db.transaction('kv', 'readwrite');
        tx.objectStore('kv').put(val, key);
        tx.oncomplete = function () { db.close(); res(true); };
        tx.onerror = function () { db.close(); res(false); };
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

  function download(filename, text) {
    var blob = new Blob([text], { type: 'text/plain;charset=utf-8' });
    var url = URL.createObjectURL(blob);
    var a = document.createElement('a');
    a.href = url; a.download = filename; document.body.appendChild(a);
    a.click(); document.body.removeChild(a);
    setTimeout(function () { URL.revokeObjectURL(url); }, 1000);
  }

  function supported() { return typeof window.showDirectoryPicker === 'function'; }

  function ensurePermission(handle) {
    // returns Promise<bool granted>. Requests readwrite if only 'prompt'.
    if (!handle.queryPermission) return Promise.resolve(true);
    var opts = { mode: 'readwrite' };
    return handle.queryPermission(opts).then(function (p) {
      if (p === 'granted') return true;
      return handle.requestPermission(opts).then(function (q) { return q === 'granted'; });
    }).catch(function () { return false; });
  }

  var NotesFS = {
    supported: supported,
    hasDir: function () { return !!dirHandle; },

    // Restore a previously-granted folder handle from IndexedDB (no prompt yet).
    restore: function () {
      if (!supported()) return Promise.resolve(false);
      return idbGet('notesDir').then(function (h) {
        if (h && h.kind === 'directory') { dirHandle = h; return true; }
        return false;
      }).catch(function () { return false; });
    },

    // Ask the user to pick the notes/ folder. Must be called from a click.
    pickDir: function () {
      if (!supported()) return Promise.resolve({ ok: false, reason: 'unsupported' });
      return window.showDirectoryPicker({ mode: 'readwrite', id: 'album-notes' })
        .then(function (h) { dirHandle = h; return idbSet('notesDir', h).then(function () { return { ok: true, name: h.name }; }); })
        .catch(function (e) { return { ok: false, reason: e && e.name === 'AbortError' ? 'cancel' : 'error' }; });
    },

    // Write text to <notes>/<filename>. Falls back to download if no folder / unsupported.
    // Resolves { ok, mode: 'fs'|'download', path }.
    write: function (filename, text) {
      if (dirHandle) {
        return ensurePermission(dirHandle).then(function (ok) {
          if (!ok) { download(filename, text); return { ok: true, mode: 'download', path: filename }; }
          return dirHandle.getFileHandle(filename, { create: true })
            .then(function (fh) { return fh.createWritable(); })
            .then(function (w) { return w.write(text).then(function () { return w.close(); }); })
            .then(function () { return { ok: true, mode: 'fs', path: dirHandle.name + '/' + filename }; })
            .catch(function () { download(filename, text); return { ok: true, mode: 'download', path: filename }; });
        });
      }
      download(filename, text);
      return Promise.resolve({ ok: true, mode: 'download', path: filename });
    }
  };

  window.NotesFS = NotesFS;
})();
