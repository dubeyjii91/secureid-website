# Universal SmartFill

SmartFill is a consent-scoped form assistant available in the authenticated SecureID workspace. It reads encrypted My Identity profile fields and encrypted manual fields, discovers editable native form controls, and lets the user map approved suggestions by stable field key. Each form/workflow has an independent consent context.

## Consent, review and submission protection

- The user selects both source(s) and exact field keys before granting consent.
- Consent can be revoked for the current form context. Revocation also invalidates any outstanding review session.
- Suggestions are validated and conflicts are marked ambiguous. My Identity values are unverified; manually saved values and Vault OCR fields are user-confirmed only after the user edits/selects them. OCR or file integrity is never presented as government verification.
- Confidence is rule/source based (0.90 for available My Identity values and 1.00 for user-saved manual values), not an AI/OCR confidence score. Suggestions below 0.85 are withheld.
- Applying a suggestion tags only the target native form. Editing the form clears its review token.
- The user must acknowledge the review after values are applied. The server issues a random, 15-minute, form-scoped review token and stores only its SHA-256 hash.
- Mutating API requests made from a tagged native form carry the form ID and review token. The API middleware rejects missing, invalid, expired or superseded tokens with HTTP 409 and `SMARTFILL_REVIEW_REQUIRED`. A successful request is recorded as a value-free `submitted` audit event.
- This review token is a short-lived review attestation, not a general authorization grant. Existing authentication, MFA, CSRF, wallet-unlock and route-specific authorization checks still apply.
- SmartFill never presses submit or submits a form on the user's behalf.

## Data and privacy

- All SmartFill API reads/writes require authentication and MFA. Sensitive read/write operations also require the wallet to be unlocked.
- Values are encrypted with SecureID's existing server-side document encryption key before being stored. Vault OCR values are encrypted per user, source document and field key. Raw OCR text and field values are never written to the SmartFill audit log.
- Server-side PDF/image text extraction is rate-limited, requires authentication, MFA, an unlocked wallet and ownership of the source document. The encrypted stored image is decrypted only for the request; a private temporary directory/file is removed in a `finally` cleanup. OCR output is returned with `Cache-Control: no-store` and is not persisted automatically.
- OCR supports PDF, JPEG, PNG and WebP. Text-based PDFs use the PDF text layer; scanned PDFs render only the first five pages for English/Hindi Tesseract OCR. Only fields explicitly selected, edited and confirmed by the user are encrypted for later SmartFill suggestions.
- Audit records contain only user/form identifiers, stable field keys, source identifiers and timestamps.
- Aadhaar and government ID values are masked in the suggestion UI. The full value is used in the selected browser form only when the user explicitly selects and applies that field.
- Invalid email, phone, date, age, Aadhaar, PAN, passport, postal-code and year values are rejected or marked invalid.

## Current source coverage and limitations

- My Identity: name, date of birth, age, email, phone, full address, institution, SecureID identity ID, student ID and government ID, when those profile values exist.
- Manual SmartFill vault: up to 40 encrypted personal, address, identity, education, professional or custom key/value fields.
- Document Vault: image OCR candidates can be extracted into a temporary browser review, corrected by the user and saved as encrypted per-document SmartFill data. OCR is only available for JPEG, PNG and WebP images; PDF OCR is not enabled. There is no AI confidence score, and OCR does not establish document authenticity.
- Parent Portal is currently read-only and has no parent-facing editable form controls. Scholarship and institutional form contexts can use a distinct consent ID within the College workspace.

## API

- `GET /api/smartfill/schema`
- `POST /api/smartfill/consent` with `formId`, `fields`, `sources` and `consent=true`
- `GET /api/smartfill/suggestions?formId=...`
- `PUT /api/smartfill/data` with encrypted manual fields
- `POST /api/smartfill/review` returns a short-lived `reviewToken`
- `PUT /api/smartfill/document-data` saves only explicitly reviewed, corrected Vault OCR fields as encrypted values
- `DELETE /api/smartfill/document-data/:documentId` removes the saved OCR fields for that source image
- `POST /api/documents/:id/ocr` temporarily extracts PDF/image text after checking ownership, MFA, wallet unlock, content signature and size
- `DELETE /api/smartfill/consent/:formId` revokes consent and associated review sessions

Mutating requests use SecureID same-origin/CSRF protection. The client attaches review headers only when the active form has been tagged by applying SmartFill data.


## Third-party browser assistant

The optional Chrome Manifest V3 extension in `browser-extension/` extends SmartFill to third-party pages without requiring those websites to add a SecureID integration button.

- The user first connects the extension from an authenticated SecureID tab.
- The user separately confirms browser sharing after reviewing eligible SmartFill suggestions.
- The extension receives only those approved field/value pairs and holds them in browser-session storage for at most 15 minutes.
- On a third-party page, the user explicitly invokes the extension. It scans visible, editable native controls, proposes conservative field matches, and waits for the user to select which values to apply.
- Password, OTP, CAPTCHA, payment, bank, PIN, file, checkbox and radio controls are excluded from automatic filling. The extension never submits forms or sends page contents back to SecureID.
- The extension uses the browser's active-tab permission and injects its scanner only after a user click. It does not continuously read all visited pages.

### Current browser-assistant boundary

The first extension release fills supported text, date, email, telephone, number and select controls. It detects file upload controls but does not set a file picker selection. Users must download the chosen file from SecureID Vault and attach it manually. A later file-transfer stage must use an explicit user-selected file and supported extension APIs; a QR code or share URL alone cannot populate a third-party file input. Custom controls, cross-origin embedded forms, and pages that block extension injection may need manual handling.
