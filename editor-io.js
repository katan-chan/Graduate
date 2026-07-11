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
    // 💾 Lưu: ghi thẳng index.html (bản host) + album.json (bản gốc) vào thư mục dự án.
    // Chưa chọn thư mục / file:// → tải cả hai về Downloads.
    document.getElementById('btn-save-proj').addEventListener('click', function () {
      var s = api.getState();
      var json = JSON.stringify(s, null, 2);
      var interior = s.pages.reduce(function (n, p) { return n + p.items.length; }, 0);
      if (interior === 0 && !s.cover.recipient && (!s.cover.items || !s.cover.items.length)) {
        alert('Album trống — thêm ảnh/note trước khi lưu.'); return;
      }
      var html = Core.buildExportHtml(s);
      if (window.ProjectFS && ProjectFS.hasDir()) {
        Promise.all([ProjectFS.write('index.html', html), ProjectFS.write('album.json', json)]).then(function (rs) {
          var allFs = rs.every(function (r) { return r.mode === 'fs'; });
          api.status(allFs
            ? 'Đã cập nhật index.html + album.json trong repo "' + ProjectFS.dirName() + '".'
            : 'Đã tải index.html + album.json về Downloads (mở qua localhost để ghi thẳng vào repo).');
        });
      } else {
        download('index.html', html, 'text/html;charset=utf-8');
        download('album.json', json, 'application/json;charset=utf-8');
        api.status('Đã tải index.html + album.json về Downloads. (Bấm 📁 Thư mục dự án để lưu thẳng.)');
      }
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
