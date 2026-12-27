/* PhishinGAN service worker: loads the bundled model, scans, badges, notifies. */

// Chrome loads this file as a service worker, so pull in the scoring engine.
// Firefox loads both files from manifest background.scripts, where
// importScripts is not available.
if (typeof importScripts === "function") {
  importScripts("lib/phishingan.js");
}

// storage.session is Chrome-only on older browsers; fall back to local.
const sessionStore = (() => {
  try {
    return chrome.storage.session || chrome.storage.local;
  } catch (error) {
    return chrome.storage.local;
  }
})();

const resultKey = (tabId) => `pg_result_${tabId}`;
const notified = new Set();
const MAX_NOTIFIED = 200;
const ALLOWED_SETTING_KEYS = new Set(["autoScan", "notifications"]);
let modelPromise = null;

function isExtensionPage(sender) {
  if (!sender || sender.id !== chrome.runtime.id) return false;
  const base = chrome.runtime.getURL("");
  if (sender.url && sender.url.startsWith(base)) return true;
  // Some browsers omit sender.url on popup messages when no tab is attached.
  return !sender.tab;
}

function trackNotified(url) {
  if (notified.size >= MAX_NOTIFIED) {
    const first = notified.values().next().value;
    if (first !== undefined) notified.delete(first);
  }
  notified.add(url);
}

async function ensureModel() {
  if (!modelPromise) {
    modelPromise = fetch(chrome.runtime.getURL("model/model.json"))
      .then((response) => {
        if (!response.ok) throw new Error("could not load the bundled model");
        return response.json();
      })
      .then((data) => {
        PhishinGAN.setModel(data);
        return data;
      })
      .catch((error) => {
        modelPromise = null;
        throw error;
      });
  }
  return modelPromise;
}

async function getSettings() {
  return chrome.storage.local.get({
    autoScan: true,
    notifications: true,
    dashboardSync: false,
    dashboardUrl: "http://localhost:8000",
    dashboardToken: "",
    allowedDashboardHosts: [],
  });
}

function isAllowedDashboardUrl(rawUrl, settings) {
  try {
    const parsed = new URL(String(rawUrl || ""));
    const host = parsed.hostname.toLowerCase();
    // Local loopback allowed for local dashboard companion.
    if (
      (parsed.protocol === "http:" || parsed.protocol === "https:") &&
      (host === "localhost" || host === "127.0.0.1")
    ) {
      return true;
    }
    // External hosts MUST be HTTPS AND explicitly listed in allowedDashboardHosts.
    if (parsed.protocol === "https:") {
      const allowlist = Array.isArray(settings && settings.allowedDashboardHosts)
        ? settings.allowedDashboardHosts.map((h) => String(h).toLowerCase())
        : [];
      return allowlist.includes(host);
    }
    return false;
  } catch {
    return false;
  }
}

async function syncAlertToDashboard(result, settings) {
  if (!settings.dashboardSync || !settings.dashboardUrl) return;
  if (!isAllowedDashboardUrl(settings.dashboardUrl, settings)) return;
  if (result.verdict === "legitimate") return;
  try {
    const headers = { "Content-Type": "application/json" };
    if (settings.dashboardToken) {
      headers.Authorization = `Bearer ${settings.dashboardToken}`;
    }
    await fetch(`${settings.dashboardUrl.replace(/\/$/, "")}/api/alerts`, {
      method: "POST",
      headers,
      body: JSON.stringify({
        title: String(result.title || "Suspicious page detected").slice(0, 160),
        url: String(result.url || "").slice(0, 500),
        sender: "Browser Extension",
        verdict: result.verdict,
        risk_score: result.risk_score || 0,
        reasons: (result.reasons || []).slice(0, 5),
        source: "extension",
        text_preview: "",
      }),
    });
  } catch {
    // Dashboard server may be offline; never block local extension scanning.
  }
}

async function updateBadge(tabId, result) {
  const text =
    result.verdict === "phishing" ? "!" : result.verdict === "suspicious" ? "?" : "";
  const color =
    result.verdict === "phishing"
      ? "#ff5d6c"
      : result.verdict === "suspicious"
        ? "#ffb020"
        : "#3dd68c";
  await chrome.action.setBadgeBackgroundColor({ tabId, color });
  await chrome.action.setBadgeText({ tabId, text });
}

const DEFAULT_STATS = {
  totalScans: 0,
  threatsDetected: 0,
  suspiciousCount: 0,
  emailScans: 0,
  urlScans: 0,
};

async function recordLocalTelemetry(result) {
  try {
    const store = await chrome.storage.local.get({
      pg_stats: { ...DEFAULT_STATS },
      pg_history: [],
    });
    const stats = { ...DEFAULT_STATS, ...(store.pg_stats || {}) };
    stats.totalScans += 1;
    if (result.verdict === "phishing") stats.threatsDetected += 1;
    else if (result.verdict === "suspicious") stats.suspiciousCount += 1;
    if (result.mode === "email") stats.emailScans += 1;
    else stats.urlScans += 1;

    const history = Array.isArray(store.pg_history) ? store.pg_history : [];
    // Privacy-first: store metadata only; NEVER store email bodies or passwords.
    history.unshift({
      id: `det_${Date.now()}_${Math.floor(Math.random() * 1000)}`,
      timestamp: result.scannedAt || Date.now(),
      host: String(result.hostname || "").slice(0, 120),
      url: typeof PhishinGAN.defang === "function" ? PhishinGAN.defang(String(result.url || "").slice(0, 220)) : String(result.url || "").slice(0, 220),
      verdict: result.verdict,
      risk_score: result.risk_score || 0,
      mode: result.mode || "page",
      reasons: (result.reasons || []).slice(0, 4).map((r) => String(r.label || "")),
    });

    await chrome.storage.local.set({
      pg_stats: stats,
      pg_history: history.slice(0, 50),
    });
  } catch {
    // Non-fatal: never block real-time scanning if storage quota is reached.
  }
}

