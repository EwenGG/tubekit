(() => {
  "use strict";

  let enabled = true;
  let lastVideoId = null;

  const ORIGINAL_KEYWORDS = [
    "original", "originale", "origineel", "oryginalny", "оригинал",
    "オリジナル", "원본", "原始", "orijinal", "nguyên bản", "asli", "ต้นฉบับ"
  ];

  function getVideoId() {
    const url = new URL(location.href);
    if (url.pathname === "/watch") return url.searchParams.get("v");
    const m = url.pathname.match(/^\/shorts\/([^/?]+)/);
    return m ? m[1] : null;
  }

  function isOriginalTrack(track) {
    if (!track || typeof track !== "object") return false;
    // Check known internal YouTube player fields
    for (const val of Object.values(track)) {
      if (val && typeof val === "object") {
        if (val.isAutoDubbed === true) return false;
        if (val.audioIsDefault === true && val.isAutoDubbed === false) return true;
        if (typeof val.name === "string") {
          const lower = val.name.toLowerCase();
          if (ORIGINAL_KEYWORDS.some((kw) => lower.includes(kw))) return true;
        }
        if (typeof val.id === "string" && val.id.endsWith(".4")) {
          // YouTube commonly uses ".4" suffix for original track in xtags/id
          return true;
        }
      }
      if (typeof val === "string") {
        const lower = val.toLowerCase();
        if (ORIGINAL_KEYWORDS.some((kw) => lower.includes(kw))) return true;
      }
    }
    return false;
  }

  function enforceOriginalAudio(attempt = 0) {
    if (!enabled) return;
    const player = document.getElementById("movie_player");
    if (!player || typeof player.getAvailableAudioTracks !== "function") {
      if (attempt < 10) setTimeout(() => enforceOriginalAudio(attempt + 1), 400);
      return;
    }

    let tracks;
    try {
      tracks = player.getAvailableAudioTracks();
    } catch {
      return;
    }

    if (!Array.isArray(tracks) || tracks.length <= 1) {
      if (attempt < 5) setTimeout(() => enforceOriginalAudio(attempt + 1), 500);
      return;
    }

    let current;
    try {
      current = player.getAudioTrack();
    } catch {
      current = null;
    }

    if (current && isOriginalTrack(current)) return;

    const original = tracks.find(isOriginalTrack);
    if (original && typeof player.setAudioTrack === "function") {
      try {
        player.setAudioTrack(original);
      } catch {
        // Ignore transient player state errors
      }
    }
  }

  function onVideoChange() {
    const vid = getVideoId();
    if (!vid) return;
    if (vid !== lastVideoId) {
      lastVideoId = vid;
      enforceOriginalAudio(0);
    }
  }

  // Listen for setting updates from isolated content script
  window.addEventListener("tubekit-settings", (e) => {
    if (e.detail && typeof e.detail.originalAudio === "boolean") {
      enabled = e.detail.originalAudio;
      if (enabled) enforceOriginalAudio(0);
    }
  });

  // Respond to transcript extraction requests from isolated bridge
  window.addEventListener("tubekit-get-player-data", () => {
    let playerResponse = null;
    try {
      const player = document.getElementById("movie_player");
      if (player && typeof player.getPlayerResponse === "function") {
        playerResponse = player.getPlayerResponse();
      }
    } catch {}
    if (!playerResponse && window.ytInitialPlayerResponse) {
      playerResponse = window.ytInitialPlayerResponse;
    }
    const detail = {
      videoId: getVideoId(),
      title:
        playerResponse?.videoDetails?.title ||
        document.querySelector("h1.ytd-watch-metadata yt-formatted-string")?.textContent?.trim() ||
        document.title.replace(/ - YouTube$/, ""),
      url: location.href,
      captionTracks:
        playerResponse?.captions?.playerCaptionsTracklistRenderer?.captionTracks || []
    };
    window.dispatchEvent(new CustomEvent("tubekit-player-data", { detail }));
  });

  window.addEventListener("yt-navigate-finish", () => {
    lastVideoId = null;
    setTimeout(onVideoChange, 300);
  });

  document.addEventListener(
    "loadedmetadata",
    (e) => {
      if (e.target && e.target.tagName === "VIDEO") {
        enforceOriginalAudio(0);
      }
    },
    true
  );

  onVideoChange();
})();
