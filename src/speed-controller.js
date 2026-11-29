(() => {
  "use strict";

  const DEFAULTS = {
    speedEnabled: true,
    startHidden: false,
    controllerOpacity: 0.3,
    fastSpeed: 2.0,
    speedStep: 0.1,
    seekStep: 10,
    blacklist: [
      "imgur.com",
      "teams.microsoft.com",
      "meet.google.com",
      "localhost:8000",
      "aistudio.google.com"
    ]
  };

  let cfg = { ...DEFAULTS };
  let hidden = false;
  let lastNonFastSpeed = 1.0;
  let markerTime = null;
  const controllers = new WeakMap();

  function isBlacklisted() {
    const href = location.href.toLowerCase();
    const host = location.hostname.toLowerCase();
    return (cfg.blacklist || []).some((rule) => {
      const r = rule.trim().toLowerCase();
      if (!r) return false;
      return host === r || host.endsWith("." + r) || href.includes(r);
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
    if (controllers.has(video) || video.tagName !== "VIDEO") return;
    if (isBlacklisted() || !cfg.speedEnabled) return;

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
          gap: 4px;
          background: rgba(15, 15, 15, 0.85);
          color: #fff;
          font: 600 13px/1 system-ui, -apple-system, sans-serif;
          padding: 4px 7px;
          border-radius: 6px;
          opacity: ${cfg.controllerOpacity};
          transition: opacity 0.15s ease;
          user-select: none;
          cursor: default;
        }
        .bar:hover { opacity: 0.95; }
        .bar.hidden { display: none; }
        button {
          background: none;
          border: none;
          color: #ddd;
          font: inherit;
          cursor: pointer;
          padding: 0 3px;
          line-height: 1;
        }
        button:hover { color: #fff; }
        .val { min-width: 32px; text-align: center; }
      </style>
      <div class="bar${hidden ? " hidden" : ""}">
        <button data-act="slower" title="Slower (S)">−</button>
        <span class="val">${formatSpeed(video.playbackRate)}</span>
        <button data-act="faster" title="Faster (D)">+</button>
        <button data-act="hide" title="Hide (V)">×</button>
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

  function setSpeed(media, speed) {
    const next = clampSpeed(speed);
    media.playbackRate = next;
    const ctrl = controllers.get(media);
    if (ctrl) ctrl.updateUI();
  }

  function toggleVisibility() {
    hidden = !hidden;
    document.querySelectorAll("video").forEach((v) => {
      const ctrl = controllers.get(v);
      if (ctrl) ctrl.updateUI();
    });
  }

  function scanVideos() {
    if (!cfg.speedEnabled || isBlacklisted()) return;
    document.querySelectorAll("video").forEach((v) => {
      const r = v.getBoundingClientRect();
      if (r.width >= 100 && r.height >= 60) attachController(v);
    });
  }

  document.addEventListener(
    "keydown",
    (e) => {
      if (!cfg.speedEnabled || isBlacklisted()) return;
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
          break;
        case "KeyX":
          media.currentTime = Math.min(media.duration || Infinity, media.currentTime + cfg.seekStep);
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
          break;
        case "KeyJ":
          if (markerTime !== null) media.currentTime = markerTime;
          break;
        default:
          return;
      }
    },
    true
  );

  // Attach on play / loadedmetadata (zero heavy MutationObserver polling)
  document.addEventListener(
    "play",
    (e) => {
      if (e.target && e.target.tagName === "VIDEO") attachController(e.target);
    },
    true
  );
  document.addEventListener(
    "loadedmetadata",
    (e) => {
      if (e.target && e.target.tagName === "VIDEO") attachController(e.target);
    },
    true
  );

  chrome.storage.sync.get(DEFAULTS, (stored) => {
    cfg = { ...DEFAULTS, ...stored };
    hidden = !!cfg.startHidden;
    scanVideos();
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
  });
})();
