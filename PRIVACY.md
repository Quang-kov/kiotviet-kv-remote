# Privacy Policy — KV Remote

**Effective Date:** 2026-12-01

KV Remote is a Chrome extension designed to help KiotViet customer support staff assist customers remotely via tab annotations or Windows remote support.

## 1. Data We Process (Only With Explicit User Action)
- **Tab Screenshots (Tab Guide mode):** When the user explicitly starts a guide session on a supported KiotViet tab and clicks **Chụp ảnh tab** ("Capture tab"), the extension automatically masks password and sensitive fields on-device, captures the visible area of that active tab, and removes the masks immediately. The user previews the image and must click **Gửi ảnh này** ("Send this image") before it is transmitted.
- **Session Metadata & Annotations:** Temporary 6-digit session IDs, display names entered by support staff, and pointer coordinates/notes placed on a screenshot.
- **Relay Server Address:** Stored locally in `chrome.storage.local` (`kvGuideEndpoint`).
- **Windows Remote ID:** In Windows Remote mode, the RustDesk ID entered by staff is passed locally via Chrome Native Messaging (`com.kiotviet.kv_remote`) to the local RustDesk client.

## 2. End-to-End Encryption & No Persistent Storage
- Screenshots and annotation messages are **encrypted end-to-end** in the browser using `HKDF-SHA256` and `AES-GCM-256` derived from a per-session 20-character password shared out-of-band between the customer and support staff.
- The relay server only holds encrypted packets in **volatile memory (RAM)** and cannot decrypt screenshots or notes.
- Sessions automatically expire (5 minutes for unjoined invitations, 30 minutes max active duration, or 90 seconds of inactivity) and are immediately purged when either participant closes the session.

## 3. Data Sharing & Tracking
- KV Remote **does not** collect browsing history, analytics, telemetry, or cookies.
- KV Remote **does not** sell or transfer user data to third parties.

## 4. Contact
For questions or support regarding KV Remote, please contact the repository maintainer via https://github.com/Quang-kov/kiotviet-kv-remote.
