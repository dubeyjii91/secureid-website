(() => {
  if (window.__secureIdSmartFillBridgeInstalled) return;
  window.__secureIdSmartFillBridgeInstalled = true;

  window.addEventListener("message", (event) => {
    if (event.source !== window || event.origin !== window.location.origin) return;
    if (event.data?.type !== "SECUREID_SMARTFILL_EXPORT") return;

    const suggestions = Array.isArray(event.data.suggestions) ? event.data.suggestions : [];
    chrome.runtime.sendMessage({
      type: "SECUREID_SMARTFILL_EXPORT",
      suggestions
    }, (result) => {
      window.postMessage({
        type: "SECUREID_SMARTFILL_EXPORT_RESULT",
        ok: Boolean(result?.ok),
        message: result?.message || (result?.ok ? "Approved values are available to the browser assistant for 15 minutes." : "Could not connect the browser assistant."),
        count: Number(result?.count || 0)
      }, window.location.origin);
    });
  });
})();
