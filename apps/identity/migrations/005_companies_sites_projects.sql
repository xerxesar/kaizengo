-- identity.company / identity.site / identity.project (+ project_site junction)

CREATE TABLE IF NOT EXISTS companies (
    id         TEXT PRIMARY KEY,
    org_id     TEXT NOT NULL,
    author_id  TEXT NOT NULL,
    deleted    BOOLEAN NOT NULL DEFAULT false,
    created_at TIMESTAMPTZ NOT NULL,
    updated_at TIMESTAMPTZ NOT NULL,
    name       TEXT NOT NULL DEFAULT '',
    slug       TEXT NOT NULL DEFAULT ''
);
CREATE INDEX IF NOT EXISTS idx_companies_org ON companies(org_id, updated_at DESC);

CREATE TABLE IF NOT EXISTS sites (
    id         TEXT PRIMARY KEY,
    org_id     TEXT NOT NULL,
    author_id  TEXT NOT NULL,
    deleted    BOOLEAN NOT NULL DEFAULT false,
    created_at TIMESTAMPTZ NOT NULL,
    updated_at TIMESTAMPTZ NOT NULL,
    name       TEXT NOT NULL DEFAULT '',
    type       TEXT NOT NULL DEFAULT 'office',
    company_id TEXT,
    address    TEXT NOT NULL DEFAULT '',
    project_id TEXT NOT NULL DEFAULT '',
    site_id    TEXT NOT NULL DEFAULT ''
);
CREATE INDEX IF NOT EXISTS idx_sites_org ON sites(org_id, updated_at DESC);
CREATE INDEX IF NOT EXISTS idx_sites_company_org ON sites(org_id, company_id);

CREATE TABLE IF NOT EXISTS projects (
    id         TEXT PRIMARY KEY,
    org_id     TEXT NOT NULL,
    author_id  TEXT NOT NULL,
    deleted    BOOLEAN NOT NULL DEFAULT false,
    created_at TIMESTAMPTZ NOT NULL,
    updated_at TIMESTAMPTZ NOT NULL,
    name       TEXT NOT NULL DEFAULT '',
    code       TEXT NOT NULL DEFAULT '',
    status     TEXT NOT NULL DEFAULT 'planned',
    company_id TEXT,
    site_id    TEXT NOT NULL DEFAULT ''
);
CREATE INDEX IF NOT EXISTS idx_projects_org ON projects(org_id, updated_at DESC);
CREATE INDEX IF NOT EXISTS idx_projects_company_org ON projects(org_id, company_id);

-- project.siteIds junction (engine many2many convention)
CREATE TABLE IF NOT EXISTS project_site_ids_rel (
    org_id   TEXT NOT NULL,
    left_id  TEXT NOT NULL,
    right_id TEXT NOT NULL,
    PRIMARY KEY (org_id, left_id, right_id)
);
CREATE INDEX IF NOT EXISTS idx_project_site_ids_rel_right ON project_site_ids_rel(org_id, right_id);
