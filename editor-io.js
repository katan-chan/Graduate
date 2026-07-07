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
