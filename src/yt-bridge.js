(() => {
  "use strict";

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

  function requestTranscriptFromMain(payload = {}) {
    return new Promise((resolve) => {
      const reqId = `${Date.now()}-${Math.random().toString(36).slice(2)}`;
      const timer = setTimeout(() => {
        window.removeEventListener("tubekit-transcript-result", onResult);
        resolve({ error: "Délai dépassé lors de la lecture du transcript." });
      }, 6000);

      const onResult = (e) => {
        if (e.detail?.reqId !== reqId) return;
        clearTimeout(timer);
        window.removeEventListener("tubekit-transcript-result", onResult);
        resolve(e.detail);
      };

      window.addEventListener("tubekit-transcript-result", onResult);
      window.dispatchEvent(
        new CustomEvent("tubekit-fetch-transcript", {
          detail: { reqId, ...payload }
        })
      );
    });
  }

  chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
    if (msg?.type === "TUBEKIT_FETCH_TRANSCRIPT") {
      requestTranscriptFromMain({
        params: msg.params || null,
        baseUrl: msg.baseUrl || null
      }).then(sendResponse);
      return true;
    }
  });
})();
