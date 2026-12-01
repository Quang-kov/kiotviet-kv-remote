"use strict";

const guidePage = chrome.runtime.getURL("guide.html");

function isSupported(rawUrl) {
  if (!rawUrl) return false;
  const { protocol, hostname, username, password } = new URL(rawUrl);
  if (username || password) return false;
  if (hostname === "localhost" || hostname === "127.0.0.1") return protocol === "http:" || protocol === "https:";
  return protocol === "https:" && (hostname.endsWith(".kiotviet.vn") || hostname.endsWith(".kiotviet.com"));
}

function overlay(binding, action, fields = {}) {
  return chrome.tabs.sendMessage(binding.tabId, { ...fields, channel: "kv-guide-overlay", action, scope: binding.scope }, {
    documentId: binding.documentId
  });
}

async function bind(windowId) {
  const [tab] = await chrome.tabs.query({ active: true, windowId });
  if (!isSupported(tab?.url)) {
    throw new Error("Mở tab KiotViet cần hỗ trợ rồi bấm biểu tượng KV Remote trên tab đó.");
  }
  return rebind(tab, {
    tabId: tab.id, windowId, origin: new URL(tab.url).origin, scope: crypto.randomUUID()
  });
}

async function rebind(tab, binding) {
  const [injection] = await chrome.scripting.executeScript({
    target: { tabId: tab.id }, files: ["guide-overlay.js"]
  });
  if (!injection?.documentId) throw new Error("Không xác định được trang đang mở.");
  const updated = { ...binding, documentId: injection.documentId, url: tab.url };
  if (!(await overlay(updated, "start", { origin: updated.origin }))) {
    throw new Error("Tab đã đổi địa chỉ gốc. Hãy tạo phiên mới trên trang cần chia sẻ.");
  }
  return updated;
}

async function inspectTab(binding) {
  const tab = await chrome.tabs.get(binding.tabId);
  if (!tab.active || tab.windowId !== binding.windowId || !isSupported(tab.url)) {
    throw new Error("Quay về đúng tab KiotViet đã chọn để tiếp tục.");
  }
  if (new URL(tab.url).origin !== binding.origin) {
    throw new Error("Tab đã đổi địa chỉ gốc. Quay về trang cũ hoặc tạo phiên mới trên trang cần chia sẻ.");
  }
  let current = { ...binding, url: tab.url };
  let view = await overlay(current, "inspect").catch(() => null);
  if (view === false) throw new Error("Phiên chỉ dẫn này đã được thay thế. Hãy tạo phiên mới.");
  if (!view?.sharing || view.url !== tab.url) {
    current = await rebind(tab, current);
    view = await overlay(current, "inspect");
  }
  if (!view?.sharing || view.url !== tab.url) {
    throw new Error("Không thể kết nối lại với tab này. Hãy tạo phiên mới.");
  }
  return { ...view, documentId: current.documentId, binding: current };
}

function sameView(first, second) {
  return first.documentId === second?.documentId && first.revision === second.revision && first.url === second.url;
}

async function capture(binding) {
  if (!(await chrome.windows.get(binding.windowId)).focused) {
    throw new Error("Đưa cửa sổ Chrome đang chia sẻ lên trước rồi chụp lại.");
  }
  const before = await inspectTab(binding);
  if (!(await overlay(before.binding, "clear"))) throw new Error("Trang đã thay đổi. Vui lòng chụp lại.");
  await overlay(before.binding, "mask");
  let image;
  try {
    image = await chrome.tabs.captureVisibleTab(binding.windowId, { format: "jpeg", quality: 60 });
  } finally {
    await overlay(before.binding, "unmask").catch(() => {});
  }
  const after = await inspectTab(before.binding);
  if (!sameView(before, after)) {
    throw new Error("Tab đã thay đổi khi chụp. Vui lòng chụp lại.");
  }
  const { documentId, revision, url } = before;
  return { image, documentId, revision, url, binding: before.binding };
}

async function handle(message) {
  const { action, binding, fields, windowId } = message;
  switch (action) {
    case "bind": return bind(windowId);
    case "capture": return capture(binding);
    case "inspect": return inspectTab(binding);
    case "mark": {
      const view = await inspectTab(binding);
      const marked = sameView(view, fields) && await overlay(view.binding, "mark", fields);
      return { marked, binding: view.binding };
    }
    case "stop": return overlay(binding, "stop");
    default: throw new Error("Yêu cầu chỉ dẫn không hợp lệ.");
  }
}

chrome.runtime.onMessage.addListener((message, sender, reply) => {
  if (sender.id !== chrome.runtime.id || sender.url !== guidePage || message?.channel !== "kv-guide-panel") return;
  handle(message).then(value => reply({ ok: true, value })).catch(error => {
    const text = error.message;
    reply({ ok: false, error: /Cannot access|Receiving end|No tab|Cannot find|Extension manifest must/i.test(text)
      ? "Tab đã đóng, đổi trang hoặc Chrome chưa cấp quyền. Bấm lại biểu tượng KV Remote trên tab cần chia sẻ."
      : text });
  });
  return true;
});
