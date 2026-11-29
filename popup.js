(() => {
  "use strict";

  const DEFAULTS = {
    originalAudio: true,
    speedEnabled: true,
    startHidden: false,
    showTitle: true,
    paragraphStyle: true,
    showTimestamps: false,
    showUrl: false,
    allowedSites: ["youtube.com"]
  };

  const els = {
    currentHost: document.getElementById("currentHost"),
    toggleSiteBtn: document.getElementById("toggleSiteBtn"),
    infoBtn: document.getElementById("infoBtn"),
    shortcutsPanel: document.getElementById("shortcutsPanel"),
    originalAudio: document.getElementById("originalAudio"),
    speedEnabled: document.getElementById("speedEnabled"),
    startHidden: document.getElementById("startHidden"),
    showTitle: document.getElementById("showTitle"),
    paragraphStyle: document.getElementById("paragraphStyle"),
    showTimestamps: document.getElementById("showTimestamps"),
    showUrl: document.getElementById("showUrl"),
    trackSelect: document.getElementById("trackSelect"),
    preview: document.getElementById("preview"),
    copyBtn: document.getElementById("copyBtn"),
    downloadBtn: document.getElementById("downloadBtn"),
    status: document.getElementById("status")
  };

  let activeTabId = null;
  let currentDomain = null;
  let allowedSites = ["youtube.com"];
  let videoMeta = null;
  let rawItems = [];

  function normalizeDomain(hostname) {
    return hostname.toLowerCase().replace(/^www\./, "");
  }

  function isDomainAllowed(domain) {
    if (!domain) return false;
    return allowedSites.some((r) => {
      const rule = r.trim().toLowerCase();
      return domain === rule || domain.endsWith("." + rule);
    });
  }

  function renderSiteButton() {
    if (!currentDomain) {
      els.currentHost.textContent = "Page interne";
      els.toggleSiteBtn.textContent = "Indisponible";
      els.toggleSiteBtn.disabled = true;
      els.toggleSiteBtn.classList.remove("active");
      return;
    }
    const optedIn = isDomainAllowed(currentDomain);
    els.currentHost.textContent = currentDomain;
    els.toggleSiteBtn.disabled = false;
    els.toggleSiteBtn.textContent = optedIn ? "Activé" : "Activer";
    els.toggleSiteBtn.classList.toggle("active", optedIn);
  }

  function formatTime(ms) {
    const totalSec = Math.floor(ms / 1000);
    const h = Math.floor(totalSec / 3600);
    const m = Math.floor((totalSec % 3600) / 60);
    const s = totalSec % 60;
    const pad = (n) => String(n).padStart(2, "0");
    return h > 0 ? `${h}:${pad(m)}:${pad(s)}` : `${m}:${pad(s)}`;
  }

  function formatTranscript() {
    if (!videoMeta || rawItems.length === 0) return "";
    const parts = [];
    if (els.showTitle.checked && videoMeta.title) {
      parts.push(videoMeta.title);
    }
    if (els.showUrl.checked && videoMeta.url) {
      parts.push(videoMeta.url);
    }
    if (parts.length > 0) parts.push("");

    const showTs = els.showTimestamps.checked;
    const paragraph = els.paragraphStyle.checked;

    if (showTs) {
      for (const item of rawItems) {
        parts.push(`[${formatTime(item.startMs)}] ${item.text}`);
      }
    } else if (paragraph) {
      let buf = [];
      let len = 0;
      for (const item of rawItems) {
        buf.push(item.text);
        len += item.text.length + 1;
        if (len >= 450 && /[.!?…]$/.test(item.text)) {
          parts.push(buf.join(" "));
          buf = [];
          len = 0;
        }
      }
      if (buf.length > 0) parts.push(buf.join(" "));
      return parts.join("\n\n").trim();
    } else {
      for (const item of rawItems) {
        parts.push(item.text);
      }
    }
    return parts.join("\n").trim();
  }

  function renderPreview() {
    const text = formatTranscript();
    els.preview.value = text;
    const hasText = text.length > 0;
    els.copyBtn.disabled = !hasText;
    els.downloadBtn.disabled = !hasText;
  }

  async function loadTrack(baseUrl) {
    els.status.textContent = "Chargement du transcript…";
    els.preview.value = "";
    els.copyBtn.disabled = true;
    els.downloadBtn.disabled = true;

    const res = await chrome.tabs.sendMessage(activeTabId, {
      type: "TUBEKIT_FETCH_TRACK",
      baseUrl
    });
    if (!res || res.error) {
      els.status.textContent = `Erreur : ${res?.error || "impossible de charger les sous-titres."}`;
      return;
    }
    rawItems = res.items || [];
    renderPreview();
    els.status.textContent = `${rawItems.length} segments chargés.`;
  }

  async function initTab() {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (tab && tab.url && /^https?:\/\//i.test(tab.url)) {
      try {
        currentDomain = normalizeDomain(new URL(tab.url).hostname);
      } catch {
        currentDomain = null;
      }
    }
    renderSiteButton();

    if (!tab || !tab.url || !tab.url.includes("youtube.com/watch")) {
      els.status.textContent = "Ouvre une vidéo YouTube pour extraire le transcript.";
      return;
    }
    activeTabId = tab.id;
    els.status.textContent = "Recherche des sous-titres…";

    let meta;
    try {
      meta = await chrome.tabs.sendMessage(activeTabId, { type: "TUBEKIT_GET_TRANSCRIPT_META" });
    } catch {
      els.status.textContent = "Recharge la page YouTube (F5) puis réouvre TubeKit.";
      return;
    }

    if (!meta || meta.error || !meta.tracks || meta.tracks.length === 0) {
      els.status.textContent = meta?.error || "Aucun sous-titre disponible pour cette vidéo.";
      return;
    }

    videoMeta = meta;
    els.trackSelect.innerHTML = "";
    meta.tracks.forEach((t, idx) => {
      const opt = document.createElement("option");
      opt.value = t.baseUrl;
      opt.textContent = `${t.name}${t.isAuto ? " (auto)" : ""}`;
      if (idx === 0) opt.selected = true;
      els.trackSelect.appendChild(opt);
    });
    els.trackSelect.disabled = false;

    const manualIdx = meta.tracks.findIndex((t) => !t.isAuto);
    if (manualIdx > 0) els.trackSelect.selectedIndex = manualIdx;

    await loadTrack(els.trackSelect.value);
  }

  chrome.storage.sync.get(DEFAULTS, (stored) => {
    allowedSites = Array.isArray(stored.allowedSites) ? stored.allowedSites : ["youtube.com"];
    for (const key of Object.keys(DEFAULTS)) {
      if (els[key] && typeof stored[key] === "boolean") {
        els[key].checked = stored[key];
      }
    }
    initTab();
  });

  els.infoBtn.addEventListener("click", () => {
    const isOpen = !els.shortcutsPanel.hidden;
    els.shortcutsPanel.hidden = isOpen;
    els.infoBtn.setAttribute("aria-expanded", String(!isOpen));
  });

  els.toggleSiteBtn.addEventListener("click", () => {
    if (!currentDomain) return;
    if (isDomainAllowed(currentDomain)) {
      allowedSites = allowedSites.filter((r) => {
        const rule = r.trim().toLowerCase();
        return !(currentDomain === rule || currentDomain.endsWith("." + rule));
      });
    } else {
      allowedSites = [...new Set([...allowedSites, currentDomain])];
    }
    chrome.storage.sync.set({ allowedSites }, () => {
      renderSiteButton();
    });
  });

  for (const key of ["originalAudio", "speedEnabled", "startHidden", "showTitle", "paragraphStyle", "showTimestamps", "showUrl"]) {
    els[key]?.addEventListener("change", () => {
      chrome.storage.sync.set({ [key]: els[key].checked });
      if (["showTitle", "paragraphStyle", "showTimestamps", "showUrl"].includes(key)) {
        renderPreview();
      }
    });
  }

  els.trackSelect.addEventListener("change", () => {
    if (els.trackSelect.value) loadTrack(els.trackSelect.value);
  });

  els.copyBtn.addEventListener("click", async () => {
    const text = els.preview.value;
    if (!text) return;
    await navigator.clipboard.writeText(text);
    els.status.textContent = "Copié dans le presse-papiers !";
  });

  els.downloadBtn.addEventListener("click", () => {
    const text = els.preview.value;
    if (!text) return;
    const safeName = (videoMeta?.title || "transcript")
      .replace(/[<>:"/\\|?*]+/g, "")
      .trim()
      .slice(0, 80);
    const blob = new Blob([text], { type: "text/plain;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${safeName || "transcript"}.txt`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    els.status.textContent = "Fichier .txt téléchargé !";
  });
})();
