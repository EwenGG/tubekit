(() => {
  "use strict";

  const DEFAULTS = {
    speedEnabled: true,
    startHidden: false,
    controllerOpacity: 0.3,
    fastSpeed: 2.0,
    speedStep: 0.1,
    seekStep: 10,
    allowedSites: ["youtube.com"]
  };

  let cfg = { ...DEFAULTS };
  let active = false;
  let listenersBound = false;
  let hidden = false;
  let lastNonFastSpeed = 1.0;
  let markerTime = null;
  let toastEl = null;
  let toastTimer = null;
  const controllers = new WeakMap();

  function isSiteAllowed() {
    const host = location.hostname.toLowerCase();
    return (cfg.allowedSites || []).some((rule) => {
      const r = rule.trim().toLowerCase();
      if (!r) return false;
      return host === r || host.endsWith("." + r);
    });
  }

  function isTypingTarget(el) {
    if (!el) return false;
    const tag = el.tagName;
    if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return true;
    if (el.isContentEditable) return true;
    return false;
  }

  function clampSpeed(v) {
    return Math.round(Math.min(16, Math.max(0.1, v)) * 100) / 100;
  }

  function formatSpeed(v) {
    return v.toFixed(2);
  }

  function showToast(text) {
    if (!toastEl) {
      toastEl = document.createElement("div");
      toastEl.className = "tubekit-vsc-toast";
      toastEl.style.cssText =
        "position:fixed;top:16px;right:16px;z-index:2147483647;background:rgba(15,15,18,0.88);" +
        "color:#fff;font:600 13px/1 system-ui,-apple-system,sans-serif;padding:7px 11px;" +
        "border-radius:7px;pointer-events:none;transition:opacity 0.2s ease;opacity:0;";
      document.documentElement.appendChild(toastEl);
    }
    toastEl.textContent = text;
    toastEl.style.opacity = "1";
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
      if (toastEl) toastEl.style.opacity = "0";
    }, 900);
  }

  function getActiveMedia() {
    const medias = Array.from(document.querySelectorAll("video, audio")).filter(
      (m) => m.readyState > 0 || m.currentSrc || m.src
    );
    if (medias.length === 0) return null;
    const playing = medias.find((m) => !m.paused && !m.ended);
    if (playing) return playing;
    const visibleVideo = medias.find((m) => {
      if (m.tagName !== "VIDEO") return false;
      const r = m.getBoundingClientRect();
      return r.width > 100 && r.height > 60;
    });
    return visibleVideo || medias[0];
  }

  function attachController(video) {
    if (!active || controllers.has(video) || video.tagName !== "VIDEO") return;
    const parent = video.parentElement;
    if (!parent) return;

    const host = document.createElement("div");
    host.className = "tubekit-vsc-host";
    host.style.cssText =
      "position:absolute;top:10px;left:10px;z-index:2147483647;pointer-events:auto;";

    const shadow = host.attachShadow({ mode: "open" });
    shadow.innerHTML = `
      <style>
        .bar {
          display: inline-flex;
          align-items: center;
          gap: 3px;
          background: rgba(20, 22, 28, 0.58);
          box-shadow: inset 0 0.5px 0 rgba(255, 255, 255, 0.16);
          color: #f4f2f8;
          font: 600 12px/1 -apple-system, BlinkMacSystemFont, "SF Pro Text", "Segoe UI Variable Text", system-ui, sans-serif;
          font-variant-numeric: tabular-nums;
          padding: 4px 8px;
          border-radius: 999px;
          opacity: ${cfg.controllerOpacity};
          transition: opacity 120ms cubic-bezier(0.22, 1, 0.36, 1);
          user-select: none;
          cursor: default;
        }
        .bar:hover { opacity: 0.96; }
        .bar.hidden { display: none; }
        button {
          background: none;
          border: none;
          color: #b3b3be;
          font: inherit;
          cursor: pointer;
          padding: 2px 4px;
          border-radius: 999px;
          line-height: 1;
          transition: color 120ms ease, transform 120ms ease;
        }
        button:hover { color: #f4f2f8; }
        button:active { transform: scale(0.94); }
        .val { min-width: 34px; text-align: center; }
      </style>
      <div class="bar${hidden ? " hidden" : ""}">
        <button data-act="slower" title="Ralentir (S)">−</button>
        <span class="val">${formatSpeed(video.playbackRate)}</span>
        <button data-act="faster" title="Accélérer (D)">+</button>
        <button data-act="hide" title="Masquer (V)">×</button>
      </div>
    `;

    const bar = shadow.querySelector(".bar");
    const valEl = shadow.querySelector(".val");

    const updateUI = () => {
      valEl.textContent = formatSpeed(video.playbackRate);
      bar.classList.toggle("hidden", hidden);
    };

    shadow.addEventListener("click", (e) => {
      e.stopPropagation();
      const act = e.target?.dataset?.act;
      if (act === "slower") setSpeed(video, video.playbackRate - cfg.speedStep);
      else if (act === "faster") setSpeed(video, video.playbackRate + cfg.speedStep);
      else if (act === "hide") toggleVisibility();
    });

    video.addEventListener("ratechange", updateUI);

    if (getComputedStyle(parent).position === "static") {
      parent.style.position = "relative";
    }
    parent.appendChild(host);
    controllers.set(video, { host, updateUI });
  }

  function detachAllControllers() {
    document.querySelectorAll(".tubekit-vsc-host").forEach((el) => el.remove());
  }

  function setSpeed(media, speed) {
    const next = clampSpeed(speed);
    media.playbackRate = next;
    const ctrl = controllers.get(media);
    if (ctrl) ctrl.updateUI();
    else showToast(`${formatSpeed(next)}x`);
  }

  function toggleVisibility() {
    hidden = !hidden;
    document.querySelectorAll("video").forEach((v) => {
      const ctrl = controllers.get(v);
      if (ctrl) ctrl.updateUI();
    });
  }

  function scanVideos() {
    if (!active) return;
    document.querySelectorAll("video").forEach((v) => {
      const r = v.getBoundingClientRect();
      if (r.width >= 100 && r.height >= 60) attachController(v);
    });
  }

  function bindListenersOnce() {
    if (listenersBound) return;
    listenersBound = true;

    document.addEventListener(
      "keydown",
      (e) => {
        if (!active) return;
        if (e.ctrlKey || e.altKey || e.metaKey) return;
        if (isTypingTarget(e.target)) return;

        const media = getActiveMedia();
        if (!media) return;

        switch (e.code) {
          case "KeyV":
            toggleVisibility();
            break;
          case "KeyS":
            setSpeed(media, media.playbackRate - cfg.speedStep);
            break;
          case "KeyD":
            setSpeed(media, media.playbackRate + cfg.speedStep);
            break;
          case "KeyZ":
            media.currentTime = Math.max(0, media.currentTime - cfg.seekStep);
            if (!controllers.has(media)) showToast(`−${cfg.seekStep}s`);
            break;
          case "KeyX":
            media.currentTime = Math.min(
              media.duration || Infinity,
              media.currentTime + cfg.seekStep
            );
            if (!controllers.has(media)) showToast(`+${cfg.seekStep}s`);
            break;
          case "KeyR":
            setSpeed(media, 1.0);
            break;
          case "KeyG":
            if (Math.abs(media.playbackRate - cfg.fastSpeed) < 0.01) {
              setSpeed(media, lastNonFastSpeed || 1.0);
            } else {
              lastNonFastSpeed = media.playbackRate;
              setSpeed(media, cfg.fastSpeed);
            }
            break;
          case "KeyM":
            markerTime = media.currentTime;
            showToast("Marqueur posé");
            break;
          case "KeyJ":
            if (markerTime !== null) {
              media.currentTime = markerTime;
              showToast("Retour marqueur");
            }
            break;
          default:
            return;
        }
      },
      true
    );

    document.addEventListener(
      "play",
      (e) => {
        if (active && e.target && e.target.tagName === "VIDEO") attachController(e.target);
      },
      true
    );
    document.addEventListener(
      "loadedmetadata",
      (e) => {
        if (active && e.target && e.target.tagName === "VIDEO") attachController(e.target);
      },
      true
    );
  }

  function applyState() {
    const shouldBeActive = !!cfg.speedEnabled && isSiteAllowed();
    if (shouldBeActive) {
      active = true;
      bindListenersOnce();
      scanVideos();
    } else {
      active = false;
      detachAllControllers();
    }
  }

  // Zero work on non-opted-in sites: only a single storage read at document_idle
  chrome.storage.sync.get(DEFAULTS, (stored) => {
    cfg = { ...DEFAULTS, ...stored };
    hidden = !!cfg.startHidden;
    applyState();
  });

  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== "sync") return;
    for (const [k, v] of Object.entries(changes)) {
      cfg[k] = v.newValue;
    }
    if (changes.startHidden) {
      hidden = !!cfg.startHidden;
      document.querySelectorAll("video").forEach((v) => {
        const ctrl = controllers.get(v);
        if (ctrl) ctrl.updateUI();
      });
    }
    if (changes.speedEnabled || changes.allowedSites) {
      applyState();
    }
  });
})();
