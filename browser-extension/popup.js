const TRUSTED_SECUREID_ORIGINS = new Set([
  "https://secureid-production-b732.up.railway.app",
  "http://localhost:5173",
  "http://127.0.0.1:5173"
]);
const connectButton = document.getElementById("connect");
const fillButton = document.getElementById("fill");
const status = document.getElementById("status");
const scanFilesButton = document.getElementById("scanFiles");
const fileTarget = document.getElementById("fileTarget");
const documentFile = document.getElementById("documentFile");
const attachFileButton = document.getElementById("attachFile");
let uploadTargets = [];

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


scanFilesButton.addEventListener("click", async () => {
  try {
    const tab = await activeTab();
    if (!tab?.id) return;
    await chrome.scripting.executeScript({ target: { tabId: tab.id }, files: ["content.js"] });
    const response = await chrome.tabs.sendMessage(tab.id, { type: "SECUREID_SMARTFILL_LIST_UPLOADS" });
    uploadTargets = Array.isArray(response?.targets) ? response.targets : [];
    fileTarget.replaceChildren();
    uploadTargets.forEach((target, index) => {
      const option = document.createElement("option");
      option.value = String(index);
      option.textContent = target.label + (target.accept ? " (" + target.accept + ")" : "");
      fileTarget.append(option);
    });
    fileTarget.disabled = uploadTargets.length === 0;
    attachFileButton.disabled = uploadTargets.length === 0 || !documentFile.files?.length;
    status.textContent = uploadTargets.length
      ? uploadTargets.length + " upload field(s) found. Choose the matching field and a file downloaded from SecureID Vault."
      : "No enabled document upload fields found on this page.";
  } catch {
    status.textContent = "Could not scan upload fields on this page. Some websites block extension access.";
  }
});

documentFile.addEventListener("change", () => {
  const file = documentFile.files?.[0];
  attachFileButton.disabled = !file || !uploadTargets.length;
  if (file && file.size > 15 * 1024 * 1024) {
    status.textContent = "Choose a document smaller than 15 MB for this browser attachment flow.";
    attachFileButton.disabled = true;
  }
});

attachFileButton.addEventListener("click", async () => {
  const file = documentFile.files?.[0];
  const index = Number(fileTarget.value);
  if (!file || !uploadTargets[index]) return;
  if (file.size > 15 * 1024 * 1024) {
    status.textContent = "This file exceeds the 15 MB attachment limit.";
    return;
  }
  const allowed = new Set(["application/pdf", "image/png", "image/jpeg"]);
  const extension = file.name.split(".").pop().toLowerCase();
  if (!allowed.has(file.type) || !["pdf", "png", "jpg", "jpeg"].includes(extension)) {
    status.textContent = "Only PDF, PNG and JPEG documents are supported.";
    return;
  }
  try {
    const tab = await activeTab();
    if (!tab?.id) return;
    const base64 = await new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onerror = () => reject(new Error("Could not read selected file"));
      reader.onload = () => resolve(String(reader.result).split(",")[1] || "");
      reader.readAsDataURL(file);
    });
    const response = await chrome.tabs.sendMessage(tab.id, {
      type: "SECUREID_SMARTFILL_ATTACH_FILE",
      index,
      name: file.name,
      mimeType: file.type,
      base64
    });
    status.textContent = response?.ok
      ? "Document attached to the selected website field. Review the file name and form before continuing."
      : response?.message || "Could not attach this document. Select the upload field manually.";
  } catch {
    status.textContent = "Could not attach the selected document. The page may have changed or blocked the operation.";
  }
});

void refreshState();
