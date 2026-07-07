# Thiết kế: Album tri ân tốt nghiệp (Graduation Tribute Scrapbook)

**Ngày:** 2026-07-08
**Trạng thái:** Đã duyệt concept + đã qua review Design/Eng (gộp findings), chờ user duyệt spec

## 1. Tổng quan

Trang web dạng **album lật (flip-book scrapbook)** để tri ân bạn dịp tốt nghiệp.
Mỗi trang là một canvas kiểu sổ dán ghim: ảnh polaroid + note giấy rải tự do.
Chạy hoàn toàn client-side (không backend, không server). Mở trực tiếp bằng `file://`,
host tĩnh trên GitHub Pages 24/7. Text tiếng Việt.

## 2. Mục tiêu

- Album cute, ấm áp: ảnh chụp chung + dòng note kèm mỗi ảnh.
- Chủ dự án tự sắp bố cục bằng tay (kéo/xoay/thêm/xóa) trong **edit mode** trên máy local.
- Xuất ra file HTML view-only để đẩy lên GitHub host.
- Note soạn ở file `.txt` riêng, load vào bằng file picker.
- Ảnh để trong folder `photos/`, tham chiếu qua đường dẫn tương đối.

## 3. Non-goals (YAGNI)

- Không backend, database, build step, server, nhạc nền, autoplay slideshow.
- Không auth, multi-user, CMS.
- Không nhúng ảnh base64 (giữ folder `photos/` riêng).
- Không tự resize/nén ảnh (người dùng tự chuẩn bị ảnh nhẹ).

## 4. Kiến trúc

Hai file HTML sinh ra từ một codebase:

- **`editor.html`** — app editor+viewer (CSS+JS inline). File bạn mở để làm album.
- **`index.html`** — file **export view-only** để host (edit code bị loại, note bake inline).
  Tách tên ⇒ không tự ghi đè, và GitHub Pages phục vụ `index.html` mặc định.

```
editor.html ──Export──▶ index.html (view-only)  ──push──▶ GitHub Pages
   │                          │
   ├─ localStorage (autosave best-effort)
   ├─ Save/Load project .json (nguồn tin cậy, Blob + FileReader)
   ├─ <img src="photos/<name>"> + onerror placeholder
   └─ load note .txt qua <input type=file> + FileReader('UTF-8')
photos/  (folder ảnh, push kèm)
```

### Canvas cố định + scale (nền tảng cho định vị + responsive)
- Mỗi trang là canvas **cố định 1040×720 px** (landscape). Item định vị bằng
  `x/y/w` px **trong hệ toạ độ canvas này**.
- Render mọi nơi bằng `transform: scale(k)` lên cả trang, `k` = fit theo bề rộng
  container, giữ tỷ lệ. ⇒ toạ độ px tác giả nhập luôn đúng trên mọi màn hình.
- **Một trang / một view** ở mọi kích thước (không hai-trang spread). Lật = page-turn.
  Tránh hẳn vấn đề spread ngang trên điện thoại dọc.

### Vì sao chạy được trên `file://`
- `<img src="photos/x.jpg">` (đường dẫn tương đối) load được trên `file://`.
- `fetch()` bị chặn trên `file://` → **không dùng fetch**. Note đọc qua
  `<input type="file">` + `FileReader.readAsText(file, 'UTF-8')`.

## 5. Ba chế độ

| Chế độ | Mô tả | Khả dụng |
|---|---|---|
| **View** | Lật trang, đọc note, animation cute. Không sửa. | Luôn (mặc định) |
| **Edit** | Kéo/xoay/thêm-xóa ảnh, note, trang; chọn item; z-order; undo. Autosave. | Chỉ khi `location.protocol === 'file:'` |
| **Preview** | Nút bật/tắt xem sạch tức thì (ẩn toàn bộ chrome edit). | Trong editor |

- **Edit-only-local**: gate toàn bộ UI edit sau `location.protocol === 'file:'`
  (defense-in-depth) **và** file export không chứa code edit.
- **Export HTML** (cơ chế cụ thể): dựng **template string view-only cố định** +
  chèn dữ liệu đã **escape** (`& < > " '`) → tải xuống bằng `Blob` +
  `URL.createObjectURL` + `<a download="index.html">`. **Không** clone/serialize
  live DOM (tránh rò code edit). Kèm hướng dẫn: đặt `index.html` + folder `photos/`
  vào repo, bật Pages.

## 6. Data model

State (JSON) — autosave `localStorage` key `tribute-album-v1` (best-effort) +
Save/Load ra `.json` (nguồn tin cậy):

```json
{
  "version": 1,
  "theme": { "primary": "#FF8FB1", "secondary": "#FFD670", "accent": "#A8E6CF" },
  "cover": { "recipient": "Tên bạn", "title": "Chúc mừng tốt nghiệp", "date": "", "heroPhoto": "photos/cover.jpg" },
  "closing": { "message": "", "signature": "" },
  "pages": [
    {
      "id": "p1",
      "items": [
        { "id": "i1", "type": "photo", "src": "photos/anh01.jpg", "alt": "",
          "caption": "", "x": 120, "y": 80, "rotation": -4, "w": 240, "z": 1,
          "tape": "washi", "color": "#FFD670" },
        { "id": "i2", "type": "note", "text": "nội dung note...",
          "x": 400, "y": 200, "rotation": 1, "w": 220, "z": 2, "color": "#FFB5A7" }
      ]
    }
  ]
}
```

