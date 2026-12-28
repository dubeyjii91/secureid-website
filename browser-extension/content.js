(() => {
  if (window.__secureIdSmartFillContentInstalled) return;
  window.__secureIdSmartFillContentInstalled = true;

  const FIELD_TERMS = {
    "personal.full_name": ["full name", "name", "applicant", "candidate", "student name"],
    "personal.date_of_birth": ["date of birth", "dob", "birth date"],
    "personal.age": ["age"],
    "contact.email": ["email", "e-mail"],
    "contact.phone": ["phone", "mobile", "contact number", "telephone"],
    "address.full": ["full address", "address"],
    "address.line1": ["address line 1", "street address", "address1"],
    "address.line2": ["address line 2", "address2"],
    "address.city": ["city", "town"],
    "address.state": ["state", "province"],
    "address.postal_code": ["postal code", "postcode", "pin code", "zip"],
    "address.country": ["country"],
    "identity.aadhaar": ["aadhaar", "aadhar", "uid"],
    "identity.pan": ["pan number", "pan card"],
    "identity.passport": ["passport number", "passport"],
    "identity.student_id": ["student id", "student number", "registration number"],
    "identity.identity_id": ["secureid", "secure id"],
    "education.institution": ["institution", "college", "school", "university"],
    "education.course": ["course", "program", "programme"],
    "education.department": ["department", "branch", "stream"],
    "education.roll_number": ["roll number", "roll no"],
    "education.admission_year": ["admission year", "year of admission"],
    "education.graduation_year": ["graduation year", "passing year"],
    "professional.job_title": ["job title", "designation"],
    "professional.employer": ["employer", "company", "organization"]
  };
  const BLOCKED = /otp|one.?time|password|passcode|captcha|cvv|cvc|security.?code|verification.?code|credit.?card|debit.?card|bank.?account|ifsc|upi|payment|pin(?! ?code)/i;
  const SENSITIVE = /aadhaar|aadhar|government.?id|passport|pan/i;
  let host;
  let uploadInputs = [];

  const text = (element) => [
    element.getAttribute("data-smartfill-field"),
    element.labels ? Array.from(element.labels).map((label) => label.innerText).join(" ") : "",
    element.getAttribute("aria-label"),
    element.getAttribute("placeholder"),
    element.getAttribute("autocomplete"),
    element.getAttribute("name"),
    element.id,
    element.closest("label")?.innerText || "",
    element.parentElement?.innerText?.slice(0, 120) || ""
  ].filter(Boolean).join(" ").toLowerCase().replace(/\s+/g, " ").trim();

  function controls() {
    return Array.from(document.querySelectorAll("input,textarea,select")).filter((element) => {
      const type = (element.getAttribute("type") || "text").toLowerCase();
      if (["hidden","submit","button","reset","image","password","file","checkbox","radio"].includes(type)) return false;
      if (element.disabled || element.readOnly || element.getAttribute("aria-hidden") === "true") return false;
      if (element.getClientRects().length === 0) return false;
      return !BLOCKED.test(text(element));
    });
  }

  function matchField(element, suggestions, used) {
    const hint = text(element);
    const exact = element.getAttribute("data-smartfill-field");
    if (exact) {
      const found = suggestions.find((item) => item.fieldKey === exact && !used.has(item.fieldKey));
      if (found) return found;
    }
    let best = null;
    let bestScore = 0;
    let ambiguous = false;
    for (const item of suggestions) {
      if (used.has(item.fieldKey)) continue;
      const terms = FIELD_TERMS[item.fieldKey] || [];
      const score = terms.reduce((total, term) => total + (hint.includes(term) ? (term.includes(" ") ? 4 : 2) : 0), 0);
      if (score > bestScore) { best = item; bestScore = score; ambiguous = false; }
      else if (score > 0 && score === bestScore) ambiguous = true;
    }
    return bestScore >= 2 && !ambiguous ? best : null;
  }

  function mount(suggestions) {
    host?.remove();
    host = document.createElement("div");
    host.id = "secureid-smartfill-assistant";
    const shadow = host.attachShadow({ mode: "closed" });
    const style = document.createElement("style");
    style.textContent = `
      :host{all:initial;position:fixed;z-index:2147483647;right:18px;bottom:18px;font:14px/1.45 Arial,sans-serif;color:#172033}
      .panel{width:min(390px,calc(100vw - 36px));max-height:min(72vh,620px);overflow:auto;background:#fff;border:1px solid #d7e1ec;border-radius:15px;box-shadow:0 12px 40px #15263b38;padding:16px;box-sizing:border-box}
      header{display:flex;justify-content:space-between;gap:10px;align-items:flex-start}h2{font-size:17px;margin:0 0 4px}p{font-size:12px;color:#5b6678;margin:5px 0 12px}
      .item{display:grid;grid-template-columns:20px 1fr;gap:8px;padding:10px 0;border-top:1px solid #edf1f5}.item strong{display:block;font-size:12px}.item small{display:block;color:#68758a;font-size:11px;margin-top:3px;overflow-wrap:anywhere}
      button{border:0;border-radius:8px;padding:10px 12px;background:#1769aa;color:white;font-weight:700;cursor:pointer;margin-top:10px}button.secondary{background:#edf3f8;color:#21415e;margin-left:6px}
      .notice{background:#f3f7fb;border-radius:9px;padding:9px;font-size:11px;color:#46566b;margin-top:10px}
      .empty{padding:12px;color:#6b7280;font-size:12px}
    `;
    const panel = document.createElement("section");
    panel.className = "panel";
    const header = document.createElement("header");
    const heading = document.createElement("div");
    const title = document.createElement("h2");
    title.textContent = "SecureID SmartFill";
    const subtitle = document.createElement("p");
    subtitle.textContent = "Review the matches below. Nothing is submitted automatically.";
    heading.append(title, subtitle);
    const close = document.createElement("button");
    close.className = "secondary";
    close.textContent = "Close";
    close.addEventListener("click", () => host.remove());
    header.append(heading, close);
    panel.append(header);

    const pageControls = controls();
    const used = new Set();
    const matches = [];
    for (const control of pageControls) {
      const suggestion = matchField(control, suggestions, used);
      if (!suggestion) continue;
      used.add(suggestion.fieldKey);
      const label = text(control) || control.tagName.toLowerCase();
      matches.push({ control, suggestion, label });
    }

    if (!matches.length) {
      const empty = document.createElement("div");
      empty.className = "empty";
      empty.textContent = "No confident field matches were found. This page may use custom controls or labels. Nothing was changed.";
      panel.append(empty);
    } else {
      const list = document.createElement("div");
      matches.forEach(({ suggestion, label }, index) => {
        const row = document.createElement("label");
        row.className = "item";
        const check = document.createElement("input");
        check.type = "checkbox";
        check.checked = true;
        check.dataset.index = String(index);
        const copy = document.createElement("span");
        const name = document.createElement("strong");
        name.textContent = suggestion.fieldKey.replaceAll(".", " · ");
        const preview = document.createElement("small");
        const value = String(suggestion.value);
        preview.textContent = label + " — " + (SENSITIVE.test(suggestion.fieldKey) ? "••••" + value.slice(-4) : value);
        copy.append(name, preview);
        row.append(check, copy);
        list.append(row);
      });
      panel.append(list);
      const result = document.createElement("div");
      result.className = "notice";
      const apply = document.createElement("button");
      apply.textContent = "Apply selected fields";
      apply.addEventListener("click", () => {
        let applied = 0;
        Array.from(list.querySelectorAll("input[type=checkbox]")).forEach((checkbox) => {
          if (!checkbox.checked) return;
          const entry = matches[Number(checkbox.dataset.index)];
          const target = entry?.control;
          if (!target || !target.isConnected || target.disabled || target.readOnly) return;
          const value = String(entry.suggestion.value);
          if (target instanceof HTMLSelectElement) {
            const option = Array.from(target.options).find((item) =>
              item.value === value || item.textContent.trim().toLowerCase() === value.trim().toLowerCase()
            );
            if (!option) return;
            target.value = option.value;
          } else {
            const proto = target instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
            const setter = Object.getOwnPropertyDescriptor(proto, "value")?.set;
            if (!setter) return;
            setter.call(target, value);
          }
          target.dispatchEvent(new Event("input", { bubbles: true }));
          target.dispatchEvent(new Event("change", { bubbles: true }));
          applied += 1;
        });
        result.textContent = applied + " field(s) filled. Review every value and attached file before continuing.";
      });
      panel.append(apply);
      result.textContent = "Review every value. This assistant does not submit forms or bypass CAPTCHA, OTP, payment, or verification steps.";
      const fileInputs = document.querySelectorAll('input[type="file"]:not(:disabled)').length;
      if (fileInputs) {
        const fileNotice = document.createElement("div");
        fileNotice.className = "notice";
        fileNotice.textContent = fileInputs + " document upload field(s) detected. Use the extension popup to select a document downloaded from SecureID Vault and attach it to the matching field.";
        panel.append(fileNotice);
      }
      panel.append(result);
    }
    shadow.append(style, panel);
    document.documentElement.append(host);
  }

  function listUploadInputs() {
    uploadInputs = Array.from(document.querySelectorAll('input[type="file"]:not(:disabled)'));
    return uploadInputs.map((element, index) => ({
      index,
      label: text(element) || element.getAttribute("title") || "Document upload " + (index + 1),
      accept: element.accept || "PDF, PNG, JPEG",
      multiple: element.multiple
    }));
  }

  function attachUserSelectedFile(message) {
    const target = uploadInputs[Number(message.index)];
    if (!target || !target.isConnected || target.disabled) {
      return { ok: false, message: "Upload field is no longer available. Scan the page again." };
    }
    if (typeof message.base64 !== "string" || message.base64.length > 21 * 1024 * 1024) {
      return { ok: false, message: "Selected document is too large." };
    }
    const allowed = new Set(["application/pdf", "image/png", "image/jpeg"]);
    if (!allowed.has(message.mimeType)) {
      return { ok: false, message: "Only PDF, PNG and JPEG documents are supported." };
    }
        const safeName = String(message.name || "secureid-document").replace(/[^a-zA-Z0-9_. -]/g, "_").slice(0, 180);
    const acceptedTypes = String(target.accept || "").split(",").map((item) => item.trim().toLowerCase()).filter(Boolean);
    const extension = safeName.split(".").pop().toLowerCase();
    const matchesAccept = !acceptedTypes.length || acceptedTypes.some((rule) =>
      rule === message.mimeType ||
      rule === "." + extension ||
      (rule.endsWith("/*") && message.mimeType.startsWith(rule.slice(0, -1)))
    );
    if (!matchesAccept) {
      return { ok: false, message: "The selected file type does not match this upload field's accepted format." };
    }
    try {
      const binary = atob(message.base64);
      const bytes = new Uint8Array(binary.length);
      for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index);
      const file = new File([bytes], safeName, { type: message.mimeType });
      const transfer = new DataTransfer();
      if (target.multiple) {
        Array.from(target.files || []).forEach((existing) => transfer.items.add(existing));
      }
      transfer.items.add(file);
      target.files = transfer.files;
      target.dispatchEvent(new Event("input", { bubbles: true, composed: true }));
      target.dispatchEvent(new Event("change", { bubbles: true, composed: true }));
      return { ok: true };
    } catch {
      return { ok: false, message: "This website rejected programmatic file attachment. Use its normal file picker." };
    }
  }

  chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
    if (message?.type === "SECUREID_SMARTFILL_SCAN") {
      const suggestions = Array.isArray(message.suggestions) ? message.suggestions : [];
      mount(suggestions);
      sendResponse({ ok: true });
      return false;
    }
    if (message?.type === "SECUREID_SMARTFILL_LIST_UPLOADS") {
      sendResponse({ targets: listUploadInputs() });
      return false;
    }
    if (message?.type === "SECUREID_SMARTFILL_ATTACH_FILE") {
      sendResponse(attachUserSelectedFile(message));
      return false;
    }
    return false;
  });
})();
