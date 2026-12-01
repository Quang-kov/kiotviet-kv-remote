import { createPassword, credentials, seal, unseal } from "./guide-crypto.mjs";

const node = id => document.getElementById(id);
const setVisible = (id, show) => { node(id).hidden = !show; };
const messages = {
  JOIN_FAILED: "ID hoặc mật khẩu sai, đã hết hạn hoặc đã được dùng.",
  ACCESS_DENIED: "Phiên đã hết quyền truy cập.",
  STALE: "Ảnh này đã cũ. Khách vui lòng gửi ảnh mới.",
  SLOW_DOWN: "Có quá nhiều yêu cầu. Vui lòng chờ một phút.",
  BUSY: "Máy chủ đang bận. Vui lòng thử lại sau.",
  CLOSED: "Phiên chỉ dẫn đã kết thúc hoặc hết hạn."
};
let endpoint = "";
let role = "owner";
let busy = false;
let session;
let pollTimer;
let stepTimer;

function feedback(text, error = false) {
  node("feedback").textContent = text;
  node("feedback").classList.toggle("error", error);
}

function render() {
  const current = session;
  const owner = current?.role === "owner";
  const active = current?.phase === "active";
  setVisible("start", !current);
  setVisible("settings", !current);
  setVisible("owner-start", role === "owner");
  setVisible("staff-start", role === "staff");
  setVisible("session", Boolean(current));
  setVisible("invitation", owner && current.phase === "waiting");
  setVisible("approval", owner && current.phase === "pending");
  setVisible("owner-tools", owner && active);
  setVisible("preview", owner && active && Boolean(current.preview));
  setVisible("staff-tools", Boolean(current) && !owner && active);
  setVisible("annotation", Boolean(current?.remoteImage));
  node("session-id").textContent = current ? "Phiên " + current.id : "";
  node("share-password").value = current?.password ?? "";
  node("join-request").textContent = current?.label ? current.label + " muốn tham gia (tên do người hỗ trợ nhập)." : "";
  node("server-label").textContent = endpoint ? "Đang dùng " + endpoint : "Nhập địa chỉ máy chủ trên cả hai máy trước khi tạo phiên.";
  for (const id of ["create", "approve", "capture", "send", "discard", "mark", "mark-center", "stop"]) node(id).disabled = busy;
  node("staff-start").querySelector("button").disabled = busy;
}

function endpointFor(value) {
  try {
    const url = new URL(value.trim());
    const local = url.hostname === "localhost" || url.hostname === "127.0.0.1";
    if (!(url.protocol === "https:" || (local && url.protocol === "http:")) ||
        url.username || url.password || url.pathname !== "/" || url.search || url.hash) throw new Error();
    return url.origin;
  } catch {
    throw new Error("Nhập địa chỉ HTTPS của máy chủ. Bản lab hỗ trợ HTTP trên localhost.");
  }
}

function requireEndpoint() {
  if (endpoint) return;
  node("settings").open = true;
  node("server").focus();
  throw new Error("Chưa chọn máy chủ kết nối.");
}

async function api(server, action, payload, keepalive = false) {
  let response;
  try {
    response = await fetch(server + "/v1/" + action, {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload), credentials: "omit", redirect: "error",
      cache: "no-store", signal: AbortSignal.timeout(8_000), keepalive
    });
  } catch {
    throw new Error("Không kết nối được máy chủ chỉ dẫn. Kiểm tra địa chỉ và kết nối mạng.");
  }
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    const error = new Error(messages[data.error] ?? "Máy chủ chưa xử lý được yêu cầu.");
    error.code = data.error;
    throw error;
  }
  return data;
}

const request = (current, action, fields = {}, keepalive = false) =>
  api(current.server, action, { id: current.id, token: current.token, ...fields }, keepalive);
const context = (current, type, frameId) => [current.id, type, frameId].join("/");

