import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { Readable } from "node:stream";
import test from "node:test";
import vm from "node:vm";
import { createPassword, credentials, seal, unseal } from "../extension/guide-crypto.mjs";
import { createGuideRelay, createHandler } from "../server/relay.mjs";

test("two roles exchange an encrypted screenshot and marker after explicit approval", async () => {
  const relay = createGuideRelay();
  const password = createPassword();
  const hostKey = await credentials(password);
  const viewerKey = await credentials(password);
  const { id, token: owner } = relay.dispatch("create", { proof: hostKey.proof });
  assert.throws(() => relay.dispatch("join", { id, proof: "a".repeat(64), label: "Tech" }), /JOIN_FAILED/);
  const { token: staff } = relay.dispatch("join", { id, proof: viewerKey.proof, label: "Tech" });
  assert.deepEqual(relay.dispatch("poll", { id, token: owner }), { phase: "pending", label: "Tech", frameId: "" });
  assert.throws(() => relay.dispatch("approve", { id, token: staff }), /ACCESS_DENIED/);

  const frameId = randomUUID();
  const picture = { image: "data:image/jpeg;base64,YWJj" };
  const frameContext = [id, "frame", frameId].join("/");
  const packet = await seal(hostKey.key, frameContext, picture);
  assert.throws(() => relay.dispatch("frame", { id, token: owner, frameId, packet }), /STALE/);
  relay.dispatch("approve", { id, token: owner });
  assert.throws(() => relay.dispatch("frame", { id, token: staff, frameId, packet }), /ACCESS_DENIED/);
  relay.dispatch("frame", { id, token: owner, frameId, packet });
  const frame = relay.dispatch("poll", { id, token: staff }).event;
  assert.equal(frame.packet, packet);
  assert.deepEqual(await unseal(viewerKey.key, frameContext, frame.packet), picture);
  await assert.rejects(unseal(viewerKey.key, frameContext + "/different", frame.packet));
  assert.equal(relay.dispatch("poll", { id, token: staff, last: frame.seq }).event, undefined);

  const pointer = { x: .34, y: .65, text: "Bấm Khổ giấy" };
  const markContext = [id, "mark", frameId].join("/");
  const markPacket = await seal(viewerKey.key, markContext, pointer);
  relay.dispatch("mark", { id, token: staff, frameId, packet: markPacket });
  const mark = relay.dispatch("poll", { id, token: owner }).event;
  assert.deepEqual(await unseal(hostKey.key, markContext, mark.packet), pointer);
  relay.dispatch("receipt", { id, token: owner, frameId, markSeq: mark.seq });
  assert.equal(relay.dispatch("poll", { id, token: staff, last: frame.seq }).event.type, "receipt");

  relay.dispatch("invalidate", { id, token: owner, frameId });
  assert.throws(() => relay.dispatch("mark", { id, token: staff, frameId, packet: markPacket }), /STALE/);
  assert.equal(relay.dispatch("poll", { id, token: staff }).frameId, "");
  relay.dispatch("close", { id, token: owner });
  assert.throws(() => relay.dispatch("poll", { id, token: staff }), /CLOSED/);
});

test("idle participants and expired invitations close the session and attempts are bounded", () => {
  let now = 0;
  const relay = createGuideRelay({ clock: () => now });
  const proof = "1".repeat(64);
  const session = relay.dispatch("create", { proof });
  const helper = relay.dispatch("join", { id: session.id, proof, label: "Lab" });
  relay.dispatch("approve", session);
  now = 91_000;
  assert.throws(() => relay.dispatch("poll", helper), /CLOSED/);
  const invite = relay.dispatch("create", { proof });
  now += 301_000;
  assert.throws(() => relay.dispatch("join", { id: invite.id, proof, label: "Lab" }), /JOIN_FAILED/);
  for (let i = 0; i < 20; i++) {
    assert.throws(() => relay.dispatch("join", { id: invite.id, proof, label: "Lab" }, "other"), /JOIN_FAILED/);
  }
  assert.throws(() => relay.dispatch("join", { id: invite.id, proof, label: "Lab" }, "other"), /SLOW_DOWN/);
});

