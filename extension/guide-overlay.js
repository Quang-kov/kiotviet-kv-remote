(() => {
  "use strict";
  if (globalThis.kvGuideOverlay) return;
  globalThis.kvGuideOverlay = true;

  const host = document.createElement("div");
  host.style.cssText = "position:fixed; inset:0; z-index:2147483647; pointer-events:none;";
  const root = host.attachShadow({ mode: "closed" });
  const style = document.createElement("style");
  style.textContent = [
    ":host{all:initial;} .marker{position:fixed;display:none;box-sizing:border-box;width:46px;height:46px;",
    "transform:translate(-50%,-50%);border:4px solid #ffb341;border-radius:50%;box-shadow:0 0 0 2px #13343b;",
    "pointer-events:none;} .marker.visible{display:block;} .note{position:fixed;display:none;max-width:280px;",
    "padding:8px 10px;border-radius:8px;background:#13343b;color:white;overflow-wrap:anywhere;",
    "font:14px/1.4 'Segoe UI',sans-serif;} .note.visible{display:block;}",
    ".mask-layer{position:fixed;inset:0;pointer-events:none;}",
    ".mask-box{position:fixed;border-radius:4px;background:#13343b;}"
  ].join("");
  const maskLayer = document.createElement("div");
  maskLayer.className = "mask-layer";
  maskLayer.setAttribute("aria-hidden", "true");
  const marker = document.createElement("div");
  marker.className = "marker";
  marker.setAttribute("aria-hidden", "true");
  const note = document.createElement("div");
  note.className = "note";
  note.setAttribute("role", "status");
  root.append(style, maskLayer, marker, note);

  let revision = 0;
  let sharing = false;
  let scope;
  let clearTimer;
  let controlLayout;
  let textChanged = false;
  let activeMarker;
  const controlSelector = "a[href], button, input, select, textarea, label, summary, [role=button], [role=link], [role=menuitem], [role=tab]";
  const sensitiveSelector = 'input[type="password"], input[autocomplete*="password"], input[autocomplete="one-time-code"], input[autocomplete="cc-number"], input[autocomplete="cc-csc"], [data-sensitive]';
  const changes = new MutationObserver(checkMutations);
  const shifts = typeof PerformanceObserver !== "undefined" && PerformanceObserver.supportedEntryTypes?.includes("layout-shift")
    ? new PerformanceObserver(list => checkShifts(list.getEntries()))
    : null;

  function clear() {
    clearTimeout(clearTimer);
    activeMarker = undefined;
    marker.classList.remove("visible");
    note.classList.remove("visible");
    note.textContent = "";
  }

  function unmask() {
    maskLayer.textContent = "";
  }

  function mask() {
    unmask();
    for (const element of document.querySelectorAll(sensitiveSelector)) {
      const { left, top, width, height } = element.getBoundingClientRect();
      if (width <= 0 || height <= 0 || left + width <= 0 || top + height <= 0 || left >= innerWidth || top >= innerHeight) continue;
      const box = document.createElement("div");
      box.className = "mask-box";
      box.style.left = left + "px";
      box.style.top = top + "px";
      box.style.width = width + "px";
      box.style.height = height + "px";
      maskLayer.append(box);
    }
  }

  function changed() {
    revision++;
    controlLayout = undefined;
    textChanged = false;
    clear();
  }

  function checkMutations(records) {
    for (const record of records) {
      if (host.contains(record.target)) continue;
      const onlyText = record.type === "characterData" || (record.type === "childList" &&
        [...record.addedNodes, ...record.removedNodes].every(node => node.nodeType === Node.TEXT_NODE));
      const element = record.target.nodeType === Node.ELEMENT_NODE ? record.target : record.target.parentElement;
      if (!onlyText || element?.closest(controlSelector)) {
        changed();
        return;
      }
      textChanged = true;
    }
  }

  function checkShifts(entries) {
    if (entries.some(entry => !entry.sources?.length ||
        entry.sources.some(source => !source.node || (source.node !== host && !root.contains(source.node))))) changed();
  }

  function visibleControls() {
    const boxes = new Map();
    for (const element of document.querySelectorAll(controlSelector)) {
      const { x, y, width, height } = element.getBoundingClientRect();
      if (width > 0 && height > 0 && x + width > 0 && y + height > 0 && x < innerWidth && y < innerHeight) {
        boxes.set(element, [x, y, width, height].map(Math.round).join(","));
      }
    }
    return boxes;
  }

  function inspectLayout() {
    checkMutations(changes.takeRecords());
    if (shifts) checkShifts(shifts.takeRecords());
    if (!controlLayout || textChanged) {
      const boxes = visibleControls();
      if (controlLayout && (boxes.size !== controlLayout.size ||
          [...boxes].some(([element, box]) => controlLayout.get(element) !== box))) changed();
      controlLayout = boxes;
      textChanged = false;
    }
  }

  function mark(fields) {
    inspectLayout();
    if (!sharing || !host.isConnected || fields.revision !== revision || fields.url !== location.href) return false;
    const { x, y, text } = fields;
    if (!Number.isFinite(x) || !Number.isFinite(y) || x < 0 || x > 1 || y < 0 || y > 1 ||
        typeof text !== "string" || text.length > 180) return false;
    clear();
    const left = x * innerWidth;
    const top = y * innerHeight;
    activeMarker = { left, top };
    marker.style.left = left + "px";
    marker.style.top = top + "px";
    marker.classList.add("visible");
    if (text) {
      note.textContent = text;
      note.classList.add("visible");
      note.style.left = Math.max(8, Math.min(left + 25, innerWidth - note.offsetWidth - 8)) + "px";
      note.style.top = Math.max(8, Math.min(top + 24, innerHeight - note.offsetHeight - 8)) + "px";
    }
    clearTimer = setTimeout(clear, 20_000);
    return true;
  }

  function onPageClick(event) {
    if (!sharing || !activeMarker || !Number.isFinite(event.clientX) || !Number.isFinite(event.clientY)) return;
    if (Math.hypot(event.clientX - activeMarker.left, event.clientY - activeMarker.top) > 42) return;
    const currentScope = scope;
    clear();
    try {
      chrome.runtime.sendMessage?.({ channel: "kv-guide-step", scope: currentScope })?.catch?.(() => {});
    } catch {}
  }

  function listen(add) {
    const method = add ? "addEventListener" : "removeEventListener";
    window[method]("click", onPageClick, true);
    window[method]("scroll", changed, true);
    window[method]("change", changed, true);
    window[method]("input", changed, true);
    window[method]("resize", changed);
    window[method]("popstate", changed);
    window[method]("hashchange", changed);
    window[method]("pageshow", changed);
    window.visualViewport?.[method]("resize", changed);
  }

  chrome.runtime.onMessage.addListener((message, sender, reply) => {
    if (sender.id !== chrome.runtime.id || message?.channel !== "kv-guide-overlay") return;
    if (message.action !== "start" && message.scope !== scope) {
      reply(false);
      return;
    }
    switch (message.action) {
      case "start":
        if (message.origin !== location.origin) {
          reply(false);
          break;
        }
        if (sharing && scope === message.scope && host.isConnected) {
          reply(true);
          break;
        }
        if (!sharing) {
          listen(true);
          shifts?.observe({ type: "layout-shift" });
        }
        scope = message.scope;
        sharing = true;
        if (!host.isConnected) document.documentElement.append(host);
        changes.observe(document.documentElement, {
          subtree: true, childList: true, characterData: true, attributes: true,
          attributeFilter: ["hidden", "aria-expanded", "open"]
        });
        changed();
        reply(true);
        break;
      case "inspect":
        inspectLayout();
        reply({ revision, url: location.href, sharing });
        break;
      case "mark": reply(mark(message)); break;
      case "mask": mask(); reply(true); break;
      case "unmask": unmask(); reply(true); break;
      case "clear": clear(); reply(true); break;
      case "stop":
        if (sharing) listen(false);
        sharing = false;
        scope = undefined;
        changes.disconnect();
        shifts?.disconnect();
        unmask();
        changed();
        host.remove();
        reply(true);
        break;
    }
  });
})();
