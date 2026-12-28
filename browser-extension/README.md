# SecureID Universal SmartFill browser assistant

This is a Manifest V3 Chrome extension for user-triggered assistance on third-party websites. It is intentionally not a website integration button: the extension runs only after the user invokes it on the active tab.

## Load the extension

1. Open `chrome://extensions`.
2. Enable Developer mode.
3. Choose **Load unpacked** and select this `browser-extension` folder.
4. Keep SecureID open in another tab and sign in normally.

## Connect and use

1. Open the SecureID SmartFill panel on the authenticated SecureID website.
2. Open the extension popup on that SecureID tab and choose **Connect this SecureID tab**.
3. In SecureID, select sources and fields, grant consent, and choose **Get suggestions**.
4. Check the additional browser-sharing consent and choose **Send approved data to browser assistant**.
5. Open the third-party form, open the extension popup, and choose **Scan and fill this website**.
6. Review every suggested match, select the fields to apply, and inspect the completed form yourself.
7. For a document upload, download the file from SecureID Vault, open the extension on the destination page, choose **Find document upload fields**, select the matching upload field, choose the downloaded PDF/PNG/JPEG, and click **Attach selected document**. The extension attaches only the file you explicitly selected.

## Security boundaries

- The extension requests only `activeTab`, `scripting`, and `storage`; it does not continuously read every website.
- It injects its form scanner only after the user clicks the extension action.
- Only eligible suggestions are exported after a separate, explicit browser-sharing confirmation.
- Exported values are held in `chrome.storage.session` for at most 15 minutes and are cleared when the browser session ends.
- Password, OTP, CAPTCHA, payment, bank, PIN, file, checkbox, and radio controls are excluded from automatic field matching.
- The extension never clicks Submit, bypasses CAPTCHA/OTP, or performs payments.
- It does not send form contents or page data back to SecureID.
- File attachment requires the user to select a local file (for example, a file just downloaded from SecureID Vault). The extension supports PDF/PNG/JPEG files up to 15 MB and uses the page's native file input; websites may still reject scripted assignment, in which case use the normal file picker.

## Current first-release boundary

This release assists with matching and filling supported text, date, email, telephone, number, and select fields. For file uploads, users download a document from SecureID Vault, select the matching upload field in the extension, choose the local file, and click **Attach selected document**. PDF, PNG and JPEG files up to 15 MB are supported. Custom controls, cross-origin embedded forms, and sites that block extension injection may require manual entry.

Directly setting a file picker from a website is blocked by browser security. The extension therefore requires an explicit user-selected local file and uses browser extension APIs to attach it to a compatible file input. It cannot fetch private Vault documents by share URL or silently select files. Some sites reject this operation and require the normal file picker.
