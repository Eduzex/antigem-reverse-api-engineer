/* Reverse API Engineer - native AntiGem MCP plugin.
 * Captures real website traffic via CDP (Network domain), exports HAR 1.2,
 * and gives the model a grounded workflow to write a verified typed client.
 */
const MAX_REQUESTS = 600;
const MAX_BODY_CHARS = 160000;
const RUNS_KEY = "rae_runs_v1";
let active = null;
const runs = new Map();

function sleep(ms) { return new Promise(r => setTimeout(r, ms)); }
async function waitForTarget(tabId, timeoutMs) {
  const until = Date.now() + (timeoutMs || 10000);
  while (Date.now() < until) {
    try {
      const targets = await chrome.debugger.getTargets();
      if (targets.some(t => t.tabId === tabId)) return;
    } catch (_) {}
    await sleep(250);
  }
  throw new Error("WebView DevTools target not ready for tab " + tabId);
}
function shortId() {
  return "rae_" + Date.now().toString(36) + "_" + Math.random().toString(36).slice(2, 7);
}
function trunc(s, max) {
  if (typeof s !== "string") return "";
  const n = max || MAX_BODY_CHARS;
  return s.length > n ? s.slice(0, n) + "\n...[truncated " + s.length + " chars]" : s;
}
function entriesOf(cap) {
  return [...cap.byId.values()].sort((a, b) => a.timestamp - b.timestamp);
}
function attachListeners() {
  chrome.debugger.onEvent.addListener((source, method, params) => {
    if (!active || source.tabId !== active.tabId) return;
    const cap = active.capture;
    const id = params && params.requestId;
    if (!id) return;
    if (method === "Network.requestWillBeSent") {
      if (params.redirectResponse && cap.byId.has(id)) {
        const prev = cap.byId.get(id);
        prev.status = params.redirectResponse.status;
        prev.statusText = params.redirectResponse.statusText || "";
        prev.responseHeaders = params.redirectResponse.headers || {};
        prev.redirect = true;
      }
      if (!cap.byId.has(id)) {
        if (cap.byId.size >= MAX_REQUESTS) return;
        const req = params.request || {};
        cap.byId.set(id, {
          requestId: id,
          url: req.url || "",
          method: req.method || "GET",
          requestHeaders: req.headers || {},
          postData: req.postData ? trunc(req.postData) : "",
          type: params.type || "",
          timestamp: params.timestamp || Date.now() / 1000,
          status: 0,
          statusText: "",
          mimeType: "",
          responseHeaders: {},
          responseBody: "",
          bodyTruncated: false,
          error: ""
        });
      }
    } else if (method === "Network.responseReceived") {
      const e = cap.byId.get(id);
      if (e && params.response) {
        e.status = params.response.status;
        e.statusText = params.response.statusText || "";
        e.mimeType = params.response.mimeType || "";
        e.responseHeaders = params.response.headers || {};
        e.type = params.type || e.type;
        e.url = params.response.url || e.url;
      }
    } else if (method === "Network.loadingFinished") {
      const e = cap.byId.get(id);
      if (e && e.status) {
        const job = chrome.debugger.sendCommand({tabId: active.tabId}, "Network.getResponseBody", {requestId: id})
          .then(r => {
            if (e.responseBody) return;
            const body = r && typeof r.body === "string" ? r.body : "";
            e.responseBody = trunc(body);
            e.bodyTruncated = !!(r && r.base64Encoded) || body.length > MAX_BODY_CHARS;
          })
          .catch(() => {});
        if (!cap.jobs) cap.jobs = [];
        cap.jobs.push(job);
      }
    } else if (method === "Network.loadingFailed") {
      const e = cap.byId.get(id);
      if (e) e.error = params.errorText || "failed";
    }
  });
  chrome.debugger.onDetach.addListener((source, reason) => {
    if (active && source.tabId === active.tabId) finishCapture(reason || "detached");
  });
}
attachListeners();

