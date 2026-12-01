import { randomBytes, randomInt, timingSafeEqual } from "node:crypto";
import { readFileSync } from "node:fs";
import { createServer } from "node:http";
import { createServer as createTlsServer } from "node:https";
import { pathToFileURL } from "node:url";

const limit = 1_300_000;
const inviteMs = 5 * 60_000;
const sessionMs = 30 * 60_000;
const heartbeatMs = 90_000;
const proofPattern = /^[a-f0-9]{64}$/;
const idPattern = /^[0-9]{6}$/;
const tokenPattern = /^[a-zA-Z0-9_-]{43}$/;
const uuidPattern = /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/;
const encryptedPattern = /^[a-zA-Z0-9+/]+={0,2}$/;
const token = () => randomBytes(32).toString("base64url");

class RelayError extends Error {
  constructor(status, code) {
    super(code);
    this.status = status;
  }
}

const requireValue = (condition, status, code) => {
  if (!condition) throw new RelayError(status, code);
};

export function createGuideRelay({ clock = Date.now } = {}) {
  const sessions = new Map();
  const attempts = new Map();

  function expire(now) {
    for (const [id, session] of sessions) {
      const expired = session.deadline <= now;
      const disconnected = session.phase === "active" &&
        Math.min(session.ownerSeen, session.staffSeen) + heartbeatMs <= now;
      if (expired || disconnected) sessions.delete(id);
    }
    for (const [key, recent] of attempts) {
      if (recent.until <= now) attempts.delete(key);
    }
  }

  function throttle(key, maximum, now) {
    let entry = attempts.get(key);
    if (!entry) {
      requireValue(attempts.size < 4096, 503, "BUSY");
      entry = { until: now + 60_000, count: 0 };
      attempts.set(key, entry);
    }
    requireValue(entry.count < maximum, 429, "SLOW_DOWN");
    entry.count++;
  }

  function dispatch(action, input, peer = "local") {
    const now = clock();
    expire(now);
    requireValue(input && typeof input === "object" && !Array.isArray(input), 400, "BAD_REQUEST");
    if (action === "create") {
      throttle("create:" + peer, 15, now);
      requireValue(typeof input.proof === "string" && proofPattern.test(input.proof), 400, "BAD_REQUEST");
      requireValue(sessions.size < 64, 503, "BUSY");
      let id;
      do { id = String(randomInt(100_000, 1_000_000)); } while (sessions.has(id));
      const access = token();
      sessions.set(id, { access, proof: input.proof, phase: "waiting", deadline: now + inviteMs, ownerSeen: now, sequence: 0 });
      return { id, token: access };
    }

    const { id, proof, label, frameId, packet } = input;
    requireValue(typeof id === "string" && idPattern.test(id), 400, "BAD_REQUEST");
    const session = sessions.get(id);
    if (action === "join") {
      throttle("join:" + peer, 20, now);
      requireValue(session && typeof proof === "string" && proofPattern.test(proof) &&
        timingSafeEqual(Buffer.from(proof), Buffer.from(session.proof)), 404, "JOIN_FAILED");
      requireValue(session.phase === "waiting", 409, "JOIN_FAILED");
      requireValue(typeof label === "string" && label.trim().length > 0 && label.trim().length <= 64, 400, "BAD_REQUEST");
      session.staff = token();
      session.label = label.trim();
      session.staffSeen = now;
      session.phase = "pending";
      return { id, token: session.staff };
    }
    requireValue(session, 404, "CLOSED");
    const access = input.token;
    const validToken = typeof access === "string" && tokenPattern.test(access);
    const owner = validToken && access === session.access;
    requireValue(owner || (validToken && access === session.staff), 403, "ACCESS_DENIED");

    if (action === "poll") {
      session[owner ? "ownerSeen" : "staffSeen"] = now;
      const state = { phase: session.phase, label: session.label ?? "", frameId: session.frame?.id ?? "" };
      const last = Number.isSafeInteger(input.last) ? input.last : 0;
      if (owner && session.mark?.seq > last) state.event = session.mark;
      if (!owner && session.frame?.seq > last) state.event = session.frame;
      if (!owner && session.receipt?.seq > last && !state.event) state.event = session.receipt;
      return state;
    }
    if (action === "close") {
      sessions.delete(id);
      return {};
    }
    if (action === "approve") {
      requireValue(owner && session.phase === "pending", 403, "ACCESS_DENIED");
      session.phase = "active";
      session.ownerSeen = now;
      session.staffSeen = now;
      session.deadline = now + sessionMs;
      return {};
    }
    requireValue(session.phase === "active" && uuidPattern.test(frameId ?? ""), 409, "STALE");
    if (action === "invalidate") {
      requireValue(owner && session.frame?.id === frameId, 409, "STALE");
      delete session.frame;
      delete session.mark;
      delete session.receipt;
      return {};
    }
    if (action === "receipt") {
      requireValue(owner && session.frame?.id === frameId && session.mark?.seq === input.markSeq, 409, "STALE");
      session.receipt = { seq: ++session.sequence, id: frameId, type: "receipt" };
      return {};
    }
    const maxPacket = action === "frame" ? 1_280_000 : 2048;
    requireValue(typeof packet === "string" && packet.length <= maxPacket && encryptedPattern.test(packet), 400, "BAD_REQUEST");
    throttle("event:" + access, 60, now);
    if (action === "frame") {
      requireValue(owner, 403, "ACCESS_DENIED");
      session.frame = { seq: ++session.sequence, id: frameId, type: "frame", packet };
      delete session.mark;
      delete session.receipt;
    } else if (action === "mark") {
      requireValue(!owner && session.frame?.id === frameId, 409, "STALE");
      session.mark = { seq: ++session.sequence, id: frameId, type: "mark", packet };
      delete session.receipt;
    } else {
      throw new RelayError(404, "BAD_REQUEST");
    }
    return {};
  }

  return { dispatch, expire };
}

