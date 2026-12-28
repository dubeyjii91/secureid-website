const TRUSTED_SECUREID_ORIGINS = new Set([
  "https://secureid-production-b732.up.railway.app",
  "http://localhost:5173",
  "http://127.0.0.1:5173"
]);
const connectButton = document.getElementById("connect");
const fillButton = document.getElementById("fill");
const status = document.getElementById("status");

async function activeTab() {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  return tab;
}

async function refreshState() {
  const stored = await chrome.storage.session.get("approvedSuggestions");
  const packageData = stored.approvedSuggestions;
  const valid = packageData && packageData.expiresAt > Date.now() &&
    Array.isArray(packageData.suggestions) && packageData.suggestions.length > 0;
  fillButton.disabled = !valid;
  if (valid) {
    const minutes = Math.max(1, Math.ceil((packageData.expiresAt - Date.now()) / 60000));
    status.textContent = packageData.suggestions.length + " approved fields ready. Session expires in about " + minutes + " minute(s).";
  } else if (packageData) {
    await chrome.storage.session.remove("approvedSuggestions");
    status.textContent = "The SecureID browser session expired. Share approved values again.";
  }
}

connectButton.addEventListener("click", async () => {
  try {
    const tab = await activeTab();
    const origin = tab?.url ? new URL(tab.url).origin : "";
    if (!tab?.id || !TRUSTED_SECUREID_ORIGINS.has(origin)) {
      status.textContent = "Open SecureID in this tab first, then connect the browser assistant.";
      return;
    }
    await chrome.scripting.executeScript({ target: { tabId: tab.id }, files: ["bridge.js"] });
    status.textContent = "Connected to this SecureID tab. Open its SmartFill panel, prepare suggestions, then choose “Send approved data to browser assistant”.";
  } catch {
    status.textContent = "Could not connect. Refresh SecureID and try again.";
  }
});

fillButton.addEventListener("click", async () => {
  try {
    const tab = await activeTab();
    if (!tab?.id) return;
    const stored = await chrome.storage.session.get("approvedSuggestions");
    const packageData = stored.approvedSuggestions;
    if (!packageData || packageData.expiresAt <= Date.now()) {
      await chrome.storage.session.remove("approvedSuggestions");
      await refreshState();
      return;
    }
    await chrome.scripting.executeScript({ target: { tabId: tab.id }, files: ["content.js"] });
    await chrome.tabs.sendMessage(tab.id, {
      type: "SECUREID_SMARTFILL_SCAN",
      suggestions: packageData.suggestions
    });
    status.textContent = "Form scanner opened on the active website. Review and apply matching fields there.";
  } catch {
    status.textContent = "This page does not allow extension injection. Try a normal website tab, not a browser settings or extension page.";
  }
});

void refreshState();
