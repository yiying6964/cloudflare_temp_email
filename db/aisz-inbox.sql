-- Optional private console projection. The original message is authoritative.
CREATE TABLE IF NOT EXISTS aisz_inbox (
    mail_id INTEGER PRIMARY KEY REFERENCES raw_mails(id) ON DELETE CASCADE,
    entry_key TEXT NOT NULL,
    sender TEXT NOT NULL,
    subject TEXT NOT NULL,
    preview TEXT NOT NULL,
    attachment_count INTEGER NOT NULL,
    forwarding_account TEXT,
    account_status TEXT NOT NULL,
    account_method TEXT,
    starred INTEGER NOT NULL DEFAULT 0 CHECK (starred IN (0, 1))
);

CREATE INDEX IF NOT EXISTS idx_aisz_inbox_source ON aisz_inbox(forwarding_account, mail_id);

CREATE INDEX IF NOT EXISTS idx_aisz_inbox_starred ON aisz_inbox(mail_id) WHERE starred = 1;

-- Keep overview scans away from the MIME payload and its overflow pages.
CREATE INDEX IF NOT EXISTS idx_aisz_mail_overview ON raw_mails(id, address, created_at, is_unread);
