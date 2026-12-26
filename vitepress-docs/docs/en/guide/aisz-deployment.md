# aisz private inbound deployment

This fork deploys main only through manual dispatch of Deploy Backend. Do not enable Upstream Sync.
The web UI and API use mail.aisz.mom; inbound addresses use in.aisz.mom.
Non-sensitive configuration comes from `deploy/aisz.wrangler.toml`. The GitHub Secret
`MAIL_RUNTIME_SECRETS` supplies JWT_SECRET, PASSWORDS and ADMIN_PASSWORDS as encrypted
Worker secret bindings during deployment. BACKEND_TOML and credential-printing debug
mode are no longer used. Moving bindings does not rotate passwords or JWT credentials.

Back up D1 before deployment. Empty databases are initialized from db/schema.sql.
The deploy script checks every required table/index definition before writing a missing
db_version stamp. Structural mismatches or a different existing version stop deployment;
never replace a migration with a version edit. Install locked dependencies and run
post-deploy authentication/mailbox checks. Older schemas require reviewed migrations.
Sending bindings, OAuth, public registration, visitor mailbox creation, auto-reply, AI, and scheduled cleanup are disabled.
An administrator creates fixed inbound addresses. Keep originals in source mailboxes.
Mail API clients use address JWTs and the site password, never administrator credentials.

Read bodies through /api/parsed_mails and filter by account, service, and the current verification request timestamp.
Test unauthorized access, mailbox isolation, real forwarding, and duplicate/stale codes separately.
Database fixtures are not proof of successful SMTP delivery.

## Operations checks

- The database panel's `free` selection only controls capacity display, not billing.
- Scheduled cleanup, mailbox expiry and public registration remain disabled. Unknown receiving addresses are rejected.
- Failed writes or missing mail IDs explicitly reject inbound mail and stop subsequent forwarding/notifications instead of silently accepting unsaved messages. This does not promise automatic retries.
- `deploy/prepare-secrets.ps1` uploads existing local credentials. PASSWORDS and ADMIN_PASSWORDS must be JSON array strings inside the runtime secret bundle. Do not regenerate credentials to fix display issues.
- Run `node --test scripts/aisz-deploy.test.mjs scripts/private-inbox.test.mjs scripts/read-verification-code.test.mjs scripts/code-api.test.mjs scripts/receive-email-entry.test.mjs e2e/unit/tests/receive-storage.test.mjs`, `pnpm --dir worker typecheck`, Worker lint, frontend tests and the frontend build. Miniflare delivers local email events to an ephemeral D1 without sending mail to a provider.
- `scripts/aisz-health.mjs` reads MAIL_RUNTIME_SECRETS from the environment and outputs only schema/count/status evidence, never credentials or message contents.
- This audit's database snapshot is in sibling `.private/mail-audit-20261202/part-*.dpapi`. Decrypt each part using the current Windows user's DPAPI and concatenate in filename order to recover schema/data JSON. This is a local backup, not off-site disaster recovery. No scheduled backup is enabled.
- D1 mail storage is not unlimited attachment archiving. Large messages can hit row-size limits; complete large-attachment archiving needs a separately reviewed object-storage design, not silently stripping attachments.
- Gmail spam is not guaranteed to forward. Multiple recipients, BCC and repeated forwarding can make source classification unknown; account labels are not authentication.

## Forwarding accounts and unified inbox

Forward multiple accounts to `inbox@in.aisz.mom`, retaining originals. No per-account receiving addresses are required.
Source detection needs no registration; enable forwarding at the original provider (QQ, Gmail, etc.) as before. Open an identified message and choose Edit label to set an optional nickname. An empty label or one matching the address displays only the address.

The template enables `ENABLE_PRIVATE_INBOX`, `ENABLE_INBOX_ON_RECEIVE` and `ENABLE_MAIL_READ_STATUS`. Back up D1 before manual deployment. After validating the main schema the script applies `db/aisz-inbox.sql` to add missing objects without rebuilding the mail database. The [private inbox](./feature/private-inbox.md) at `/admin` searches indexed summaries across pages; `/admin?view=classic` retains the original current-page filter. Verify the original count and forwarding settings, then open the inbox to check progress. Deployment health checks neither populate summaries nor replace an external delivery test.

The template keeps `ENABLE_MAIL_GZIP=false`, does not recompress history and does not enable cleanup. The displayed limit is the admin preference, not a billing change. Mail and code Workers have separate manual workflows.

`GET /admin/forwarding_accounts` lists saved labels; admin-only `POST /admin/forwarding_accounts` accepts `{address, source, label}` for an existing receiving mailbox. Omit label or send an empty string to clear it without disabling forwarding or detection. Labels remain in D1 settings without migrations; existing configuration is retained and account data is never published in source code. Unknown messages have no manual source override.
Admin mail endpoints and `/api/parsed_mails`, `/api/parsed_mail/:id` return `account_label`, `forwarding_account`, `account_status` and `account_method`. Status is identified, unknown or ambiguous; the latter two display Unknown and have null account fields. Mailbox JWT isolation remains, but original accounts sharing one receiving mailbox are not separate security boundaries.
QQ uses its numeric forwarding envelope account after checking the destination and X-QQ-AUTO-FWD marker, independently of labels. Next, a destination-matched X-Forwarded-For / X-Forwarded-To pair identifies the source (verified with Gmail); multi-hop or conflicting evidence is not guessed. Other messages use a unique Delivered-To / X-Original-To original delivery address, then a unique To / Cc recipient. Direct mail to the hub is not attributed to another Cc recipient. From, display names, bodies and the label registry never select a source. Historical messages are classified at read time without modifying them.
This is classification, not authentication or authorization. Headers can be forged. Test each additional provider; BCC, lists and multiple forwarding hops may be unknown or inaccurate.
Add `-Account original@example.com` to the PowerShell code reader (`--account` in Node) to select only identified messages for that account, together with sender, subject and time filters.
Regression checks: `pnpm --dir frontend test src/utils/__tests__/forwarding-account.test.js src/components/__tests__/mail-account.test.js`. These cover registration-free detection, ambiguity, optional labels, duplicate display and editor failure, and also run during manual deployment. After deployment, check desktop/mobile mail details and label editing, and verify preserved messages, labels and routing rules.

