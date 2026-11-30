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
