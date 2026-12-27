/* PhishinGAN 6.0 local security dashboard controller. */
(function () {
  const PAGE_SIZE = 25;
  const dateFmt = new Intl.DateTimeFormat(undefined, {
    year: "numeric",
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
  const esc = (v) =>
    String(v == null ? "" : v)
      .replaceAll("&", "&amp;")
      .replaceAll("<", "&lt;")
      .replaceAll(">", "&gt;")
      .replaceAll('"', "&quot;")
      .replaceAll("'", "&#39;");

  let cachedHistory = [];
  let currentPage = 0;

  function fmtTime(ts) {
    const d = new Date(ts);
    return Number.isNaN(d.getTime()) ? "unknown" : dateFmt.format(d);
  }

  function badge(verdict) {
    const cls =
      verdict === "phishing"
        ? "b-phishing"
        : verdict === "suspicious"
          ? "b-suspicious"
          : "b-legitimate";
    return `<span class="badge ${cls}">${esc(verdict)}</span>`;
  }

  function renderHistory() {
    const filterEl = document.getElementById("filter-verdict");
    const searchEl = document.getElementById("search-history");
    const filter = filterEl ? filterEl.value : "all";
    const query = searchEl ? searchEl.value.trim().toLowerCase() : "";

    const filtered = cachedHistory.filter((item) => {
      if (filter !== "all" && item.verdict !== filter) return false;
      if (!query) return true;
      const hay = `${item.host || ""} ${item.url || ""} ${item.mode || ""} ${(item.reasons || []).join(" ")}`.toLowerCase();
      return hay.includes(query);
    });

    const wrap = document.getElementById("history-wrap");
    const pager = document.getElementById("history-pager");
    if (!filtered.length) {
      wrap.innerHTML = `<div class="empty">${cachedHistory.length ? "No detections match your filter." : "No local detections recorded yet."}</div>`;
      if (pager) pager.hidden = true;
      return;
    }

    const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
    if (currentPage >= totalPages) currentPage = totalPages - 1;
    if (currentPage < 0) currentPage = 0;
    const start = currentPage * PAGE_SIZE;
    const pageRows = filtered.slice(start, start + PAGE_SIZE);

    wrap.innerHTML = `<table>
      <thead><tr><th>Time</th><th>Verdict</th><th>Risk</th><th>Mode</th><th>Host / URL</th><th>Reasons</th></tr></thead>
      <tbody>${pageRows
        .map(
          (r) => `<tr>
            <td class="muted">${esc(fmtTime(r.timestamp))}</td>
            <td>${badge(r.verdict)}</td>
            <td>${esc(r.risk_score)}/100</td>
            <td>${esc(r.mode)}</td>
            <td><code>${esc(r.host || r.url)}</code></td>
            <td class="muted">${esc((r.reasons || []).join("; ") || "None")}</td>
          </tr>`
        )
        .join("")}</tbody></table>`;

    if (pager) {
      pager.hidden = totalPages <= 1 && filtered.length <= PAGE_SIZE;
      document.getElementById("pager-info").textContent =
        `Showing ${start + 1}–${start + pageRows.length} of ${filtered.length} (page ${currentPage + 1}/${totalPages})`;
      document.getElementById("page-prev").disabled = currentPage === 0;
      document.getElementById("page-next").disabled = currentPage >= totalPages - 1;
    }
  }

  function renderFeedback(list) {
    const wrap = document.getElementById("feedback-wrap");
    if (!list.length) {
      wrap.innerHTML = `<div class="empty">No local feedback reports submitted yet.</div>`;
      return;
    }
    wrap.innerHTML = `<table>
      <thead><tr><th>Time</th><th>Type</th><th>Host</th><th>Verdict</th><th>Status</th></tr></thead>
      <tbody>${list
        .slice(0, 50)
        .map(
          (f) => `<tr>
            <td class="muted">${esc(fmtTime(f.timestamp))}</td>
            <td>${esc(f.feedbackType)}</td>
            <td><code>${esc(f.host || "unknown")}</code></td>
            <td>${badge(f.verdict || "unknown")}</td>
            <td class="muted">${esc(f.status)}</td>
          </tr>`
        )
        .join("")}</tbody></table>`;
  }

  function load() {
    // Single direct chrome.storage.local read avoids two SW IPC wake-up round trips.
    chrome.storage.local.get(
      {
        pg_stats: {},
        pg_history: [],
        pg_feedback: [],
        autoScan: true,
        notifications: true,
      },
      (data) => {
        const s = (data && data.pg_stats) || {};
        document.getElementById("stat-total").textContent = s.totalScans || 0;
        document.getElementById("stat-threats").textContent = s.threatsDetected || 0;
        document.getElementById("stat-suspicious").textContent = s.suspiciousCount || 0;
        document.getElementById("stat-emails").textContent = s.emailScans || 0;
        document.getElementById("stat-urls").textContent = s.urlScans || 0;
        cachedHistory = Array.isArray(data && data.pg_history) ? data.pg_history : [];
        renderHistory();
        renderFeedback(Array.isArray(data && data.pg_feedback) ? data.pg_feedback : []);
        document.getElementById("opt-autoscan").checked = Boolean(data && data.autoScan);
        document.getElementById("opt-notifications").checked = Boolean(data && data.notifications);
      }
    );
  }

  document.getElementById("filter-verdict").addEventListener("change", () => {
    currentPage = 0;
    renderHistory();
  });
  const searchInput = document.getElementById("search-history");
  if (searchInput) {
    searchInput.addEventListener("input", () => {
      currentPage = 0;
      renderHistory();
    });
  }
  const prevBtn = document.getElementById("page-prev");
  const nextBtn = document.getElementById("page-next");
  if (prevBtn) {
    prevBtn.addEventListener("click", () => {
      if (currentPage > 0) {
        currentPage -= 1;
        renderHistory();
      }
    });
  }
  if (nextBtn) {
    nextBtn.addEventListener("click", () => {
      currentPage += 1;
      renderHistory();
    });
  }
  document.getElementById("clear-history").addEventListener("click", () => {
    chrome.runtime.sendMessage({ type: "CLEAR_HISTORY" }, () => {
      currentPage = 0;
      load();
    });
  });
  document.getElementById("clear-feedback").addEventListener("click", () => {
    chrome.runtime.sendMessage({ type: "CLEAR_FEEDBACK" }, load);
  });
  document.getElementById("opt-autoscan").addEventListener("change", (e) => {
    chrome.runtime.sendMessage({ type: "SET_SETTING", key: "autoScan", value: e.target.checked });
  });
  document.getElementById("opt-notifications").addEventListener("change", (e) => {
    chrome.runtime.sendMessage({ type: "SET_SETTING", key: "notifications", value: e.target.checked });
  });

  load();
})();
