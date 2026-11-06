-- Flexible per-user permissions (grant/revoke by key; grow the catalog as needed).
CREATE TABLE IF NOT EXISTS permissions (
  key TEXT PRIMARY KEY,
  description TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS user_permissions (
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  permission TEXT NOT NULL REFERENCES permissions(key) ON DELETE CASCADE,
  granted_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (user_id, permission)
);

CREATE INDEX IF NOT EXISTS idx_user_permissions_permission
  ON user_permissions(permission);

INSERT INTO permissions (key, description) VALUES
  ('admin.access', 'Open /admin'),
  ('words.seed', 'Seed or replace CEFR vocabulary in words')
ON CONFLICT (key) DO NOTHING;

-- Default bootstrap user from 001_init.
INSERT INTO user_permissions (user_id, permission)
SELECT u.id, p.key
FROM users u
CROSS JOIN permissions p
WHERE u.username = 'admin'
  AND p.key IN ('admin.access', 'words.seed')
ON CONFLICT DO NOTHING;
