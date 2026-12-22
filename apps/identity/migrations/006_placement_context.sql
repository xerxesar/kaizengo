-- Placement context columns for org units and memberships. Empty string means
-- the record is unbound and shared across all companies/sites/projects.

ALTER TABLE org_units ADD COLUMN IF NOT EXISTS company_id TEXT NOT NULL DEFAULT '';
ALTER TABLE org_units ADD COLUMN IF NOT EXISTS project_id TEXT NOT NULL DEFAULT '';
ALTER TABLE org_units ADD COLUMN IF NOT EXISTS site_id    TEXT NOT NULL DEFAULT '';

CREATE INDEX IF NOT EXISTS idx_org_units_company_id ON org_units (org_id, company_id);
CREATE INDEX IF NOT EXISTS idx_org_units_project_id ON org_units (org_id, project_id);
CREATE INDEX IF NOT EXISTS idx_org_units_site_id    ON org_units (org_id, site_id);

ALTER TABLE memberships ADD COLUMN IF NOT EXISTS company_id TEXT NOT NULL DEFAULT '';
ALTER TABLE memberships ADD COLUMN IF NOT EXISTS project_id TEXT NOT NULL DEFAULT '';
ALTER TABLE memberships ADD COLUMN IF NOT EXISTS site_id    TEXT NOT NULL DEFAULT '';

CREATE INDEX IF NOT EXISTS idx_memberships_company_id ON memberships (org_id, company_id);
CREATE INDEX IF NOT EXISTS idx_memberships_project_id ON memberships (org_id, project_id);
CREATE INDEX IF NOT EXISTS idx_memberships_site_id    ON memberships (org_id, site_id);