test("HTTP handler accepts JSON and uses no-store", async () => {
  const handler = createHandler();
  const req = Readable.from([Buffer.from(JSON.stringify({ proof: "2".repeat(64) }))]);
  Object.assign(req, { url: "/v1/create", method: "POST", headers: { "content-type": "application/json" }, socket: { remoteAddress: "127.0.0.1" } });
  const headers = new Map();
  const res = {
    setHeader(key, value) { headers.set(key, value); },
    writeHead(status, values) { this.status = status; for (const key in values) headers.set(key, values[key]); },
    end(value) { this.value = JSON.parse(value); }
  };
  await handler(req, res);
  assert.equal(res.status, 200);
  assert.match(res.value.id, /^[0-9]{6}$/);
  assert.equal(headers.get("Cache-Control"), "no-store");
});

test("capture rebinds before clearing and rejects crossing origins or changing documents mid-capture", async () => {
  const source = await readFile(new URL("../extension/guide-background.js", import.meta.url), "utf8");
  const guidePage = "chrome-extension://kv/guide.html";
  let listener;
  let revision = 0;
  let activeDocument = "document-a";
  let sharing = false;
  let focused = true;
  let duringCapture;
  const calls = [];
  const actualTab = { id: 10, windowId: 20, active: true, url: "https://lab.kiotviet.vn/manager" };
  function reload(documentId) {
    activeDocument = documentId;
    sharing = false;
    revision = 0;
  }
  const chrome = {
    runtime: { id: "kv", getURL: () => guidePage, onMessage: { addListener(fn) { listener = fn; } } },
    windows: { get: async () => ({ focused }) },
    scripting: { executeScript: async () => [{ documentId: activeDocument }] },
    tabs: {
      query: async () => [actualTab],
      get: async () => actualTab,
      sendMessage: async (id, message, options) => {
        assert.equal(id, 10);
        if (options.documentId !== activeDocument || (!sharing && message.action !== "start")) {
          throw new Error("Receiving end does not exist");
        }
        calls.push([message.action, activeDocument]);
        if (message.action === "start") {
          sharing = true;
          revision++;
        }
        return message.action === "inspect" ? { revision, url: actualTab.url, sharing } : true;
      },
      captureVisibleTab: async () => {
        duringCapture?.();
        duringCapture = undefined;
        return "data:image/jpeg;base64,YWJj";
      }
    }
  };
  vm.runInNewContext(source, { chrome, URL, crypto });
  const send = (action, fields) => new Promise(resolve => {
    const accepted = listener({ channel: "kv-guide-panel", action, ...fields }, { id: "kv", url: guidePage }, resolve);
    assert.equal(accepted, true);
  });
  const binding = (await send("bind", { windowId: 20 })).value;
  const original = (await send("capture", { binding })).value;
  assert.equal(original.revision, 1);

  reload("document-b");
  calls.length = 0;
  const rebound = (await send("capture", { binding })).value;
  assert.equal(rebound.documentId, "document-b");
  assert.equal(rebound.revision, original.revision);
  assert.deepEqual(calls.filter(([action]) => action === "clear"), [["clear", "document-b"]]);
  assert.equal((await send("mark", { binding: rebound.binding, fields: original })).value.marked, false);
  assert.ok(!calls.some(([action]) => action === "mark"));

  duringCapture = () => reload("document-c");
  assert.equal((await send("capture", { binding: rebound.binding })).ok, false);
  duringCapture = () => revision++;
  assert.equal((await send("capture", { binding })).ok, false);

  actualTab.url = "https://lab.kiotviet.vn/settings";
  const current = (await send("capture", { binding })).value;
  assert.equal(current.url, actualTab.url);
  assert.equal(current.documentId, "document-c");
  focused = false;
  assert.equal((await send("capture", { binding })).ok, false);
  assert.equal((await send("mark", { binding: current.binding, fields: current })).value.marked, true);

  actualTab.url = "https://another.kiotviet.vn/settings";
  assert.equal((await send("mark", { binding: current.binding, fields: current })).ok, false);
});