## Unified entry

`https://hub.aisz.mom` is a standalone static portal in `portal/`, deployed as `aisz-hub`. It links to `https://mail.aisz.mom/admin` and `https://vault.aisz.mom/#/vault` in new tabs with separate authentication.
The portal is navigation, not single sign-on or a combined data view. It stores no credentials, has no database bindings, and loads no JavaScript, third-party fonts or analytics. CSP blocks scripts, connections and embeds. Links do not pass referrers or opener access. The landing page is public because it contains navigation only; application access controls are unchanged.
`Deploy Aisz Hub` is manual-only and uses the existing CF deployment Secret. It deploys only the hub, not mail or vault. Run `node --test portal/portal.test.mjs` for checks and `wrangler dev --config portal/wrangler.toml` for local preview.

## Separate vault

`Deploy Aisz Vault` is a manual-only workflow that checks out pinned `yiying6964/warden-worker` source and deploys `vault.aisz.mom` with a separate `aisz-vault` database.
It reuses the existing CF deploy permission and dedicated `VAULT_D1_DATABASE_ID`, `VAULT_JWT_SECRET`, `VAULT_JWT_REFRESH_SECRET`, and `VAULT_ALLOWED_EMAILS` Secrets. It does not trigger mail deployment.
Each deployment closes registration by default; open it briefly for owner provisioning and close it afterward. The master password is never stored in GitHub. See the source repository's `docs/aisz-deployment.md` for recovery and limitations.

## Local credentials and code reader

Vault login email changes use time-limited operator approval without outbound mail.
The separate Worker's `EMAIL_CHANGE_GRANT` secret scopes the user, old/new emails,
current security stamp, expiry and one-time code hash. The client rewraps the user key
using the existing master password; the backend atomically updates authentication
and email without modifying vault ciphertext. Deployment patches the UI delivery
instruction. Remove approval after use and verify new-email login, existing item
decryption and counts. Registration stays closed. See the vault source's
`docs/aisz-deployment.md` for the operator procedure.

Other software can use the separate [account-scoped code API](./feature/code-api.md) at `https://codes.aisz.mom/v1/code`. Its scoped token replaces the site password/mailbox JWT for this endpoint only; existing mail APIs and local scripts remain available.

Windows credentials are protected by current-user DPAPI in the sibling `.private` directory. Never commit it.
Run `deploy/show-access.ps1` locally to view sign-in credentials; do not paste the output into chats or logs.
Run `deploy/read-code.ps1 -Sender 'noreply@example.com' -Subject 'verification' -Since '2026-11-30T08:00:00Z'`.
It reads inbox@in.aisz.mom by default and returns found, not_found, ambiguous, or scan_limit without guessing.
Default `-Format auto` supports numeric, cue-adjacent mixed letter/digit codes and the observed ten-uppercase-letter template, preserving case and leading zeroes. Different candidates still return ambiguous. Plaintext is preferred; HTML-only bodies use inert text extraction without script execution, image loading or link navigation. Ordinary words, unlabelled mixed/alphabetic identifiers, URLs and email addresses are not code evidence for those formats.
Omitting `-Digits` now infers 4-12 characters only beside explicit code cues; separated individual digits (spaces, newlines or HTML cells) are joined only after such a cue. Unlabelled numeric codes keep the six-digit fallback. Explicit `-Digits 6` remains strict and never takes part of a longer code. The supported explicit length range is now 4-12 characters. Use `-Format numeric` for digits only, `-Format mixed` for letters plus digits, or explicitly `-Format letters -Digits length` for other alphabetic formats. Node CLI uses `--format` / `--digits`; module callers use `format` / `digits`.
Existing commands and account/sender/subject/time filters remain valid. Unlabelled digit cells, multi-digit groups and hyphen-separated codes are not guessed. This is not universal parsing or sender authentication and does not log in automatically.
QQ sample inspection uses search previews and already-read messages without changing unread status. Regression templates cover separated digits, ten letters, bilingual login codes, security codes, 2FA subjects, temporary registration and mixed codes. Codes, identities and unrelated details in tests are synthetic replacements; original mail and live credentials are never committed.
Extraction rules in `shared/verification-code.mjs` are shared by the local reader and dedicated code Worker. Local script edits take effect immediately; cloud updates require manual Deploy Aisz Code API dispatch and never deploy the mail Worker or change forwarding. Poll only while waiting, at 3-10 second intervals with a timeout.
On another machine, set MAIL_API_BASE, MAIL_ADDRESS_JWT and MAIL_SITE_PASSWORD, then run scripts/read-verification-code.mjs.
Tests: `node --test scripts/read-verification-code.test.mjs`.
