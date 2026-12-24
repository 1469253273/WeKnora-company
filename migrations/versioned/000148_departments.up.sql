-- Department tree and employee assignments.
--
-- A department owns one shared space (organizations.id) so department members
-- can see knowledge bases shared into their own department and every ancestor
-- department. Department members do not need explicit org membership rows:
-- access is derived from department_members at request time.
CREATE TABLE departments (
    id               VARCHAR(36) PRIMARY KEY,
    name             VARCHAR(255) NOT NULL,
    parent_id        VARCHAR(36) NOT NULL DEFAULT '',
    organization_id  VARCHAR(36) NOT NULL DEFAULT '',
    sort_order       INTEGER NOT NULL DEFAULT 0,
    created_at       TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at       TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX idx_departments_parent_id ON departments (parent_id);
CREATE UNIQUE INDEX idx_departments_organization_id ON departments (organization_id)
    WHERE organization_id <> '';

CREATE TABLE department_members (
    id             VARCHAR(36) PRIMARY KEY,
    department_id  VARCHAR(36) NOT NULL REFERENCES departments(id) ON DELETE CASCADE,
    user_id        VARCHAR(36) NOT NULL,
    created_at     TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at     TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX idx_department_members_department_id ON department_members (department_id);
CREATE UNIQUE INDEX idx_department_members_user_id ON department_members (user_id);
