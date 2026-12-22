-- Структура базы D1 tickzero-database (выгружена с Cloudflare)

CREATE TABLE profiles (
  id           TEXT PRIMARY KEY,
  user_id      INTEGER NOT NULL,
  kind         TEXT NOT NULL CHECK (kind IN ('player', 'team')),
  data         TEXT NOT NULL,
  username     TEXT NOT NULL,
  status       TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'hidden', 'closed')),
  created_at   INTEGER NOT NULL,
  updated_at   INTEGER NOT NULL,
  published_at INTEGER NOT NULL,
  UNIQUE (user_id, kind)
);

CREATE INDEX profiles_list ON profiles (status, kind, published_at DESC);

CREATE TABLE contacts (
  user_id    INTEGER NOT NULL,
  profile_id TEXT NOT NULL,
  at         INTEGER NOT NULL,
  PRIMARY KEY (user_id, profile_id)
);

CREATE INDEX contacts_recent ON contacts (user_id, at);

CREATE TABLE content (
  id         INTEGER PRIMARY KEY CHECK (id = 1),
  json       TEXT NOT NULL CHECK (json_valid(json)),
  updated_at INTEGER NOT NULL
);