async function tabAction(action, fields = {}, binding = session?.binding) {
  const reply = await chrome.runtime.sendMessage({ channel: "kv-guide-panel", action, binding, ...fields });
  if (!reply?.ok) throw new Error(reply?.error ?? "Chrome chưa sẵn sàng với tab này.");
  if (binding && reply.value?.binding && session?.binding === binding && binding.scope === reply.value.binding.scope) {
    session.binding = reply.value.binding;
  }
  return reply.value;
}

async function run(operation) {
  if (busy) return;
  busy = true;
  render();
  try { await operation(); }
  catch (error) { feedback(error.message, true); }
  finally { busy = false; render(); }
}

function begin(details) {
  session = { ...details, role, server: endpoint, seen: 0, frameId: "" };
  render();
  schedule(session, 0);
}

function schedule(current, delay = 850) {
  clearTimeout(pollTimer);
  if (session === current) pollTimer = setTimeout(() => poll(current), delay);
}

function discardPreview(current) {
  current.preview = undefined;
  node("preview-image").removeAttribute("src");
  render();
}

function resetStaffImage(current) {
  current.remoteImage = "";
  node("staff-image").removeAttribute("src");
  setVisible("local-mark", false);
}

function detach(current) {
  if (session !== current) return;
  clearTimeout(pollTimer);
  clearTimeout(stepTimer);
  session = undefined;
  if (current.binding) tabAction("stop", {}, current.binding).catch(() => {});
  node("preview-image").removeAttribute("src");
  resetStaffImage(current);
  node("annotation-note").value = "";
  render();
}

async function freshFrame(current, frame) {
  try {
    const view = await tabAction("inspect", {}, current.binding);
    return view.documentId === frame.documentId && view.revision === frame.revision && view.url === frame.url;
  } catch { return false; }
}

async function invalidate(current, frame) {
  if (current.published !== frame) return;
  current.published = undefined;
  try { await request(current, "invalidate", { frameId: frame.id }); }
  catch (error) {
    if (error.code !== "STALE") {
      if (session === current && !current.published) current.published = frame;
      throw error;
    }
  }
  feedback("Tab đã thay đổi. Chụp và gửi ảnh mới khi cần.");
}

async function customerEvent(current, event) {
  if (event.type !== "mark" || current.published?.id !== event.id) return;
  const frame = current.published;
  const { x, y, text } = await unseal(current.key, context(current, "mark", frame.id), event.packet);
  if (session !== current || current.published !== frame) return;
  const { documentId, revision, url } = frame;
  const placed = await tabAction("mark", { fields: { x, y, text, documentId, revision, url } }, current.binding)
    .then(result => Boolean(result?.marked))
    .catch(() => false);
  if (!placed) return invalidate(current, frame);
  try { await request(current, "receipt", { frameId: frame.id, markSeq: event.seq }); }
  catch (error) { if (error.code !== "STALE") throw error; }
}

async function staffEvent(current, event) {
  if (event.type === "receipt" && current.frameId === event.id) {
    feedback("Dấu chỉ dẫn đã hiện trên tab khách.");
    return;
  }
  if (event.type !== "frame") return;
  const data = await unseal(current.key, context(current, "frame", event.id), event.packet);
  if (session !== current || current.frameId !== event.id) return;
  if (typeof data.image !== "string" || !/^data:image\/jpeg;base64,[a-zA-Z0-9+/]+={0,2}$/.test(data.image)) {
    throw new Error("Ảnh nhận được không hợp lệ.");
  }
  current.remoteImage = data.image;
  node("staff-image").src = data.image;
  feedback("Bấm vào vị trí cần khoanh trên ảnh.");
}

