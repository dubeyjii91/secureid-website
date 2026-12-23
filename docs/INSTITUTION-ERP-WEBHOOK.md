# SecureID institution ERP webhook

SecureID supports inbound SIS/ERP roster synchronization through an institution-scoped signed HTTPS webhook.

## Configure in SecureID

1. Open Institution Management → Departments, Tasks & ERP.
2. Create a connector and choose **Signed webhook**.
3. Enter a random signing secret of at least 32 characters. Keep the same secret in the source ERP.
4. Save the connector. The webhook URL is:

`https://<your-secureid-domain>/api/integration-webhooks/<integration-id>`

The signing secret is encrypted at rest and is never returned by the API.

## Request contract

Send `POST` with `Content-Type: application/json` and these headers:

- `X-SecureID-Timestamp`: Unix timestamp in seconds.
- `X-SecureID-Event-Id`: unique event identifier (maximum 120 characters).
- `X-SecureID-Signature`: `sha256=<hex HMAC>`.

The signature is HMAC-SHA256 using the configured secret over the exact request bytes:

`HMAC_SHA256(secret, timestamp + "." + rawRequestBody)`

Requests more than five minutes from the server clock are rejected. A repeated event ID for the same connector is acknowledged as a duplicate and is not applied twice.

Example payload:

```json
{
  "kind": "students",
  "records": [
    {
      "email": "student@example.edu",
      "student_id": "STU-1001",
      "department": "Computer Science",
      "grade": "B.Tech AIML",
      "academic_year": "2026-27"
    }
  ]
}
```

`kind` must be `students` or `staff`; each event accepts 1–500 records. The optional field map is a JSON object mapping SecureID field names to source ERP field names, for example:

```json
{
  "studentNumber": "student_id",
  "program": "grade",
  "academicYear": "academic_year"
}
```

For staff records, supported fields include `email`, `fullName`, `employeeCode`, `department` and `designation`.

Existing SecureID accounts are linked immediately. If the email has not registered yet, the row is staged and is automatically claimed when that person first signs in to SecureID. Staff receive an institution staff membership; department-specific permissions remain under the institution administrator's control.

## Node.js signing example

```js
import crypto from "node:crypto";

const body = JSON.stringify({
  kind: "students",
  records: [{
    email: "student@example.edu",
    student_id: "STU-1001",
    department: "Computer Science",
    grade: "B.Tech AIML",
    academic_year: "2026-27"
  }]
});
const timestamp = String(Math.floor(Date.now() / 1000));
const eventId = crypto.randomUUID();
const signature = crypto
  .createHmac("sha256", process.env.SECUREID_WEBHOOK_SECRET)
  .update(timestamp + ".")
  .update(body)
  .digest("hex");

await fetch(process.env.SECUREID_WEBHOOK_URL, {
  method: "POST",
  headers: {
    "content-type": "application/json",
    "x-secureid-timestamp": timestamp,
    "x-secureid-event-id": eventId,
    "x-secureid-signature": "sha256=" + signature
  },
  body
});
```

This is a generic inbound webhook adapter. Vendor-specific outbound polling, OAuth authorization flows or proprietary payloads still require the college's ERP vendor API documentation and credentials.
