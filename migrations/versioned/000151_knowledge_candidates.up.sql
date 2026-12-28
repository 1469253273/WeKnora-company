-- Pending knowledge notes awaiting human review. Approved candidates become
-- ordinary manual knowledge documents; pending/rejected rows are never
-- retrieved or embedded.
CREATE TABLE IF NOT EXISTS knowledge_candidates (
    id BIGSERIAL PRIMARY KEY,
    tenant_id INTEGER NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    user_id VARCHAR(160) NOT NULL DEFAULT '',
    source_type VARCHAR(24) NOT NULL DEFAULT 'auto_archive',
    source_session_id VARCHAR(128) NOT NULL DEFAULT '',
    source_message_id VARCHAR(128) NOT NULL DEFAULT '',
    feedback_id BIGINT NOT NULL DEFAULT 0,
    title VARCHAR(300) NOT NULL DEFAULT '',
    content TEXT NOT NULL DEFAULT '',
    target_knowledge_base_id VARCHAR(64) NOT NULL DEFAULT '',
    dedupe_key VARCHAR(64) NOT NULL DEFAULT '',
    status VARCHAR(16) NOT NULL DEFAULT 'pending',
    knowledge_id VARCHAR(64) NOT NULL DEFAULT '',
    review_note TEXT NOT NULL DEFAULT '',
    reviewed_by VARCHAR(160) NOT NULL DEFAULT '',
    reviewed_at TIMESTAMP,
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_knowledge_candidates_tenant_status
    ON knowledge_candidates(tenant_id, status, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_knowledge_candidates_dedupe
    ON knowledge_candidates(tenant_id, dedupe_key);