async function poll(current) {
  try {
    const state = await request(current, "poll", { last: current.seen });
    if (session !== current) return;
    if (current.phase !== state.phase) {
      feedback(state.phase === "active" ? "Đã kết nối. Chờ ảnh được khách duyệt."
        : current.role === "owner" ? "Có yêu cầu tham gia." : "Chờ khách đồng ý.");
    }
    current.phase = state.phase;
    current.label = state.label;
    if (current.phase === "active") current.password = "";
    if (current.role === "staff" && current.frameId !== state.frameId) {
      resetStaffImage(current);
      current.frameId = state.frameId;
      if (!state.frameId) feedback("Chờ khách gửi ảnh tab mới.");
    }
    const published = current.published;
    if (published && !busy && !(await freshFrame(current, published)) && session === current && !busy) {
      await invalidate(current, published);
    }
    if (state.event && session === current) {
      if (busy) return;
      const apply = current.role === "owner" ? customerEvent : staffEvent;
      await apply(current, state.event);
      current.seen = state.event.seq;
    }
    render();
  } catch (error) {
    if (session !== current) return;
    if (error.code === "CLOSED" || error.code === "ACCESS_DENIED") detach(current);
    feedback(error.message, true);
  } finally { schedule(current); }
}

async function createSession() {
  requireEndpoint();
  const { id: windowId } = await chrome.windows.getCurrent();
  const binding = await tabAction("bind", { windowId });
  try {
    const password = createPassword();
    const secret = await credentials(password);
    const created = await api(endpoint, "create", { proof: secret.proof });
    begin({ ...created, key: secret.key, password, binding, phase: "waiting" });
    feedback("Chờ người hỗ trợ nhập ID và mật khẩu.");
  } catch (error) {
    await tabAction("stop", {}, binding).catch(() => {});
    throw error;
  }
}

async function joinSession() {
  requireEndpoint();
  const id = node("invite-id").value.replace(/\s/g, "");
  const label = node("name").value.trim();
  if (!/^[0-9]{6}$/.test(id) || !label) throw new Error("Nhập tên hiển thị và ID gồm 6 chữ số.");
  const secret = await credentials(node("invite-password").value.trim());
  const joined = await api(endpoint, "join", { id, label, proof: secret.proof });
  node("invite-password").value = "";
  begin({ ...joined, key: secret.key, phase: "pending" });
  feedback("Đã gửi yêu cầu. Chờ khách đồng ý.");
}

async function fitImage(dataUrl, maxLength = 950_000) {
  if (dataUrl.length <= maxLength) return dataUrl;
  const bitmap = await new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error("Không đọc được ảnh vừa chụp."));
    img.src = dataUrl;
  });
  const canvas = document.createElement("canvas");
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Ảnh tab quá lớn. Thu nhỏ cửa sổ Chrome rồi chụp lại.");
  for (const [scale, quality] of [[0.8, 0.55], [0.65, 0.5], [0.5, 0.45], [0.4, 0.4]]) {
    canvas.width = Math.max(1, Math.round(bitmap.naturalWidth * scale));
    canvas.height = Math.max(1, Math.round(bitmap.naturalHeight * scale));
    ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    const resized = canvas.toDataURL("image/jpeg", quality);
    if (resized.length <= maxLength) return resized;
  }
  throw new Error("Ảnh tab quá lớn. Thu nhỏ cửa sổ Chrome rồi chụp lại.");
}

async function capturePreview() {
  const current = session;
  discardPreview(current);
  const frame = await tabAction("capture", {}, current.binding);
  const image = await fitImage(frame.image);
  if (session !== current) return;
  current.preview = { ...frame, image };
  node("preview-image").src = image;
  feedback("Kiểm tra ảnh rồi bấm Gửi ảnh này.");
}

async function publishPreview() {
  const current = session;
  const preview = current.preview;
  if (!preview) return;
  const id = crypto.randomUUID();
  const packet = await seal(current.key, context(current, "frame", id), { image: preview.image });
  if (!(await freshFrame(current, preview))) {
    discardPreview(current);
    throw new Error("Tab đã thay đổi sau khi chụp. Chụp lại để gửi đúng ảnh.");
  }
  if (session !== current) return;
  await request(current, "frame", { frameId: id, packet });
  const { documentId, revision, url } = preview;
  current.published = { id, documentId, revision, url };
  discardPreview(current);
  feedback("Đã gửi ảnh. Chờ người hỗ trợ khoanh vị trí.");
}

