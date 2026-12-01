# Hướng dẫn đưa KV Remote lên Chrome Web Store

## 1. Chuẩn bị gói ZIP để upload lên Chrome Web Store
Chrome Web Store **không cho phép giữ trường `"key"`** trong `manifest.json` khi upload bản mới lần đầu.
Trước khi nén thư mục `extension/` để nộp lên Store:
1. Tạo một bản sao thư mục `extension/`.
2. Xóa dòng `"key": "..."` trong `manifest.json` của bản sao đó.
3. (Khuyên dùng) Nếu đã có tên miền relay server cố định (ví dụ `https://guide.kiotviet.vn/*`), thay `"https://*/*"` trong `optional_host_permissions` bằng tên miền cụ thể để quá trình duyệt nhanh hơn.
4. Nén nội dung bên trong thư mục `extension/` thành file `.zip` rồi upload lên [Chrome Web Store Developer Dashboard](https://chrome.google.com/webstore/devconsole).

> **Lưu ý quan trọng về `KVRemoteSetup.exe`:**  
> Sau khi upload lên Chrome Web Store, Google sẽ cấp một **Extension ID mới**. Bạn cần cập nhật `Origin` trong `source/KVRemoteConfig.cs` thành `chrome-extension://<ID-MỚI-TỪ-CWS>/` và chạy lại `build.cmd` để tạo `KVRemoteSetup.exe` tương thích với bản Store.

---

## 2. Thông tin khai báo trên Chrome Web Store (Copy & Paste)

### Tên & Mô tả (Store Listing)
- **Name:** `KV Remote`
- **Summary:** `Hỗ trợ chỉ dẫn trực tiếp trên tab KiotViet và kết nối hỗ trợ từ xa trên Windows cho đội ngũ CSKH.`
- **Category:** `Productivity` / `Tools`
- **Privacy Policy URL:** `https://github.com/Quang-kov/kiotviet-kv-remote/blob/main/PRIVACY.md`
- **Visibility:** Chọn **Unlisted** (chỉ ai có link từ CSKH gửi mới cài được) hoặc **Public**.

### Giải trình quyền (Permission Justifications)
Dán các nội dung tiếng Anh sau vào mục **Privacy practices** trên Dashboard:

- **`activeTab`**:
  > Used only when the user clicks the extension icon and explicitly creates a Tab Guide session to capture the currently active KiotViet tab (`captureVisibleTab`) and display visual guidance markers.

- **`scripting`**:
  > Used to inject `guide-overlay.js` into the user-selected active KiotViet tab so support staff can highlight UI elements with non-interactive visual markers and short text notes.

- **`sidePanel`**:
  > Provides the persistent Side Panel UI (`guide.html`) where customers and support staff manage their session, preview screenshots before sending, and place annotations.

- **`storage`**:
  > Stores the user-configured relay server URL locally via `chrome.storage.local`.

- **`nativeMessaging`**:
  > Communicates with the locally installed `KVRemoteHost.exe` (`com.kiotviet.kv_remote`) to check RustDesk availability and launch the local RustDesk client when the user chooses Windows Remote Support.

- **`optional_host_permissions` (`https://*/*`, `http://localhost/*`, `http://127.0.0.1/*`)**:
  > Requested at runtime only when the user configures and saves their Tab Guide relay server address in Settings, allowing `fetch` requests to that specific server origin.

### Single Purpose Description
> Helps KiotViet customer support staff guide customers on KiotViet web tabs using end-to-end encrypted screenshots and visual markers, or launch local RustDesk for Windows remote assistance.
