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
    for (const val of Object.values(track)) {
      if (val && typeof val === "object") {
        if (val.isAutoDubbed === true) return false;
        if (val.audioIsDefault === true && val.isAutoDubbed === false) return true;
        if (typeof val.name === "string") {
          const lower = val.name.toLowerCase();
          if (ORIGINAL_KEYWORDS.some((kw) => lower.includes(kw))) return true;
        }
        if (typeof val.id === "string" && val.id.endsWith(".4")) {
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

  // Deep-find getTranscriptEndpoint.params in ytInitialData / ytd-app data
  function findTranscriptParams(obj, depth = 0) {
    if (!obj || typeof obj !== "object" || depth > 14) return null;
    if (obj.getTranscriptEndpoint && typeof obj.getTranscriptEndpoint.params === "string") {
      return obj.getTranscriptEndpoint.params;
    }
    if (Array.isArray(obj)) {
      for (const item of obj) {
        const found = findTranscriptParams(item, depth + 1);
        if (found) return found;
      }
      return null;
    }
    for (const val of Object.values(obj)) {
      if (val && typeof val === "object") {
        const found = findTranscriptParams(val, depth + 1);
        if (found) return found;
      }
    }
    return null;
  }

  function parseInnerTubeTranscript(json) {
    const items = [];
    const languages = [];

    function walkSegments(obj, depth = 0) {
      if (!obj || typeof obj !== "object" || depth > 18) return;
      if (obj.transcriptSegmentRenderer) {
        const seg = obj.transcriptSegmentRenderer;
        const startMs = Number(seg.startMs || 0);
        const text = (seg.snippet?.runs || [])
          .map((r) => r.text || "")
          .join("")
          .replace(/\s+/g, " ")
          .trim();
        if (text) items.push({ startMs, text });
        return;
      }
      if (obj.sortFilterSubMenuRenderer && Array.isArray(obj.sortFilterSubMenuRenderer.subMenuItems)) {
        for (const item of obj.sortFilterSubMenuRenderer.subMenuItems) {
          const params = item?.continuation?.reloadContinuationData?.continuation ||
                         item?.serviceEndpoint?.getTranscriptEndpoint?.params;
          if (item?.title && params) {
            languages.push({
              name: item.title,
              selected: !!item.selected,
              params
            });
          }
        }
      }
      if (Array.isArray(obj)) {
        for (const el of obj) walkSegments(el, depth + 1);
      } else {
        for (const val of Object.values(obj)) {
          if (val && typeof val === "object") walkSegments(val, depth + 1);
        }
      }
    }

    walkSegments(json);
    return { items, languages };
  }

  async function fetchInnerTubeTranscript(params) {
    const cfg = window.ytcfg;
    const apiKey = cfg?.get?.("INNERTUBE_API_KEY");
    const context = cfg?.get?.("INNERTUBE_CONTEXT");
    if (!apiKey || !context || !params) return null;

    const res = await fetch(`https://www.youtube.com/youtubei/v1/get_transcript?key=${encodeURIComponent(apiKey)}&prettyPrint=false`, {
      method: "POST",
      credentials: "include",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ context, params })
    });
    if (!res.ok) return null;
    const text = await res.text();
    if (!text.trim()) return null;
    return parseInnerTubeTranscript(JSON.parse(text));
  }

  async function fetchTimedTextFallback(baseUrl) {
    // Try json3 first, then XML
    for (const fmt of ["json3", null]) {
      try {
        const url = new URL(baseUrl);
        if (fmt) url.searchParams.set("fmt", fmt);
        else url.searchParams.delete("fmt");
        const res = await fetch(url.toString(), { credentials: "include" });
        if (!res.ok) continue;
        const body = (await res.text()).trim();
        if (!body) continue;

        if (fmt === "json3" && body.startsWith("{")) {
          const json = JSON.parse(body);
          const items = [];
          for (const ev of json.events || []) {
            if (!ev.segs) continue;
            const text = ev.segs.map((s) => s.utf8 || "").join("").replace(/\s+/g, " ").trim();
            if (text) items.push({ startMs: ev.tStartMs || 0, text });
          }
          if (items.length > 0) return items;
        } else if (body.startsWith("<")) {
          const doc = new DOMParser().parseFromString(body, "text/xml");
          const nodes = doc.querySelectorAll("text, p");
          const items = [];
          nodes.forEach((n) => {
            const startAttr = n.getAttribute("t") || n.getAttribute("start") || "0";
            const startMs = n.hasAttribute("t") ? Number(startAttr) : Math.round(Number(startAttr) * 1000);
            const text = (n.textContent || "").replace(/\s+/g, " ").trim();
            if (text) items.push({ startMs, text });
          });
          if (items.length > 0) return items;
        }
      } catch {}
    }
    return [];
  }

  window.addEventListener("tubekit-settings", (e) => {
    if (e.detail && typeof e.detail.originalAudio === "boolean") {
      enabled = e.detail.originalAudio;
      if (enabled) enforceOriginalAudio(0);
    }
  });

  // Fetch transcript metadata & initial segments directly from MAIN world
  window.addEventListener("tubekit-fetch-transcript", async (e) => {
    const reqId = e.detail?.reqId;
    const requestedParams = e.detail?.params || null;
    const requestedBaseUrl = e.detail?.baseUrl || null;

    try {
      const videoId = getVideoId();
      const player = document.getElementById("movie_player");
      let playerResponse = null;
      try {
        playerResponse = player?.getPlayerResponse?.() || window.ytInitialPlayerResponse;
      } catch {
        playerResponse = window.ytInitialPlayerResponse;
      }

      const title =
        playerResponse?.videoDetails?.title ||
        document.querySelector("h1.ytd-watch-metadata yt-formatted-string")?.textContent?.trim() ||
        document.title.replace(/ - YouTube$/, "");

      let items = [];
      let tracks = [];

      // 1. Primary path: YouTube's native InnerTube get_transcript endpoint
      let params = requestedParams;
      if (!params && !requestedBaseUrl) {
        const ytdApp = document.querySelector("ytd-app");
        params =
          findTranscriptParams(ytdApp?.data?.response) ||
          findTranscriptParams(window.ytInitialData);
      }

      if (params) {
        const itRes = await fetchInnerTubeTranscript(params);
        if (itRes && itRes.items.length > 0) {
          items = itRes.items;
          tracks = itRes.languages.map((l) => ({
            name: l.name,
            selected: l.selected,
            params: l.params
          }));
        }
      }

      // 2. Fallback path: captionTracks timedtext (json3 / XML)
      if (items.length === 0) {
        const captionTracks =
          playerResponse?.captions?.playerCaptionsTracklistRenderer?.captionTracks || [];
        const targetUrl = requestedBaseUrl || captionTracks[0]?.baseUrl;
        if (targetUrl) {
          items = await fetchTimedTextFallback(targetUrl);
        }
        if (tracks.length === 0 && captionTracks.length > 0) {
          tracks = captionTracks.map((t, idx) => ({
            name: (t.name?.simpleText || t.name?.runs?.[0]?.text || t.languageCode) + (t.kind === "asr" ? " (auto)" : ""),
            selected: requestedBaseUrl ? t.baseUrl === requestedBaseUrl : idx === 0,
            baseUrl: t.baseUrl
          }));
        }
      }

      window.dispatchEvent(
        new CustomEvent("tubekit-transcript-result", {
          detail: { reqId, videoId, title, url: location.href, items, tracks }
        })
      );
    } catch (err) {
      window.dispatchEvent(
        new CustomEvent("tubekit-transcript-result", {
          detail: { reqId, error: String(err) }
        })
      );
    }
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