async function placeMarker(x, y) {
  const current = session;
  if (!current?.remoteImage || !Number.isFinite(x) || !Number.isFinite(y) || x < 0 || x > 1 || y < 0 || y > 1) return;
  const frameId = current.frameId;
  const text = node("annotation-note").value.trim();
  const packet = await seal(current.key, context(current, "mark", frameId), { x, y, text });
  await request(current, "mark", { frameId, packet });
  if (session !== current || current.frameId !== frameId) return;
  node("local-mark").style.left = x * 100 + "%";
  node("local-mark").style.top = y * 100 + "%";
  setVisible("local-mark", true);
  feedback("Đã gửi dấu chỉ dẫn. Đang chờ tab khách xác nhận.");
}

node("server-form").addEventListener("submit", event => {
  event.preventDefault();
  if (busy) return;
  let server;
  try { server = endpointFor(node("server").value); }
  catch (error) { feedback(error.message, true); return; }
  const { protocol, hostname } = new URL(server);
  const permission = chrome.permissions.request({ origins: [protocol + "//" + hostname + "/*"] });
  run(async () => {
    if (!(await permission)) throw new Error("Chrome chưa cho phép kết nối địa chỉ này.");
    await chrome.storage.local.set({ kvGuideEndpoint: server });
    endpoint = server;
    node("settings").open = false;
    feedback("Đã lưu máy chủ chỉ dẫn.");
  });
});
for (const name of ["owner", "staff"]) {
  node(name + "-role").addEventListener("click", () => {
    if (busy) return;
    role = name;
    for (const option of ["owner", "staff"]) node(option + "-role").setAttribute("aria-pressed", String(role === option));
    feedback("");
    render();
  });
}
node("create").addEventListener("click", () => run(createSession));
node("staff-start").addEventListener("submit", event => { event.preventDefault(); run(joinSession); });
node("approve").addEventListener("click", () => run(async () => {
  const current = session;
  await request(current, "approve");
  current.password = "";
  current.phase = "active";
  feedback("Đã cho phép. Bạn có thể chụp và duyệt ảnh.");
}));
node("capture").addEventListener("click", () => run(capturePreview));
node("send").addEventListener("click", () => run(publishPreview));
node("discard").addEventListener("click", () => discardPreview(session));
node("mark").addEventListener("click", event => {
  if (event.detail === 0) return;
  const rect = node("staff-image").getBoundingClientRect();
  run(() => placeMarker((event.clientX - rect.left) / rect.width, (event.clientY - rect.top) / rect.height));
});
node("mark-center").addEventListener("click", () => run(() => placeMarker(.5, .5)));
node("stop").addEventListener("click", () => run(async () => {
  const current = session;
  detach(current);
  try { await request(current, "close"); }
  catch (error) { if (error.code !== "CLOSED") throw error; }
  feedback("Đã kết thúc phiên chỉ dẫn.");
}));
window.addEventListener("pagehide", () => {
  const current = session;
  if (!current) return;
  detach(current);
  request(current, "close", {}, true).catch(() => {});
});
chrome.runtime.onMessage.addListener((message, sender) => {
  if (sender.id !== chrome.runtime.id || message?.channel !== "kv-guide-step") return;
  const current = session;
  if (!current || current.role !== "owner" || current.phase !== "active" ||
      current.binding?.scope !== message.scope || current.preview) return;
  clearTimeout(stepTimer);
  feedback("Đã thao tác xong bước vừa khoanh — đang chụp ảnh bước tiếp theo…");
  stepTimer = setTimeout(() => {
    if (session === current && !busy && !current.preview) run(capturePreview);
  }, 600);
});

const saved = await chrome.storage.local.get("kvGuideEndpoint");
if (saved.kvGuideEndpoint) {
  endpoint = saved.kvGuideEndpoint;
  node("server").value = endpoint;
} else {
  node("settings").open = true;
}
render();
