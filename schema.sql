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
