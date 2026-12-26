# Account-scoped code API

`POST https://codes.aisz.mom/v1/code` is served by the separate `aisz-code-api` Worker. It issues only SELECT queries against the existing D1 mail table, has no email handler or send channel, and does not update read status or deploy/replace `aisz-mail`.

Each random 256-bit token authorizes exactly one original account and one internal receiving address. No site/admin password or shared-inbox JWT is needed. Only SHA-256 token hashes and scope policies are stored in the cloud. Initial tokens expire after 90 days and can be revoked/rotated individually.

## Request

Only `account` is required for the latest code. With both legacy sender and subject filters, an unlabelled subject reference is excluded from numeric fallback when a code is explicitly identified in the body. Labelled subjects and competing body codes still participate in ambiguity checks.

The reader accesses originals without waiting for the admin summary index. A valid checkpoint request before its time gate returns `not_found` without scanning the database, and pre-existing IDs are excluded before loading bodies. Account, forwarding marker, time, site and ambiguity checks still apply.

Only `account` and that account's Bearer token are required. By default, the API returns the code from the newest verification email received in the last 10 minutes; the caller need not know its sender or subject. Keep the token in trusted backend configuration, never public browser JavaScript, URLs or logs.

```bash
curl 'https://codes.aisz.mom/v1/code' \
  -H "Authorization: Bearer $CODE_API_TOKEN" \
  -H 'Content-Type: application/json' \
  --data '{"account":"your-account@qq.com"}'
```

Account must match the token. `sender`, `subject`, and `since` are all optional; omitted, blank or null values add no filter. When provided, sender is an exact email address and subject is a case-insensitive substring. Use these filters when multiple services send codes concurrently: the API cannot infer which service you are logging into.

Existing parameter combinations remain supported, selecting the newest verification email that matches them:

```json
{"account":"your-account@qq.com","sender":"noreply@example.com","subject":"verification","since":"2026-12-03T02:00:00Z"}
```

The timestamp is only an example. Optionally record a timezone-qualified ISO `since` before triggering a code to exclude earlier messages. Without it, query the last 10 minutes. Optional `max_age_seconds` defaults to 600 and accepts 30-1800; an explicit since cannot precede now by more than 30 minutes. The later cutoff applies. Mail age is not proof that a third-party code remains unused, unrevoked or valid. Repeated reads do not consume codes or delete messages.

Different codes across emails select the newest received email; IDs break same-second ties in favor of the latest stored message. Conflicting codes within that newest email return `ambiguous`, without falling back to an older code. Without both sender and subject filters, a verification-code cue is required so ordinary order numbers do not become codes. Full legacy filters retain their numeric fallback. The local `read-code.ps1` / `read-verification-code.mjs` reader retains strict filters and cross-message ambiguity handling.

Optional `digits` strictly selects a length of 4-12; omitting it enables cue-based length detection. `format` accepts `auto` (default), `numeric`, `mixed`, or `letters`, using the same extractor as local scripts.

```json
{"status":"found","account":"your-account@qq.com","code":"A1b2C3","received_at":"2026-12-03 02:00:05"}
```

The example code is fictitious. Received time is UTC. No subjects, bodies, attachments, mail IDs or other accounts' candidates are returned.

| HTTP | Status | Action |
| --- | --- | --- |
| 200 | found | Use code |
| 200 | not_found | Retry after retry_after (5 seconds), with an overall timeout |
| 400 / 415 | invalid_request / invalid_json / invalid_content_type | Correct JSON, filters and timestamp |
| 401 | unauthorized | Invalid, expired or revoked token |
| 403 | account_not_allowed | Use the token assigned to this account |
| 409 | ambiguous | Multiple codes in the newest matching email; specify a known format/length or request a new code, never guess |
| 413 | request_too_large | JSON limit is 4 KB |
| 422 | scan_limit | Narrow since |
| 429 | rate_limited | Wait for Retry-After |
| 500 / 503 | internal_error / unavailable | Stop rapid retries and check the service |

