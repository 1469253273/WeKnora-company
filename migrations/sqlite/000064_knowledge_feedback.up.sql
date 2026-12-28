CREATE TABLE IF NOT EXISTS knowledge_feedback (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    tenant_id INTEGER NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    user_id VARCHAR(160) NOT NULL DEFAULT '',
    session_id VARCHAR(128) NOT NULL DEFAULT '',
    message_id VARCHAR(128) NOT NULL DEFAULT '',
    query_text TEXT NOT NULL DEFAULT '',
    answer TEXT NOT NULL DEFAULT '',
    rating VARCHAR(16) NOT NULL DEFAULT 'unhelpful',
    reason VARCHAR(32) NOT NULL DEFAULT '',
    comment TEXT NOT NULL DEFAULT '',
    source_titles TEXT NOT NULL DEFAULT '[]',
    status VARCHAR(16) NOT NULL DEFAULT 'open',
    resolution_note TEXT NOT NULL DEFAULT '',
    handled_by VARCHAR(160) NOT NULL DEFAULT '',
    handled_at DATETIME,
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_knowledge_feedback_tenant_status
    ON knowledge_feedback(tenant_id, status, created_at DESC);
