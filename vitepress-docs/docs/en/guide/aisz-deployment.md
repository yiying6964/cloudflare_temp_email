# aisz private inbound deployment

This fork deploys main only through manual dispatch of Deploy Backend. Do not enable Upstream Sync.
The web UI and API use mail.aisz.mom; inbound addresses use in.aisz.mom.
Configuration is supplied through BACKEND_TOML. Never commit credentials or enable DEBUG_MODE.

Back up D1 before deployment. Initial deployment runs the idempotent db/schema.sql creation statements;
older existing schemas require the documented upstream migrations.
Sending bindings, OAuth, public registration, visitor mailbox creation, auto-reply, AI, and scheduled cleanup are disabled.
An administrator creates fixed inbound addresses. Keep originals in source mailboxes.
Mail API clients use address JWTs and the site password, never administrator credentials.

Read bodies through /api/parsed_mails and filter by account, service, and the current verification request timestamp.
Test unauthorized access, mailbox isolation, real forwarding, and duplicate/stale codes separately.
Database fixtures are not proof of successful SMTP delivery.

## Forwarding accounts and unified inbox

Forward multiple accounts to `inbox@in.aisz.mom`, retaining originals. No per-account receiving addresses are required.
Register the shared receiving address, original account and label under Manage forwarding account labels. Multiple entries may share a receiving address. The current-page search includes labels and accounts, not other pages.
`GET /admin/forwarding_accounts` lists entries; admin-only `POST /admin/forwarding_accounts` accepts `{address, source, label}` for an existing receiving mailbox. Configuration is stored in D1 settings without migrations or publishing account data in source code.
Admin mail endpoints and `/api/parsed_mails`, `/api/parsed_mail/:id` return `account_label`, `forwarding_account`, `account_status` and `account_method`. Status is identified, unknown or ambiguous; the latter two display Unknown and have null account fields. Mailbox JWT isolation remains, but original accounts sharing one receiving mailbox are not separate security boundaries.
QQ uses its numeric forwarding envelope account after checking the destination and X-QQ-AUTO-FWD marker. Other messages match a unique registered account in To, Cc, Delivered-To, X-Original-To or X-Forwarded-To; conflicting matches remain ambiguous. From and message bodies are never account evidence. Historical messages are classified at read time without modifying them.
This is classification, not authentication or authorization. Headers can be forged. Test each additional provider; BCC, lists and multiple forwarding hops may be unknown or inaccurate.
Add `-Account original@example.com` to the PowerShell code reader (`--account` in Node) to select only identified messages for that account, together with sender, subject and time filters.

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

Windows credentials are protected by current-user DPAPI in the sibling `.private` directory. Never commit it.
Run `deploy/show-access.ps1` locally to view sign-in credentials; do not paste the output into chats or logs.
Run `deploy/read-code.ps1 -Sender 'noreply@example.com' -Subject 'verification' -Since '2026-11-30T08:00:00Z'`.
It reads inbox@in.aisz.mom by default and returns found, not_found, ambiguous, or scan_limit without guessing.
Only 4-8 digit numeric codes (default 6) in plain text and subjects are supported. This is not a universal parser,
does not authenticate the sender, and never follows login links. Poll only while waiting, at 3-10 second intervals with a timeout.
On another machine, set MAIL_API_BASE, MAIL_ADDRESS_JWT and MAIL_SITE_PASSWORD, then run scripts/read-verification-code.mjs.
Tests: `node --test scripts/read-verification-code.test.mjs`.
