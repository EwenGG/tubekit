(() => {
  "use strict";

  // Sync settings to MAIN world
  function pushSettings() {
    chrome.storage.sync.get({ originalAudio: true }, (data) => {
      window.dispatchEvent(
        new CustomEvent("tubekit-settings", {
          detail: { originalAudio: data.originalAudio !== false }
        })
      );
    });
  }

  pushSettings();
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === "sync" && changes.originalAudio) {
      pushSettings();
    }
  });

  // Request player caption metadata from MAIN world
  function getPlayerData() {
    return new Promise((resolve) => {
      const timer = setTimeout(() => resolve(null), 1500);
      const handler = (e) => {
        clearTimeout(timer);
        window.removeEventListener("tubekit-player-data", handler);
        resolve(e.detail);
      };
      window.addEventListener("tubekit-player-data", handler);
      window.dispatchEvent(new CustomEvent("tubekit-get-player-data"));
    });
  }

  // Fallback: parse captionTracks from current watch HTML if SPA response is stale
  async function fetchCaptionTracksFallback(videoId) {
    try {
      const res = await fetch(`https://www.youtube.com/watch?v=${encodeURIComponent(videoId)}`, {
        credentials: "include"
      });
      const html = await res.text();
      const match = html.match(/"captionTracks":(\[.*?\])(?=,"audioTracks"|,"translationLanguages"|\})/);
      if (match) return JSON.parse(match[1]);
    } catch {}
    return [];
  }

  async function fetchTranscriptEvents(baseUrl) {
    const url = new URL(baseUrl);
    url.searchParams.set("fmt", "json3");
    const res = await fetch(url.toString(), { credentials: "include" });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const json = await res.json();
    const items = [];
    for (const ev of json.events || []) {
      if (!ev.segs) continue;
      const text = ev.segs
        .map((s) => s.utf8 || "")
        .join("")
        .replace(/\s+/g, " ")
        .trim();
      if (!text) continue;
      items.push({
        startMs: ev.tStartMs || 0,
        text
      });
    }
    return items;
  }

  chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
    if (msg?.type === "TUBEKIT_GET_TRANSCRIPT_META") {
      (async () => {
        const data = await getPlayerData();
        if (!data || !data.videoId) {
          sendResponse({ error: "Not on a YouTube video page." });
          return;
        }
        let tracks = data.captionTracks || [];
        if (tracks.length === 0) {
          tracks = await fetchCaptionTracksFallback(data.videoId);
        }
        sendResponse({
          videoId: data.videoId,
          title: data.title,
          url: data.url,
          tracks: tracks.map((t) => ({
            languageCode: t.languageCode,
            name: t.name?.simpleText || t.name?.runs?.[0]?.text || t.languageCode,
            isAuto: t.kind === "asr",
            baseUrl: t.baseUrl
          }))
        });
      })();
      return true;
    }

    if (msg?.type === "TUBEKIT_FETCH_TRACK") {
      (async () => {
        try {
          const items = await fetchTranscriptEvents(msg.baseUrl);
          sendResponse({ items });
        } catch (err) {
          sendResponse({ error: String(err) });
        }
      })();
      return true;
    }
  });
})();