async function readInput(request) {
  requireValue(request.headers["content-type"] === "application/json", 415, "BAD_REQUEST");
  requireValue(Number(request.headers["content-length"] ?? 0) <= limit, 413, "TOO_LARGE");
  const chunks = [];
  let size = 0;
  for await (const chunk of request) {
    size += chunk.length;
    requireValue(size <= limit, 413, "TOO_LARGE");
    chunks.push(chunk);
  }
  try { return JSON.parse(Buffer.concat(chunks).toString("utf8")); }
  catch { throw new RelayError(400, "BAD_REQUEST"); }
}

export function createHandler(relay = createGuideRelay(), lab = false) {
  const expires = setInterval(() => relay.expire(Date.now()), 15_000);
  expires.unref();
  const demo = lab ? readFileSync(new URL("./demo.html", import.meta.url)) : null;
  return async (request, response) => {
    response.setHeader("Cache-Control", "no-store");
    response.setHeader("X-Content-Type-Options", "nosniff");
    if (demo && request.method === "GET" && request.url === "/demo") {
      response.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
      response.end(demo);
      return;
    }
    try {
      const path = /^\/v1\/(create|join|poll|approve|close|invalidate|frame|mark|receipt)$/.exec(request.url);
      requireValue(request.method === "POST" && path, 404, "BAD_REQUEST");
      const result = relay.dispatch(path[1], await readInput(request), request.socket.remoteAddress);
      response.writeHead(200, { "Content-Type": "application/json" });
      response.end(JSON.stringify(result));
    } catch (error) {
      if (response.destroyed) return;
      response.writeHead(error instanceof RelayError ? error.status : 500, { "Content-Type": "application/json" });
      response.end(JSON.stringify({ error: error instanceof RelayError ? error.message : "SERVER_ERROR" }));
    }
  };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const { KV_GUIDE_HOST = "127.0.0.1", KV_GUIDE_PORT = "8789", KV_GUIDE_TLS_CERT, KV_GUIDE_TLS_KEY, KV_GUIDE_LAB } = process.env;
  if (Boolean(KV_GUIDE_TLS_CERT) !== Boolean(KV_GUIDE_TLS_KEY)) throw new Error("Provide both TLS certificate and key.");
  const handler = createHandler(createGuideRelay(), KV_GUIDE_LAB === "1");
  const server = KV_GUIDE_TLS_CERT
    ? createTlsServer({ cert: readFileSync(KV_GUIDE_TLS_CERT), key: readFileSync(KV_GUIDE_TLS_KEY) }, handler)
    : createServer(handler);
  server.requestTimeout = 15_000;
  server.headersTimeout = 10_000;
  server.listen(Number(KV_GUIDE_PORT), KV_GUIDE_HOST, () => {
    console.log("KV Guide listening on " + (KV_GUIDE_TLS_CERT ? "https://" : "http://") + KV_GUIDE_HOST + ":" + KV_GUIDE_PORT);
  });
}