function finishCapture(reason) {
  const cur = active;
  active = null;
  if (!cur) return;
  const cap = cur.capture;
  cap.stoppedAt = Date.now();
  cap.endReason = reason;
  runs.set(cap.id, cap);
  saveCapture(cap);
}
async function saveCapture(cap) {
  const summaries = [...runs.values()].map(c => ({
    id: c.id, url: c.url, goal: c.goal, startedAt: c.startedAt,
    stoppedAt: c.stoppedAt, count: c.byId.size, endReason: c.endReason
  })).slice(-30);
  try { await chrome.storage.local.set({[RUNS_KEY]: summaries}); } catch (_) {}
  const list = entriesOf(cap).slice(0, 250);
  try { await chrome.storage.local.set({["cap_" + cap.id]: JSON.stringify(list)}); } catch (_) {}
}
async function getCapture(runId) {
  if (runId) {
    if (runs.has(runId)) return runs.get(runId);
    let raw;
    try { raw = (await chrome.storage.local.get("cap_" + runId))["cap_" + runId]; } catch (_) {}
    if (raw) {
      const cap = {id: runId, url: "", goal: "", startedAt: 0, stoppedAt: 0, byId: new Map()};
      for (const e of JSON.parse(raw)) cap.byId.set(e.requestId, e);
      runs.set(runId, cap);
      return cap;
    }
    throw new Error("Unknown run_id: " + runId);
  }
  if (active) return active.capture;
  const ids = [...runs.keys()];
  if (ids.length) return runs.get(ids[ids.length - 1]);
  throw new Error("No capture found. Call rae_start first.");
}
async function flushBodies(cap) {
  if (cap.jobs && cap.jobs.length) {
    await Promise.race([Promise.allSettled(cap.jobs), sleep(1500)]);
    cap.jobs = [];
  }
}
function hdrArray(obj) {
  return Object.keys(obj || {}).map(k => ({name: k, value: String(obj[k])}));
}
function toHAR(cap) {
  const ms = (cap.stoppedAt || Date.now()) - cap.startedAt;
  return {
    log: {
      version: "1.2",
      creator: {name: "Reverse API Engineer (AntiGem)", version: "1.0.0"},
      pages: [{startedDateTime: new Date(cap.startedAt).toISOString(), id: "page_1", title: cap.url, pageTimings: {}}],
      entries: entriesOf(cap).map(e => ({
        startedDateTime: new Date(e.timestamp * 1000).toISOString(),
        time: 0,
        request: {
          method: e.method,
          url: e.url,
          httpVersion: "HTTP/1.1",
          headers: hdrArray(e.requestHeaders),
          queryString: [],
          cookies: [],
          headersSize: -1,
          bodySize: e.postData ? e.postData.length : 0,
          postData: e.postData ? {mimeType: (e.requestHeaders["Content-Type"] || e.requestHeaders["content-type"] || ""), text: e.postData} : undefined
        },
        response: {
          status: e.status || 0,
          statusText: e.statusText || "",
          httpVersion: "HTTP/1.1",
          headers: hdrArray(e.responseHeaders),
          cookies: [],
          content: {size: e.responseBody ? e.responseBody.length : 0, mimeType: e.mimeType || "", text: e.responseBody || undefined},
          redirectURL: e.responseHeaders.location || e.responseHeaders.Location || "",
          headersSize: -1,
          bodySize: e.responseBody ? e.responseBody.length : 0
        },
        cache: {},
        timings: {send: 0, wait: ms > 0 ? ms : 0, receive: 0}
      }))
    }
  };
}
function cleanRequest(e, includeBodies) {
  const out = {
    requestId: e.requestId, method: e.method, url: e.url, status: e.status,
    statusText: e.statusText, type: e.type, mimeType: e.mimeType,
    requestHeaders: e.requestHeaders, responseHeaders: e.responseHeaders,
    hasPostData: !!e.postData, postDataLength: e.postData ? e.postData.length : 0,
    hasResponseBody: !!e.responseBody, responseBodyLength: e.responseBody ? e.responseBody.length : 0,
    bodyTruncated: e.bodyTruncated, error: e.error, redirect: !!e.redirect
  };
  if (includeBodies) {
    out.postData = e.postData;
    out.responseBody = e.responseBody;
  }
  return out;
}
async function handle(message) {
  const tool = message.tool;
  const args = message.args || {};
  if (tool === "rae_start") {
    if (active) {
      return {run_id: active.capture.id, tab_id: active.tabId, status: "already_capturing",
        hint: "Perform the goal in this tab, then call rae_stop and rae_export."};
    }
    let tabId = args.tab_id;
    if (!tabId) {
      if (args.url) {
        const t = await chrome.tabs.create({url: args.url, active: true});
        tabId = t.id;
      } else {
        const q = await chrome.tabs.query({active: true});
        tabId = q[0] && q[0].id;
      }
    }
    if (!tabId) throw new Error("No tab available. Pass url or tab_id.");
    const tab = await chrome.tabs.get(tabId);
    const cap = {id: shortId(), url: args.url || tab.url || "", goal: args.goal || "",
      startedAt: Date.now(), stoppedAt: null, endReason: "", byId: new Map()};
    active = {tabId, capture: cap};
    try {
      await waitForTarget(tabId, 12000);
      let lastErr;
      for (let i = 0; i < 4; i++) {
        try {
          await chrome.debugger.attach({tabId}, "1.3");
          await chrome.debugger.sendCommand({tabId}, "Network.enable");
          lastErr = null;
          break;
        } catch (e) {
          lastErr = e;
          await sleep(400);
        }
      }
      if (lastErr) throw lastErr;
    } catch (err) {
      active = null;
      throw new Error("Debugger attach failed: " + err.message + ". Wait for the tab to finish opening, or retry on a normal http(s) page.");
    }
    if (args.reload !== false) {
      try { await chrome.tabs.reload(tabId); } catch (_) {}
    }
    return {run_id: cap.id, tab_id: tabId, url: cap.url, status: "capturing",
      hint: "Now perform the goal in this tab (browser tools or trusted taps). Then call rae_stop, rae_requests and rae_export."};
  }
  if (tool === "rae_status") {
    let stored = [];
    try { stored = (await chrome.storage.local.get(RUNS_KEY))[RUNS_KEY] || []; } catch (_) {}
    for (const c of runs.values()) {
      if (!stored.some(s => s.id === c.id)) {
        stored.push({id: c.id, url: c.url, goal: c.goal, startedAt: c.startedAt,
          stoppedAt: c.stoppedAt, count: c.byId.size, endReason: c.endReason});
      }
    }
    return {active: active ? {run_id: active.capture.id, tab_id: active.tabId, url: active.capture.url,
      goal: active.capture.goal, requests: active.capture.byId.size} : null, runs: stored};
  }
  if (tool === "rae_stop") {
    if (active && (!args.run_id || args.run_id === active.capture.id)) {
      const id = active.capture.id;
      const tabId = active.tabId;
      const count = active.capture.byId.size;
      await flushBodies(active.capture);
      try { await chrome.debugger.detach({tabId}); } catch (_) {}
      finishCapture("stopped");
      return {run_id: id, status: "stopped", requests: count};
    }
    const cap = await getCapture(args.run_id);
    return {run_id: cap.id, status: "already_stopped", requests: cap.byId.size};
  }
  if (tool === "rae_requests") {
    const cap = await getCapture(args.run_id);
    if (active && active.capture.id === cap.id) await flushBodies(cap);
    const flt = (args.filter || "").toLowerCase();
    const method = (args.method || "").toUpperCase();
    const limit = Math.min(Math.max(Number(args.limit) || 60, 1), 300);
    const all = entriesOf(cap).filter(e =>
      (!flt || e.url.toLowerCase().includes(flt)) && (!method || e.method === method));
    return {run_id: cap.id, total: all.length, returned: Math.min(limit, all.length),
      active: !!(active && active.capture.id === cap.id),
      requests: all.slice(0, limit).map(e => cleanRequest(e, !!args.include_bodies))};
  }
  if (tool === "rae_request") {
    const cap = await getCapture(args.run_id);
    const e = cap.byId.get(String(args.request_id));
    if (!e) throw new Error("Unknown request_id");
    return cleanRequest(e, true);
  }
  if (tool === "rae_export") {
    const cap = await getCapture(args.run_id);
    if (active && active.capture.id === cap.id) await flushBodies(cap);
    const har = toHAR(cap);
    const json = JSON.stringify(har, null, 2);
    let path;
    if (args.path) {
      const r = await chrome.antigem.writeFile({path: args.path, data: json});
      path = r.path;
    }
    const out = {run_id: cap.id, format: "HAR 1.2", entries: har.log.entries.length,
      characters: json.length, path: path || null};
    if (args.return_data !== false) out.har = json.length <= 400000 ? har : trunc(json, 400000);
    return out;
  }
  if (tool === "rae_clear") {
    if (args.run_id) {
      runs.delete(args.run_id);
      try { await chrome.storage.local.remove(["cap_" + args.run_id]); } catch (_) {}
      let stored = [];
      try { stored = (await chrome.storage.local.get(RUNS_KEY))[RUNS_KEY] || []; } catch (_) {}
      await chrome.storage.local.set({[RUNS_KEY]: stored.filter(s => s.id !== args.run_id)});
      return {cleared: [args.run_id]};
    }
    const ids = [...runs.keys()];
    runs.clear();
    try { await chrome.storage.local.remove([RUNS_KEY, ...ids.map(id => "cap_" + id)]); } catch (_) {}
    return {cleared: ids.length ? "all" : "none"};
  }
  throw new Error("Unknown tool: " + tool);
}
chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (!message || message.type !== "mcp_tool_call") return;
  handle(message).then(sendResponse, err => sendResponse({
    isError: true, content: [{type: "text", text: err && err.message ? err.message : String(err)}]
  }));
  return true;
});
