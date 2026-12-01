# KV Remote 0.3.2

Khách hàng và nhân viên cùng dùng một extension Chrome 116 trở lên. **Chỉ dẫn trên tab** cho phép khoanh vị trí trên tab khách đã chọn. **Điều khiển Windows** dùng RustDesk để xem màn hình và thao tác chuột, bàn phím.

## Build từ mã nguồn

Trên Windows có .NET Framework 4.x, chạy `build.cmd` từ thư mục gốc để tạo `KVRemoteSetup.exe` cạnh thư mục `extension`. Gói thử đính kèm có sẵn tệp này.

## Nạp extension

Giải nén ZIP. Trên mỗi máy, mở `chrome://extensions`, bật **Developer mode** theo chính sách của máy lab và bấm **Load unpacked**. Chọn thư mục `extension`. Nếu đã nạp đúng thư mục của bản mới, bấm **Reload**. Nếu chuyển từ thư mục bản cũ, gỡ mục bản cũ rồi nạp thư mục mới. Hai phiên bản dùng cùng ID extension để tiếp tục dùng cầu nối Windows đã đăng ký.

## Chỉ dẫn trên tab

Chế độ này chạy trong Chrome. Khách bấm **Chụp ảnh tab**, xem trước và chọn **Gửi ảnh này**. Nhân viên khoanh trên ảnh đã nhận. Dấu khoanh và lời chỉ dẫn hiện ngay trên tab của khách để khách tự thao tác. Mỗi ảnh là một lần chụp riêng.

### Chạy thử trên một máy với hai hồ sơ Chrome

1. Mở PowerShell tại thư mục đã giải nén. Với Node.js 20 trở lên, chạy:

   ```powershell
   $env:KV_GUIDE_LAB = '1'
   node .\server\relay.mjs
   ```

2. Mở hai hồ sơ Chrome, nạp cùng extension. Trong **Chỉ dẫn trên tab → Mở bảng chỉ dẫn → Máy chủ kết nối**, lưu `http://127.0.0.1:8789` ở cả hai nơi.
3. Ở hồ sơ khách, mở `http://127.0.0.1:8789/demo`, bấm lại biểu tượng KV Remote trên tab này, rồi chọn **Nhận hướng dẫn → Tạo phiên cho tab này**. Chia sẻ ID và mật khẩu phiên trong buổi test.
4. Ở hồ sơ nhân viên, chọn **Hướng dẫn khách**, nhập tên, ID và mật khẩu. Khách bấm **Cho phép nhận ảnh**. Khách chụp, xem trước và gửi ảnh. Nhân viên bấm vị trí **Thiết lập mẫu in**. Quay lại cửa sổ hồ sơ khách để kiểm tra dấu chỉ dẫn. Nếu đang thử trên cùng một màn hình, giữ cửa sổ khách ở vị trí có thể quan sát khi chuyển qua lại.
5. Thử reload giữ nguyên URL, rồi chụp ảnh ngay trong phiên. Kiểm tra dấu từ ảnh trước reload bị từ chối và ảnh vừa chụp có thể gửi. Lặp lại với một đường dẫn khác trên cùng địa chỉ gốc. Bấm **Kết thúc phiên** và kiểm tra cả hai bên đóng phiên.

### Dùng hai máy lab

Cả hai máy trỏ về cùng địa chỉ HTTPS của máy chủ chỉ dẫn. Chạy `node server/relay.mjs` sau reverse proxy HTTPS, hoặc truyền `KV_GUIDE_TLS_CERT` và `KV_GUIDE_TLS_KEY` là đường dẫn PEM để Node phục vụ TLS. Máy chủ mặc định lắng nghe `127.0.0.1:8789`. Đổi `KV_GUIDE_HOST` và `KV_GUIDE_PORT` khi triển khai theo cấu hình hạ tầng.

Extension hỗ trợ HTTPS trên các tên miền con `kiotviet.vn` và `kiotviet.com`, cùng các trang loopback dùng cho lab. Chọn đúng tab rồi bấm biểu tượng KV Remote để Chrome cấp quyền tạm thời. Phiên tiếp tục khi reload hoặc chuyển đường dẫn trong cùng địa chỉ gốc, tức cùng giao thức, tên máy chủ và cổng. Khi chuyển sang địa chỉ gốc khác, bấm biểu tượng KV Remote trên trang mới để tạo phiên mới. Ảnh cũ bị vô hiệu hóa khi tài liệu, URL hoặc khung nhìn thay đổi. Đồng hồ và bộ đếm chỉ cập nhật chữ có thể giữ ảnh đang dùng nếu bố cục điều khiển vẫn ổn định. Máy chủ giữ ảnh đã mã hóa và thông tin phiên trong RAM. Tên người hỗ trợ do người dùng nhập. Phiên lab chưa có xác thực nhân viên bằng tài khoản KiotViet.

## Điều khiển Windows

Chạy `KVRemoteSetup.exe` và bấm **Thiết lập Windows** nếu chưa thiết lập. Bộ này dùng RustDesk có sẵn, cho chọn tệp từ [trang phát hành chính thức](https://github.com/rustdesk/rustdesk/releases), hoặc hỏi trước khi tải bản Portable đã cố định SHA-256. Chờ RustDesk hiện **Ready / Sẵn sàng** trên cả hai máy.

1. Trên máy khách, mở **KV Remote** → **Điều khiển Windows** → **Nhận hỗ trợ** → **Mở hỗ trợ Windows**. Đọc ID và mật khẩu tạm thời trong RustDesk.
2. Trên máy nhân viên, mở **KV Remote** → **Điều khiển Windows** → **Hỗ trợ khách hàng**. Nhập ID rồi bấm **Mở kết nối**. Nhập mật khẩu trong cửa sổ RustDesk. Nếu phía khách hiện yêu cầu xác nhận, người ngồi trước máy khách chọn **Cho phép**.
3. Thử mở Notepad trên máy khách và gõ một dòng. Tại máy khách, bấm **Ngắt kết nối** trong RustDesk rồi kiểm tra quyền xem và điều khiển đã dừng.
4. Với thao tác quản trị, để người đang ở máy khách xác nhận UAC khi cần. Đối chiếu [hướng dẫn của RustDesk cho Windows Portable](https://rustdesk.com/docs/en/client/windows/windows-portable-elevation/).

Mật khẩu tạm thời chỉ nhập trong RustDesk. Trên máy lab, dùng mật khẩu tạm, tắt truy cập không người giám sát và kết thúc phiên khi hỗ trợ xong.

## Kiểm tra bản lab

Extension hiện được nạp từ thư mục và bộ thiết lập Windows chưa ký số. Nếu chính sách của máy chặn một trong hai thành phần, dùng máy lab đã được phép.

Chạy `node --test tests/guide.test.mjs` để kiểm tra vòng đời phiên, quyền gửi ảnh, mã hóa và hủy ảnh cũ. Dùng hướng dẫn trên để nghiệm thu trên Chrome và thử phiên RustDesk thật giữa hai máy.
