# MẬT MÃ 45 – CUỘC TRUY TÌM ĐỒNG ĐỘI

Trò chơi ôn tập nhanh **5–7 phút** cho cả lớp (15–60 học sinh). Mỗi đơn vị kiến thức được chia thành **bộ ba thẻ**, ví dụ câu hỏi – đáp án – giải thích. Mỗi học sinh nhận bí mật một thẻ trên điện thoại và phải tìm hai bạn giữ hai thẻ còn lại.

- Học sinh được chia thành các cụm (45 học sinh → 5 cụm × 9). Mỗi cụm có 3 bộ ba bị xáo trộn.
- Học sinh gửi yêu cầu kết nối, các bạn xem và xác nhận.
- Bộ ba chỉ liên kết khi **cả ba** bạn đều chọn đúng.
- Mỗi bộ ba đúng trở thành một mảnh ghép hologram. Cuối buổi, cả lớp lắp ráp **người máy** hoặc **rồng ánh sáng** khổng lồ, và nó nhảy múa trên màn chiếu.

Lớp lẻ (7, 8, 46 học sinh…) hoặc học sinh vào muộn được bù bằng **thẻ hệ thống** do máy chủ giữ. Trò chơi không tạo học sinh ảo.

## Cách chơi (khoảng 6 phút mặc định)

| Giai đoạn | Thời gian | Nội dung |
|---|---|---|
| Tham gia | ~60 giây | Học sinh quét QR, nhập tên, chọn nhân vật |
| Hướng dẫn | 15 giây | 3 bước: xem thẻ → tìm 2 thẻ còn thiếu → gửi kết nối |
| 3 vòng truy tìm | 3 × 60 giây + giải mã | Mỗi vòng đổi thẻ, đổi vai và đổi cụm |
| Lắp ráp | 45 giây | Các mảnh ghép bay vào, người khổng lồ sống dậy và nhảy múa |
| Kết quả | 30 giây | Bục vinh quang, thành tích cá nhân và thành tích lớp |

Tình huống đặc biệt giữa các vòng:

- **Xáo trộn**: thứ tự thẻ đổi chỗ.
- **Nhiễu tín hiệu**: thêm thẻ gây nhiễu.
- **Thẻ bí ẩn**: chạm để giải mã.
- **Bộ ba vàng**: được nhân điểm.

Điểm tính cho từng học sinh: chọn đúng, liên kết, đúng ngay lần đầu, tốc độ và bộ ba vàng.

## Tính năng chính

- **Phòng chơi**: mã 6 chữ số, link và mã QR thật (phóng to toàn màn hình).
- **Kho thẻ cho giáo viên**:
  - soạn, sửa, xóa bộ ba (7 kiểu: Câu hỏi – Đáp án – Giải thích, Khái niệm – Định nghĩa – Ví dụ, Hình ảnh – Tên gọi – Công dụng, Đoạn mã – Kết quả – Giải thích, Sự kiện – Thời gian – Ý nghĩa, Bài toán – Công thức – Kết quả, Tình huống – Cách xử lý – Lý do)
  - mỗi thẻ có thể kèm ảnh, công thức `$...$`, đoạn mã; có thể thêm thẻ gây nhiễu
  - câu trắc nghiệm, trả lời ngắn và điền khuyết có lời giải thích cũng tự chuyển thành bộ ba
- **Nhập Excel/CSV** theo tệp mẫu (cột Thẻ 1, Thẻ 2, Thẻ 3, Kiểu bộ ba, Thẻ gây nhiễu).
- **Kiểm tra bộ thẻ**: phát hiện thẻ trùng nội dung, thẻ dễ gây nhầm lẫn, thẻ nhiễu trùng thẻ đúng và câu không dùng được.
- **Thiết lập phòng**: thời lượng 5/6/7 phút, số vòng, thời gian mỗi vòng, cỡ cụm, số lần thử, điểm thưởng tốc độ, thẻ gây nhiễu, người máy hoặc rồng.
- **Màn chiếu trực tiếp**:
  - đấu trường hologram, cụm học sinh và đường liên kết sáng
  - tiến độ lắp ráp
  - điều khiển: tạm dừng, tiếp tục, thêm 15 giây, kết thúc sớm