async function handleScan(payload, tabId) {
  if (!payload || typeof payload !== "object") {
    throw new Error("Invalid scan payload");
  }
  await ensureModel();
  const result = PhishinGAN.scanPage(payload);
  result.scannedAt = Date.now();
  result.url = String(payload.url || "");
  result.title = String(payload.title || "");
  await recordLocalTelemetry(result);

  if (tabId != null) {
    await sessionStore.set({ [resultKey(tabId)]: result });
    await updateBadge(tabId, result);

    const settings = await getSettings();
    syncAlertToDashboard(result, settings);
    if (
      settings.notifications &&
      result.verdict === "phishing" &&
      payload.url &&
      !notified.has(payload.url)
    ) {
      trackNotified(payload.url);
      chrome.notifications.create(`pg_${Date.now()}`, {
        type: "basic",
        iconUrl: "icons/icon128.png",
        title: "PhishinGAN: likely phishing",
        message: `This page looks dangerous (risk ${result.risk_score}/100). Do not enter credentials.`,
        priority: 2,
      });
    }
  }
  return result;
}

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (!message || typeof message.type !== "string") return false;

  if (message.type === "SCAN_PAGE") {
    if (!sender || sender.id !== chrome.runtime.id) {
      sendResponse({ error: "Unauthorized sender" });
      return true;
    }
    const tabId = sender.tab ? sender.tab.id : message.tabId;
    handleScan(message.payload, tabId)
      .then(sendResponse)
      .catch((error) => sendResponse({ error: String(error) }));
    return true;
  }

  // All settings, dashboard, history, and feedback messages require a trusted extension page.
  if (!isExtensionPage(sender)) {
    sendResponse({ ok: false, error: "Forbidden: extension page required" });
    return true;
  }

  if (message.type === "GET_RESULT") {
    sessionStore
      .get(resultKey(message.tabId))
      .then((data) => sendResponse(data[resultKey(message.tabId)] || null));
    return true;
  }

  if (message.type === "GET_SETTINGS") {
    getSettings().then(sendResponse);
    return true;
  }

  if (message.type === "SET_SETTING") {
    if (!ALLOWED_SETTING_KEYS.has(message.key)) {
      sendResponse({ ok: false, error: "Disallowed setting key" });
      return true;
    }
    chrome.storage.local
      .set({ [message.key]: Boolean(message.value) })
      .then(() => sendResponse({ ok: true }));
    return true;
  }

  if (message.type === "CLEAR_RESULT") {
    sessionStore.remove(resultKey(message.tabId)).then(() => sendResponse({ ok: true }));
    return true;
  }

  if (message.type === "GET_DASHBOARD_DATA") {
    chrome.storage.local
      .get({
        pg_stats: { ...DEFAULT_STATS },
        pg_history: [],
        pg_feedback: [],
      })
      .then((data) => sendResponse(data));
    return true;
  }

  if (message.type === "SUBMIT_FEEDBACK") {
    const allowedTypes = new Set([
      "false_positive_phishing",
      "false_positive_suspicious",
      "false_negative",
    ]);
    const entry = message.payload || {};
    if (!allowedTypes.has(entry.feedbackType)) {
      sendResponse({ ok: false, error: "Invalid feedback type" });
      return true;
    }
    chrome.storage.local.get({ pg_feedback: [] }).then((store) => {
      const list = Array.isArray(store.pg_feedback) ? store.pg_feedback : [];
      // Privacy-first review queue: stored locally; NEVER auto-whitelists.
      list.unshift({
        id: `fb_${Date.now()}`,
        timestamp: Date.now(),
        feedbackType: entry.feedbackType,
        host: String(entry.host || "").slice(0, 120),
        verdict: String(entry.verdict || "").slice(0, 24),
        risk_score: Number(entry.risk_score || 0),
        note: String(entry.note || "").slice(0, 300),
        status: "pending_review",
      });
      chrome.storage.local
        .set({ pg_feedback: list.slice(0, 100) })
        .then(() => sendResponse({ ok: true, count: Math.min(100, list.length) }));
    });
    return true;
  }

  if (message.type === "CLEAR_HISTORY") {
    chrome.storage.local
      .set({ pg_stats: { ...DEFAULT_STATS }, pg_history: [] })
      .then(() => sendResponse({ ok: true }));
    return true;
  }

  if (message.type === "CLEAR_FEEDBACK") {
    chrome.storage.local.set({ pg_feedback: [] }).then(() => sendResponse({ ok: true }));
    return true;
  }

  return false;
});

chrome.tabs.onRemoved.addListener((tabId) => {
  sessionStore.remove(resultKey(tabId));
});

chrome.runtime.onInstalled.addListener(() => {
  chrome.storage.local.get({ autoScan: true, notifications: true }).then((settings) => {
    chrome.storage.local.set(settings);
  });
});
