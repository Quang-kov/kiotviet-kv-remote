"use strict";

const host = "com.kiotviet.kv_remote";
const customer = document.getElementById("customer");
const staff = document.getElementById("staff");
const form = document.getElementById("session");
const submit = document.getElementById("submit");
const idField = document.getElementById("id-field");
const remoteId = document.getElementById("remote-id");
const instructions = document.getElementById("instructions");
const feedback = document.getElementById("feedback");
const errors = {
  NOT_CONFIGURED: "Mở KVRemoteSetup.exe trong gói để thiết lập phần Windows.",
  ENGINE_NOT_PRESENT: "Chưa tìm thấy RustDesk. Mở lại KVRemoteSetup.exe để thiết lập.",
  LAUNCH_FAILED: "Windows chưa mở được RustDesk. Hãy thử mở RustDesk trực tiếp.",
  INVALID_ID: "Nhập ID gồm 1–16 chữ số."
};

let isStaff = false;
let ready = false;
let pending = true;
let windowsChecked = false;

const guideMode = document.getElementById("mode-guide");
const windowsMode = document.getElementById("mode-windows");
const openGuide = document.getElementById("open-guide");

function selectMode(windows) {
  guideMode.setAttribute("aria-pressed", String(!windows));
  windowsMode.setAttribute("aria-pressed", String(windows));
  document.getElementById("guide-mode").hidden = windows;
  document.getElementById("windows-mode").hidden = !windows;
  if (windows && !windowsChecked) {
    windowsChecked = true;
    showFeedback("Đang kiểm tra phần Windows.");
    send({ action: "status" }, () => {
      ready = true;
      showFeedback("");
    });
  }
}

guideMode.addEventListener("click", () => selectMode(false));
windowsMode.addEventListener("click", () => selectMode(true));
chrome.windows.getCurrent().then(({ id }) => {
  if (!Number.isInteger(id)) return;
  openGuide.disabled = false;
  openGuide.addEventListener("click", () => {
    chrome.sidePanel.open({ windowId: id }).then(() => window.close()).catch(() => {
      const message = document.getElementById("guide-feedback");
      message.textContent = "Chrome chưa mở được bảng chỉ dẫn. Hãy thử lại.";
      message.hidden = false;
    });
  });
});

function showFeedback(message, error = false) {
  feedback.textContent = message;
  feedback.classList.toggle("error", error);
  feedback.hidden = !message;
}

function render() {
  customer.setAttribute("aria-pressed", String(!isStaff));
  staff.setAttribute("aria-pressed", String(isStaff));
  instructions.textContent = isStaff
    ? "Nhập ID khách đọc, rồi nhập mật khẩu tạm thời trong cửa sổ RustDesk."
    : "Mở RustDesk và đọc ID cùng mật khẩu tạm thời cho nhân viên đang hỗ trợ bạn.";
  idField.hidden = !isStaff;
  submit.textContent = isStaff ? "Mở kết nối" : "Mở hỗ trợ Windows";
  submit.disabled = pending || !ready;
}

function selectRole(staffRole) {
  if (staffRole === isStaff) return;
  isStaff = staffRole;
  remoteId.value = "";
  remoteId.removeAttribute("aria-invalid");
  if (ready) showFeedback("");
  render();
}

function send(request, onSuccess) {
  pending = true;
  render();
  chrome.runtime.sendNativeMessage(host, request, (result) => {
    const transportError = chrome.runtime.lastError;
    pending = false;
    if (transportError || !result) {
      ready = false;
      showFeedback(errors.NOT_CONFIGURED, true);
    } else if (result.ok === true) {
      onSuccess();
    } else {
      if (result.code === "NOT_CONFIGURED" || result.code === "ENGINE_NOT_PRESENT") ready = false;
      showFeedback(errors[result.code] || "Yêu cầu mở phiên bị từ chối.", true);
    }
    render();
  });
}

customer.addEventListener("click", () => selectRole(false));
staff.addEventListener("click", () => selectRole(true));
form.addEventListener("submit", (event) => {
  event.preventDefault();
  if (pending || !ready) return;
  let request = { action: "open" };
  if (isStaff) {
    const id = remoteId.value.replace(/\s/g, "");
    if (!/^[0-9]{1,16}$/.test(id)) {
      remoteId.setAttribute("aria-invalid", "true");
      showFeedback(errors.INVALID_ID, true);
      remoteId.focus();
      return;
    }
    remoteId.removeAttribute("aria-invalid");
    request = { action: "connect", id };
  }
  showFeedback("Đang mở cửa sổ RustDesk…");
  send(request, () => showFeedback(request.action === "connect"
    ? "Tiếp tục trong cửa sổ RustDesk."
    : "ID và mật khẩu tạm thời đang hiển thị trong RustDesk."));
});

render();
