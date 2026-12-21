CREATE TABLE IF NOT EXISTS cove_activity (
  user_id TEXT PRIMARY KEY NOT NULL,
  version TEXT NOT NULL CHECK(length(version) = 36),
  saved TEXT NOT NULL CHECK(json_type(saved) = 'array'),
  submitted TEXT NOT NULL CHECK(json_type(submitted) = 'array'),
  read_notices TEXT NOT NULL CHECK(json_type(read_notices) = 'array'),
  receipt_versions TEXT NOT NULL CHECK(json_type(receipt_versions) = 'object'),
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
) STRICT;

CREATE TABLE IF NOT EXISTS cove_receipt_quota (
  scope TEXT PRIMARY KEY NOT NULL,
  used INTEGER NOT NULL CHECK(used BETWEEN 0 AND 10000)
) STRICT;

-- Each send reserves a slot before contacting WorkOS. Never refund a slot,
-- including on errors. Keep these rows to preserve the beta's lifetime cap.
CREATE TABLE IF NOT EXISTS cove_signup (
  id INTEGER PRIMARY KEY AUTOINCREMENT CHECK (id BETWEEN 1 AND 10000),
  recipient TEXT NOT NULL,
  network TEXT,
  sent_at INTEGER NOT NULL DEFAULT (unixepoch()),
  attempts INTEGER NOT NULL DEFAULT 0 CHECK (attempts BETWEEN 0 AND 5),
  code_mac TEXT
) STRICT;
CREATE INDEX IF NOT EXISTS cove_signup_recipient ON cove_signup (recipient, id);
CREATE INDEX IF NOT EXISTS cove_signup_network ON cove_signup (network, sent_at);
CREATE INDEX IF NOT EXISTS cove_signup_sent ON cove_signup (sent_at);