test("text-only updates preserve stable controls and invalidate moved controls or changed labels", async () => {
  const source = await readFile(new URL("../extension/guide-overlay.js", import.meta.url), "utf8");
  let listener;
  let mutations;
  let x = 10;
  const time = { nodeType: 1, closest: () => null };
  const timeText = { nodeType: 3, parentElement: time };
  const button = { nodeType: 1, closest: () => button, getBoundingClientRect: () => ({ x, y: 50, width: 80, height: 30 }) };
  const maskLayer = { children: [], className: "", style: {}, setAttribute() {}, set textContent(v) { if (v === "") this.children = []; }, append(el) { this.children.push(el); } };
  const makeElement = () => ({
    isConnected: false, style: {}, classList: { add() {}, remove() {} },
    setAttribute() {}, attachShadow: () => ({ append() {} }),
    contains: () => false, children: [],
    set textContent(v) { if (v === "") this.children = []; },
    append(el) { this.children.push(el); }
  });
  const sensitiveInput = { getBoundingClientRect: () => ({ left: 20, top: 30, width: 120, height: 28 }) };
  let clickHandler;
  const sentMessages = [];
  class MutationObserver {
    constructor(callback) { mutations = callback; }
    observe() {}
    takeRecords() { return []; }
  }
  const document = {
    documentElement: { append(element) { element.isConnected = true; } },
    createElement: () => makeElement(),
    querySelectorAll: selector => selector.includes("password") ? [sensitiveInput] : [button]
  };
  const context = {
    document, MutationObserver, Node: { ELEMENT_NODE: 1, TEXT_NODE: 3 }, innerWidth: 600, innerHeight: 400,
    location: { href: "https://lab.kiotviet.vn/manager", origin: "https://lab.kiotviet.vn" },
    chrome: {
      runtime: {
        id: "kv",
        onMessage: { addListener(fn) { listener = fn; } },
        sendMessage: async msg => { sentMessages.push(msg); }
      }
    },
    window: { addEventListener(type, fn) { if (type === "click") clickHandler = fn; } },
    setTimeout: () => 1, clearTimeout() {}
  };
  vm.runInNewContext(source, context);
  const send = (action, extra = {}) => {
    let value;
    listener({ channel: "kv-guide-overlay", action, scope: "scope-a", origin: context.location.origin, ...extra },
      { id: "kv" }, result => { value = result; });
    return value;
  };
  send("start");
  const initial = send("inspect").revision;
  mutations([{ type: "characterData", target: timeText }]);
  assert.equal(send("inspect").revision, initial);
  mutations([{ type: "childList", target: time, addedNodes: [timeText], removedNodes: [timeText] }]);
  assert.equal(send("inspect").revision, initial);
  send("start");
  assert.equal(send("inspect").revision, initial);
  x += 50;
  mutations([{ type: "characterData", target: timeText }]);
  assert.equal(send("inspect").revision, initial + 1);
  mutations([{ type: "characterData", target: { nodeType: 3, parentElement: button } }]);
  assert.equal(send("inspect").revision, initial + 2);

  assert.equal(send("mask"), true);
  assert.equal(send("inspect").revision, initial + 2);
  assert.equal(send("unmask"), true);
  assert.equal(send("mark", { x: 0.5, y: 0.5, text: "Click", revision: initial + 2, url: context.location.href }), true);
  clickHandler({ clientX: 300, clientY: 200 });
  assert.deepEqual(sentMessages, [{ channel: "kv-guide-step", scope: "scope-a" }]);
  assert.ok(maskLayer);
});