- **photo**: `src` = `photos/<tên file>` (chỉ lưu path, không lưu ảnh). `alt` cho screen-reader
  (default = caption; rỗng ⇒ `alt=""` trang trí).
- **note**: `text` lưu trực tiếp (đọc từ .txt hoặc gõ). Render bằng `textContent`.
- Runtime state (không lưu file): `selectedId`, undo stack (bounded ~30).

## 7. Thêm ảnh, load note (edit mode)

- **Thêm ảnh**: `<input type="file" accept="image/*">`. Lấy `file.name`, ghi
  `src = "photos/" + name`. **Render `<img>` ngay từ đường dẫn tương đối thật**
  (không dùng objectURL — objectURL che lỗi path), kèm `onerror` → placeholder
  khung + tên file. Hiện chỉ dẫn "đặt file vào folder `photos/` cạnh editor.html".
  Cảnh báo nếu trùng tên file đã có.
- **src encoding**: lưu tên raw trong state; khi gán DOM/export dùng
  `"photos/" + encodeURIComponent(name)` (space/`#`/`%`/dấu → an toàn trên HTTP Pages).
- **Load note**: `<input type="file" accept=".txt" multiple>` +
  `FileReader.readAsText(file, 'UTF-8')`. Mỗi txt → 1 note item (hoặc gán item đang chọn).
- **Đặt item mới**: cascade offset (+28px x/y so với item trước), clamp trong biên,
  tilt nhẹ tất định (theo hash id) — tránh chồng tại 1 điểm.

## 8. Bảng màu + màu chữ

Gom trong 1 block `:root`, dễ remix. Pink+yellow chính + 3 bộ phụ hòa hợp làm accent
(người dùng tự phối qua swatch trong edit mode). **Pastel fail WCAG AA khi làm chữ**
(vd trắng-trên-vàng 1.39:1) ⇒ có màu mực riêng.

```css
:root {
  --paper: #FFF9F0;         /* nền giấy kem */
  --ink:  #4A3B35;          /* MỰC: dùng cho MỌI chữ (note/title/caption). AA pass */
  --primary: #FF8FB1;       /* hồng đào  — trang trí, KHÔNG dùng làm màu chữ */
  --secondary: #FFD670;     /* vàng bơ  — trang trí, KHÔNG dùng làm màu chữ */
  --mint: #A8E6CF;   --peach: #FFB5A7;
  --lavender: #C9B6E4; --sky: #A0D2EB; --coral: #FF9A8B;
}
```

- **Quy tắc**: mọi text = `--ink`. Cấm dùng `--primary/--secondary` cho chữ.
- **Note swatch**: chỉ các màu đủ tách nền (bỏ cream `#FDEBD0` vì trên paper chỉ 1.12:1).
  Mọi note luôn có soft shadow + viền tint nhẹ ⇒ mép luôn thấy.

## 9. Typography (đã verify subset tiếng Việt)

- **Tiêu đề**: `Dancing Script` (cursive). Có subset `vietnamese` ⇒ ệ/ữ/ỡ/ọ/ầ render OK.
  Test cỡ lớn tránh dấu chồng nhau.
- **Note + body**: `Quicksand` (rounded). Có subset `vietnamese`.
- Note dạng viết tay tùy chọn: `Patrick Hand` (có VN). **Blacklist** `Caveat`, `Sacramento`
  (KHÔNG có VN → tofu dấu).
- Nạp Google Fonts `<link>` + fallback stack an toàn:
  `font-family: 'Quicksand','Segoe UI',system-ui,sans-serif`. Offline `file://` không
  mạng → rơi về fallback (chấp nhận), hoặc self-host woff2 cạnh file (tùy chọn).

## 10. UI / cute / accessibility

### Cover (thiết kế rõ, không chỉ là field)
Hierarchy: **tên người nhận (lớn nhất)** → title/ngày → cue "mở album" (mũi tên +
góc trang nhô "peeking corner"). Hero photo tùy chọn. Doodle + confetti climax nhẹ.

### Trang trong
- Ảnh khung polaroid trắng + shadow mềm. `object-fit: cover` khung tỉ lệ cố định
  ⇒ ảnh dọc/ngang không méo. Washi tape/pushpin góc.
- Note giấy: **gần thẳng ±1.5°** (chữ chạy dễ đọc), shadow + viền. Ảnh nghiêng ±5°
  tất định (hash id, không random đầy). Cap rotation, tránh "AI-slop jitter".
- Ngân sách item/trang: cảnh báo khi > ~10 item; auto-nudge khi thêm để tránh đè.

### Closing
Trang kết chuyên biệt: "Chúc mừng tốt nghiệp!" + lời nhắn + chữ ký + confetti climax.

