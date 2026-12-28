ALTER TABLE tenant_api_keys ADD COLUMN owner_user_id VARCHAR(64) NOT NULL DEFAULT '';

CREATE INDEX IF NOT EXISTS idx_tenant_api_keys_owner_user
    ON tenant_api_keys(tenant_id, owner_user_id);