## Strict Lookup For Automated Registration

Legacy account-only calls remain compatible. Before sending a verification email,
call `POST /v1/code/checkpoint` with the same Bearer token and
`{"account":"your-account@qq.com","site_origin":"https://api.example.com"}`.
It returns `status: "checkpoint"`, `checkpoint`, `account`, `site_origin`,
`not_before`, `expires_at` and `server_time`. The encrypted five-minute checkpoint
binds the policy, account, exact site origin and highest existing mail ID. Wait at
least `not_before - server_time` before asking the target site to send its code.

Then query `/v1/code` with that unchanged `checkpoint` and `site_origin`.
Only later IDs with receipt and original Date timestamps at or after `not_before`
qualify. The sender domain must exactly equal the site's hostname, or mail text/HTML
must contain an HTTPS link with the exact site origin. No parent-domain, brand or
display-name guessing, and no fetching mail links. For templates without either
signal, explicitly supply both exact `sender` and `subject` keyword as the mapping.
Missing dates, a behind-clock sender, or unproven correlation return `not_found`
rather than falling back to old mail.

Strict success adds `site_origin`, `sent_at` and an opaque `message_id`, stable
within the same policy without exposing database IDs. Clients must durably claim
that identity together with the task/code transition; repeat reads do not grant
permission to register again. Different codes across matching fresh messages return
`409 ambiguous`, not the latest code. Invalid, cross-origin or expired checkpoints
return `400 invalid_checkpoint`. Nothing is consumed, modified or sent by this API.
Serialize email requests per mailbox, poll every five seconds for at most two
minutes, and never automatically resend or repeat registration after a timeout.

## Boundaries

The API requires QQ forwarding-envelope markers or a Gmail source/destination forwarding pair. To/Cc/Delivered-To-only attribution accepted for UI classification is insufficient here. Unknown or conflicting sources never supply codes. Headers are not cryptographic proof of source-account identity; do not use this classification to authorize payments or authenticate the original account. Tokens strictly constrain the declared account/receiving address and cannot invoke the mail application's admin, raw-mail, list or send APIs.

Each query checks at most 50 recent messages and 1 MiB total raw/decompressed text. Excess returns scan_limit, never partial results. Time-indexed queries avoid scanning full history. Limits are 30 requests/minute/token and 60/minute/IP using Cloudflare's location-scoped, approximate counters, not an exact global billing limit. Poll only while waiting, about every 5 seconds for up to 2 minutes. Cloudflare account and D1 quotas are still shared with inbound mail.

No cross-origin browser API, response caching, token/body logging, scheduled task, auto-update, new database table or database migration is enabled.

## Local access and operations

Tokens are DPAPI-encrypted for the current Windows user in sibling `.private/code-api-tokens.clixml`. The display command below reveals the token locally; do not paste its output into chats or logs.

```powershell
.\deploy\show-code-api-access.ps1 -Account 'your-account@qq.com'
.\deploy\call-code-api.ps1 -Account 'your-account@qq.com'
$since = [DateTimeOffset]::Now.ToString('o') # Optional: before requesting a code
.\deploy\call-code-api.ps1 -Account 'your-account@qq.com' -Sender 'noreply@example.com' -Subject 'verification' -Since $since
```

Issue/add using `deploy/prepare-code-api-secrets.ps1 -Accounts 'your-account@qq.com'`. Existing active tokens are reused unless `-Rotate` is specified. Revoke one with `-RevokeId twelveHexId`. The helper updates the encrypted local file and GitHub CODE_API_POLICIES Secret; manually dispatch `Deploy Aisz Code API` to apply issuance, revocation or rotation in production:

```powershell
gh workflow run code_api_deploy.yaml --repo yiying6964/cloudflare_temp_email --ref main
```

Expiry is checked on every request. Tests: `node --test scripts/read-verification-code.test.mjs scripts/code-api.test.mjs`, Worker lint and Wrangler dry-run using the isolated configuration.
