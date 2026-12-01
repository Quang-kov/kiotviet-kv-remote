const encoder = new TextEncoder();
const decoder = new TextDecoder("utf-8", { fatal: true });
const salt = encoder.encode("KV Remote Guide v1");

function base64(bytes) {
  let text = "";
  for (let start = 0; start < bytes.length; start += 8192) {
    text += String.fromCharCode(...bytes.subarray(start, start + 8192));
  }
  return btoa(text);
}

export function createPassword() {
  return base64(crypto.getRandomValues(new Uint8Array(15))).replace(/\+/g, "-").replace(/\//g, "_");
}

export async function credentials(password) {
  if (!/^[A-Za-z0-9_-]{20}$/.test(password)) throw new Error("Mật khẩu phiên cần đủ 20 ký tự.");
  const material = await crypto.subtle.importKey("raw", encoder.encode(password), "HKDF", false, ["deriveKey", "deriveBits"]);
  const params = info => ({ name: "HKDF", hash: "SHA-256", salt, info: encoder.encode(info) });
  const [proof, key] = await Promise.all([
    crypto.subtle.deriveBits(params("join proof"), material, 256),
    crypto.subtle.deriveKey(params("message encryption"), material, { name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"])
  ]);
  return { proof: Array.from(new Uint8Array(proof), byte => byte.toString(16).padStart(2, "0")).join(""), key };
}

export async function seal(key, context, value) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const body = encoder.encode(JSON.stringify(value));
  const encrypted = new Uint8Array(await crypto.subtle.encrypt(
    { name: "AES-GCM", iv, additionalData: encoder.encode(context) }, key, body
  ));
  const packet = new Uint8Array(iv.length + encrypted.length);
  packet.set(iv);
  packet.set(encrypted, iv.length);
  return base64(packet);
}

export async function unseal(key, context, packet) {
  const bytes = Uint8Array.from(atob(packet), char => char.charCodeAt(0));
  const body = await crypto.subtle.decrypt({
    name: "AES-GCM", iv: bytes.subarray(0, 12), additionalData: encoder.encode(context)
  }, key, bytes.subarray(12));
  return JSON.parse(decoder.decode(body));
}
