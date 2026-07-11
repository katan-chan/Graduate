# 🎓 Album tri ân tốt nghiệp

Album ảnh dạng lật, cute, tự sắp bố cục — chạy offline, host free trên GitHub Pages.

## Làm album (trên máy bạn)
1. Bỏ ảnh vào folder `photos/` (tên file nên **không dấu, không khoảng trắng** cho chắc).
2. Note lưu thành file `.txt` (UTF-8) trong `notes/` — editor tự tạo file cho bạn (xem dưới).
3. **Double-click `serve.cmd`** (Windows) — nó chạy localhost từ đúng thư mục repo và mở editor.
   Đây là cách để nút **💾 Lưu ghi thẳng `index.html` vào repo này** và **+Note ghi `.txt` vào `notes/`**.
   (Mở `editor.html` bằng double-click = `file://` sẽ KHÔNG ghi được vào folder — Save chỉ tải về Downloads.)
   Lần đầu bấm **📁 Thư mục dự án** chọn chính thư mục repo (`d:\Graduate`); sau đó nhớ luôn.
4. **+ Trang** → **+ Ảnh** (chọn ảnh đã bỏ trong `photos/`) → kéo để di chuyển, chọn ảnh rồi
   dùng nút tròn phía trên để xoay.
   **📁 notes/** chọn thư mục `notes/` một lần (nhớ qua các lần mở, chỉ hỏi lại quyền khi ghi).
   **+ Note** tạo note mới + file `note-*.txt` trong `notes/`; sửa chữ inline sẽ tự cập nhật file.
   **📂 .txt** nạp file note có sẵn. **Caption** thêm chú thích dưới ảnh + ghi `cap-*.txt`.
   **Màu** đổi màu note/băng dính của item đang chọn. **Sửa bìa** / **Trang kết** cho tên + lời nhắn.
5. **◀ ▶** hoặc phím `←/→` để chuyển trang. `Ctrl+Z` hoàn tác. `Delete` xóa item đang chọn.
6. **💾 Lưu (index.html)** → ghi thẳng `index.html` (bản host) **và** `album.json` (bản gốc)
   vào thư mục dự án. Cần chọn **📁 Thư mục dự án** một lần trước (chạy qua localhost, xem bước 3
   phần trên). Chưa chọn / mở `file://` → tải cả hai về Downloads.
7. **👁 Preview** để xem thử sạch (giống bản host). **⬇ Tải index.html** chỉ tải riêng 1 bản copy.

## Xuất & host lên GitHub Pages
1. **💾 Lưu (index.html)** trong editor → `index.html` cập nhật ngay trong thư mục dự án.
2. Đảm bảo repo có `index.html` + folder `photos/`, rồi `git add -A && git commit -m "update" && git push`.
3. Repo → **Settings → Pages** → Source: *Deploy from a branch*, Branch: `main`/`master`, folder `/ (root)` → Save.
4. Sau ~1 phút truy cập `https://<user>.github.io/<repo>/`. Lần sau chỉ cần Lưu → commit → push.

## Album đã dựng sẵn
- `album.json` = bố cục đã thiết kế: **bìa + 4 trang (17 ảnh) + trang lời nhắn cuối**.
- `index.html` = bản đã export từ album.json, sẵn sàng host.
- Muốn sửa: mở `editor.html` → **📂 Mở project** → chọn `album.json` → chỉnh → **💾 Lưu (index.html)**.

## Trình chiếu (bản host)
- Tự động lật trang mỗi **3 giây** (không có thanh nút). Đổi tốc độ ở `album.json` khóa `autoplayMs` (ms).
- Vẫn lật tay được bằng phím `←/→`, vuốt, hoặc bấm mép trái/phải; nền trang trí doodle + gradient hồng-vàng.

## Lưu ý quan trọng
- Chế độ **sửa chỉ chạy khi mở bằng `file://`** trên máy; bản host chỉ để xem (không có nút sửa).
- Ảnh gốc khá nặng (vài MB/ảnh) → trang host tải chậm. Nên nén ảnh (~300KB/ảnh) trước khi push để nhanh hơn.
- `localStorage` chỉ là bản **lưu tạm**; **bản gốc là `album.json`** — nhớ **💾 Lưu** trước khi đóng.
- **💾 Lưu ghi thẳng vào folder** chỉ chạy trên **Chrome/Edge qua localhost**; `file://` sẽ tải về Downloads.
- Ảnh phải nằm trong `photos/` với **đúng tên** như khi thêm; thiếu ảnh sẽ hiện ô gạch chéo kèm tên file.
- Note file lưu **UTF-8** để dấu tiếng Việt không lỗi.
- Text trong note hiển thị đúng nguyên văn (kể cả ký tự `<`, `&`), an toàn không dính lỗi HTML/XSS.

## Bảng màu
Tông chính **hồng đào `#FF8FB1` + vàng bơ `#FFD670`**, nền giấy kem `#FFF9F0`, chữ mực ấm `#4A3B35`.
3 bộ accent hòa hợp để phối: **Mint+Peach** (`#A8E6CF`/`#FFB5A7`), **Lavender** (`#C9B6E4`),
**Sky+Coral** (`#A0D2EB`/`#FF9A8B`). Đổi màu từng item bằng nút **Màu** trong edit mode.

## Dev
- `npm test` (hoặc `node --test`) chạy unit test cho `core.js` (không cần cài gì).
- Cấu trúc: `editor.html` (mở để sửa) · `core.js` (logic + renderer + export, dùng chung) ·
  `editor-app.js` + `editor-io.js` (chỉ edit mode) · `styles.css` (chrome editor) ·
  `index.html` (sinh ra bởi Export, để host).
