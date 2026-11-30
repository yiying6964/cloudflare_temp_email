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

## Local use

Windows credentials are protected by current-user DPAPI in the sibling `.private` directory. Never commit it.
Run `deploy/show-access.ps1` locally to view sign-in credentials; do not paste the output into chats or logs.
Run `deploy/read-code.ps1 -Sender 'noreply@example.com' -Subject 'verification' -Since '2026-11-30T08:00:00Z'`.
It reads inbox@in.aisz.mom by default and returns found, not_found, ambiguous, or scan_limit without guessing.
Only 4-8 digit numeric codes (default 6) in plain text and subjects are supported. This is not a universal parser,
does not authenticate the sender, and never follows login links. Poll only while waiting, at 3-10 second intervals with a timeout.
On another machine, set MAIL_API_BASE, MAIL_ADDRESS_JWT and MAIL_SITE_PASSWORD, then run scripts/read-verification-code.mjs.
Tests: `node --test scripts/read-verification-code.test.mjs`.