- **Báo cáo**: bảng học sinh, bộ ba nào lớp còn nhầm (cho giáo viên), các cụm, danh sách liên kết. Xuất Excel, CSV, PDF.
- **Học sinh**:
  - không cần tài khoản: chỉ tên và nhân vật (mã học sinh không bắt buộc)
  - tự kết nối lại khi mất mạng
  - chỉnh nhạc và hiệu ứng (bật/tắt, âm lượng), có chế độ dịu mắt
- **Tự học**: luyện ghép từng bộ hoặc chơi một phiên truy tìm riêng với thẻ hệ thống.
- **Âm thanh**: nhạc điện tử sôi động và hiệu ứng tổng hợp hoàn toàn bằng WebAudio, không dùng tệp có bản quyền.
- **Hình ảnh**: đồ họa Canvas 2.5D do mã nguồn tự vẽ (nhân vật nguyên bản, không dùng biểu tượng cảm xúc).

## Chạy trên máy tính

Yêu cầu **Node.js 22.13 trở lên** (dùng SQLite tích hợp sẵn – không cần cài cơ sở dữ liệu).

```bash
npm install
```

```bash
npm start
```

Mở `http://localhost:3000`:

- Giáo viên: `http://localhost:3000/giao-vien` → đăng ký tài khoản (tự có sẵn bộ mẫu "Mật mã Tin học 6 phút" và bộ mẫu đủ 7 kiểu bộ ba) → **Kiểm tra bộ thẻ** → **Tạo phòng chơi** → chọn thời lượng 5/6/7 phút hoặc tùy chỉnh → màn hình trình chiếu mở ra với mã QR.
- Học sinh: quét mã QR hoặc vào `http://<địa-chỉ-máy>:3000/play` rồi nhập mã phòng.

Học sinh dùng điện thoại trong cùng mạng Wi-Fi có thể vào bằng địa chỉ IP của máy giáo viên (ví dụ `http://192.168.1.20:3000`). Để có link dùng được ở mọi nơi, hãy triển khai lên Internet như hướng dẫn dưới đây.

## Đưa lên Internet (có link thật)

Trò chơi cần **một máy chủ chạy liên tục** (Node.js + WebSocket). Các dịch vụ chỉ chứa trang tĩnh (GitHub Pages, Netlify…) không chạy được.

### Render (render.com) + Neon (miễn phí)

1. Đưa thư mục dự án lên một kho GitHub.
2. Trên Render chọn **New → Blueprint**, chọn kho vừa tạo. Tệp `render.yaml` đã cấu hình sẵn.
3. Khi được hỏi `DATABASE_URL`, dán chuỗi kết nối PostgreSQL của Neon (có thể dùng chung với các trò chơi khác).
4. Sau khi triển khai xong, link có dạng `https://mat-ma-45.onrender.com`.

### Máy chủ riêng / VPS bằng Docker

```bash
docker build -t mat-ma-45 .
```

```bash
docker run -d --name mat-ma-45 -p 3000:3000 -v matma-data:/data -e PUBLIC_URL=https://ten-mien-cua-ban.vn --restart unless-stopped mat-ma-45
```

Đặt Nginx/Caddy phía trước để có HTTPS và bật chuyển tiếp WebSocket (`Upgrade`, `Connection "upgrade"`).

### Biến môi trường

| Biến | Ý nghĩa | Mặc định |
|---|---|---|
| `PORT` | Cổng máy chủ | `3000` |
| `PUBLIC_URL` | Địa chỉ công khai dùng để tạo link và mã QR (nên đặt khi chạy sau proxy/tên miền) | Tự nhận từ yêu cầu |
| `DATA_DIR` | Thư mục lưu CSDL và tệp tải lên – phải là ổ đĩa bền vững | `./data` |
| `DB_FILE` | Đường dẫn tệp CSDL SQLite (nếu muốn đặt riêng) | `DATA_DIR/matma.db` |
| `TOKEN_SECRET` | Khóa bí mật mã hóa mã thẻ và lựa chọn | Tự tạo và lưu trong `DATA_DIR/.token-secret` |
| `NODE_ENV` | Đặt `production` để bật bộ nhớ đệm tệp tĩnh | – |