### Navigation (bắt buộc có affordance)
- Nút prev/next luôn hiện + phím `←/→/Space` + click góc trang.
- Page-dot indicator (X/Y). Hint 1 lần "vuốt/bấm để lật" + peeking corner ở cover.
- Mobile (<768px): 1 trang/view, vuốt = lật 1 trang (giống desktop).

### Accessibility
- Mọi chữ dùng `--ink` (AA pass). `:focus-visible` outline 2px `--ink` + offset trên
  mọi control (picker, swatch, arrow, toggle).
- `alt` cho mọi ảnh. Screen-reader đọc được.
- **`@media (prefers-reduced-motion: reduce)`**: tắt confetti/float, lật thành cut tức thì.

### Trạng thái đặc biệt
- First-run: album mẫu (cover + 1 trang trống có placeholder "Trang này còn trống…").
- 1 item: center + scale như hero. Trang rỗng ở export: auto-skip.
- Note quá dài: cap chiều cao note, wrap + min cỡ chữ dễ đọc, overflow fade/"…";
  edit mode cảnh báo khi txt vượt khung.
- Ảnh thiếu: placeholder khung + tên file (`onerror`), không vỡ layout.

## 11. Cấu trúc file giao

```
editor.html     # app editor+viewer (CSS+JS inline) — mở file này để làm album
index.html      # (sinh ra bởi Export) view-only để host
photos/         # ảnh bỏ vào (push kèm)
notes/          # (tùy chọn) .txt soạn note để load
album.json      # (tùy chọn) Save project — nguồn tin cậy, load lại được
README.md       # hướng dẫn: mở edit, đặt ảnh, load note, export, bật GitHub Pages
```

## 12. Robustness / persistence

- **localStorage trên `file://` không tin cậy**: origin = `null` ⇒ có thể dùng chung
  giữa nhiều file HTML / bị tắt. ⇒ autosave chỉ best-effort; **nguồn tin cậy = Save/Load
  project `.json`** (Blob download + FileReader). Nhắc user Save trước khi đóng.
- **Corruption/migration**: load bọc `try/catch` → parse fail thì fallback album mẫu
  (không white-screen). Branch theo `version` cho migrate tương lai.
- **Undo**: stack in-memory (Ctrl+Z, ~30 bước). Debounce autosave. Chống 1 cú kéo/xóa nhầm.
- **Render ảnh nhiều trang**: chỉ mount `<img>` của trang hiện tại + kề (mount-on-flip),
  không dựa `loading="lazy"` (ít tác dụng trong `display:none`/`file://`). Phân trang do
  tác giả tạo (không auto-reflow).
- **Encoding txt**: `readAsText(file,'UTF-8')`; note file phải lưu UTF-8.
- **Không** đưa ảnh `file://` qua `canvas.toDataURL` (taint → SecurityError). Giữ mô hình
  folder `photos/`, đừng "tối ưu" thành base64.

## 13. Testing / verification

- Mở `editor.html` bằng `file://` → thêm ảnh (đặt sẵn trong `photos/`), kéo, xoay,
  load note → reload → Save/Load `.json` khôi phục đúng.
- Note chứa `< & " '` → hiển thị đúng trong app (textContent) và trong file export (escaped),
  không vỡ DOM / không XSS.
- Preview → view sạch, không còn nút edit.
- Export → `index.html`: mở qua HTTP (giả lập host) → ảnh (`encodeURIComponent`) + note
  hiển thị đúng; grep file export xác nhận **không** có code edit.
- Ảnh thiếu → placeholder, không vỡ.
- Kiểm dấu tiếng Việt ở tiêu đề (Dancing Script) + note (Quicksand) render đúng.
- Keyboard: `←/→/Space` lật; focus-visible thấy rõ.
- `prefers-reduced-motion` bật → không confetti/float, lật cut.
- Responsive: desktop + phone (<768px, vuốt lật), scale giữ layout.

## 14. Ghi chú triển khai

- `d:\Graduate` chưa phải git repo → `git init` ở bước triển khai; README hướng dẫn bật
  GitHub Pages (branch `main`, root `/`, phục vụ `index.html`).

## 15. Nguồn: findings review đã gộp

Design review (independent Claude subagent) + Eng review (independent Claude subagent),
2026-07-08. Đã incorporate mọi finding critical/high + phần lớn medium:
- Design: nav affordance, canvas cố định+scale, màu mực `--ink`, cover/closing thiết kế,
  note overflow, reduced-motion, mobile 1-trang, alt text, item budget, placement cascade,
  rotation cap, object-fit, focus-visible, cream note fix, font blacklist.
- Eng: HTML escape (XSS), image path thật + onerror, localStorage file:// collision →
  JSON save/load, export template-string + Blob download, encodeURIComponent path,
  undo + debounce, corruption/migration, selection/z-order/page ops, mount-on-flip,
  readAsText UTF-8, no canvas taint.
- Rớt lại (low, chấp nhận): self-host woff2 (để tùy chọn), nâng cao layout-guide snap.
