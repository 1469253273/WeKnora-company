-- A tenant API key created by a logged-in user is that user's personal
-- integration credential. Keep the creator on the key so API-key requests can
-- use the same department and long-term-memory identity as the browser login.
-- Older keys keep the empty default and retain the legacy tenant-level identity.
ALTER TABLE tenant_api_keys
    ADD COLUMN IF NOT EXISTS owner_user_id VARCHAR(64) NOT NULL DEFAULT '';

CREATE INDEX IF NOT EXISTS idx_tenant_api_keys_owner_user
    ON tenant_api_keys(tenant_id, owner_user_id);