Sao lưu dữ liệu: sao chép thư mục `DATA_DIR` (tệp `matma.db*` và thư mục `uploads/`).

## Kiểm thử

```bash
npm test
```

Kiểm thử nhanh toàn hệ thống trên CSDL tạm, gồm:

- tài khoản, phân quyền
- bộ ba thẻ: soạn, kiểm tra trùng, nhập Excel/CSV, tự học
- chia cụm và thẻ hệ thống cho lớp lẻ (7, 8 học sinh); bộ ba chỉ liên kết khi cả ba cùng chọn đúng
- giới hạn số lần thử; điện thoại không nhận được đáp án; kết nối lại
- báo cáo và xuất tệp

```bash
npm run loadtest -- http://localhost:3000 45
```

Kiểm thử tải: một giáo viên và 45 (hoặc 60) học sinh mô phỏng chơi trọn buổi. Học sinh mô phỏng chỉ dùng khi kiểm thử, không bao giờ xuất hiện trong phòng thật. Kiểm thử gồm:

- gửi và xác nhận kết nối, kết nối lại giữa chừng
- đo độ trễ
- đối chiếu số liên kết với báo cáo

## Bảo mật & quyền riêng tư

- Điện thoại học sinh chỉ nhận mã thẻ ngẫu nhiên theo từng phòng, không nhận thẻ nào cùng bộ với thẻ nào. Máy chủ tự kiểm tra bộ ba, giới hạn số lần thử, kiểm soát thời gian và chống gửi dồn dập.
- Chỉ giáo viên chủ phòng (đăng nhập bằng cookie httpOnly) mới điều khiển được phòng và xem báo cáo.
- Mật khẩu được băm bằng bcrypt; đăng nhập có giới hạn số lần thử.
- Học sinh chỉ cần nhập tên (mã học sinh không bắt buộc). Bảng xếp hạng chỉ hiển thị nhóm dẫn đầu; mỗi học sinh xem kết quả riêng trên thiết bị của mình. Không có mua bán bằng tiền thật.

## Cấu trúc thư mục

```
server/              Máy chủ Express + Socket.IO
  index.js           API, trang, sự kiện thời gian thực
  db.js              Cơ sở dữ liệu SQLite · persist.js sao lưu Neon
  questions.js       Bộ ba thẻ và các dạng câu hỏi: kiểm tra, ẩn đáp án
  importer.js        Nhập Excel / CSV / Word, tạo tệp mẫu
  reports.js         Báo cáo, xuất Excel / CSV / PDF
  game/cipher.js     Luật trò chơi: chia cụm, chia thẻ, thẻ hệ thống, kết nối, liên kết, tình huống, điểm, kết quả
public/              Giao diện
  index.html         Trang chủ · teacher.html (/giao-vien) · host.html (/trinh-chieu) · play.html (/play) · solo.html (/tu-hoc)
  js/shared/cipher.mjs  Kiểu bộ ba, cụm, tình huống, người khổng lồ – dùng chung cho trình duyệt và máy chủ
  js/arena.js        Đấu trường hologram Canvas 2.5D, thẻ, mảnh ghép, người máy / rồng lắp ráp và nhảy múa
  js/film.js         Hàm vẽ dùng chung
  js/art.js          Nhân vật đại diện học sinh
  js/audio.js        Nhạc điện tử và hiệu ứng tổng hợp bằng WebAudio
tests/               Kiểm thử nhanh và kiểm thử tải
```

## Lưu dữ liệu lâu dài trên gói miễn phí (Neon)

Gói Free của Render xóa ổ đĩa mỗi khi máy chủ khởi động lại. Đặt biến môi trường `DATABASE_URL` là chuỗi kết nối PostgreSQL (ví dụ dự án miễn phí trên neon.tech):
máy chủ sẽ tải bản sao lưu về khi khởi động, sao lưu mỗi 10 giây khi có thay đổi và sao lưu lần cuối trước khi tắt (`server/persist.js`).
Nếu không đọc được bản sao lưu cũ, máy chủ vẫn chạy nhưng tắt sao lưu để không ghi đè dữ liệu cũ.
Dữ liệu được lưu trong bảng `mm_files`, nên có thể dùng chung một cơ sở dữ liệu Neon với các trò chơi khác (mỗi trò chơi một bảng riêng).
