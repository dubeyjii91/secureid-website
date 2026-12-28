const TRUSTED_SECUREID_ORIGINS = new Set([
  "https://secureid-production-b732.up.railway.app",
  "http://localhost:5173",
  "http://127.0.0.1:5173"
]);
const SESSION_KEY = "approvedSuggestions";
const SESSION_TTL_MS = 15 * 60 * 1000;

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (message?.type !== "SECUREID_SMARTFILL_EXPORT") return false;
  const senderOrigin = sender.url ? new URL(sender.url).origin : "";
  if (!TRUSTED_SECUREID_ORIGINS.has(senderOrigin)) {
    sendResponse({ ok: false, message: "Connect from the official SecureID website." });
    return false;
  }

  const suggestions = Array.isArray(message.suggestions)
    ? message.suggestions.filter((item) =>
        item &&
        typeof item.fieldKey === "string" &&
        /^[a-z0-9_.-]{1,90}$/i.test(item.fieldKey) &&
        typeof item.value === "string" &&
        item.value.trim() &&
        item.value.length <= 500 &&
        item.eligible === true &&
        !["ambiguous", "invalid"].includes(item.status)
      ).slice(0, 40).map(({ fieldKey, value, source, status }) => ({
        fieldKey, value, source: String(source || "approved"), status: String(status || "reviewed")
      }))
    : [];

  if (!suggestions.length) {
    sendResponse({ ok: false, message: "No eligible, reviewed values were shared." });
    return false;
  }

  chrome.storage.session.set({
    [SESSION_KEY]: {
      suggestions,
      createdAt: Date.now(),
      expiresAt: Date.now() + SESSION_TTL_MS
    }
  }).then(() => sendResponse({ ok: true, count: suggestions.length, expiresAt: Date.now() + SESSION_TTL_MS }));
  return true;
});
