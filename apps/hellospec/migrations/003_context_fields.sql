-- Placement context columns (companyId/projectId/siteId) injected by the
-- engine for every stored model unless disabled via context:.

ALTER TABLE greetings ADD COLUMN IF NOT EXISTS company_id TEXT NOT NULL DEFAULT '';
ALTER TABLE greetings ADD COLUMN IF NOT EXISTS project_id TEXT NOT NULL DEFAULT '';
ALTER TABLE greetings ADD COLUMN IF NOT EXISTS site_id    TEXT NOT NULL DEFAULT '';

CREATE INDEX IF NOT EXISTS idx_greetings_company_id ON greetings (org_id, company_id);
CREATE INDEX IF NOT EXISTS idx_greetings_project_id ON greetings (org_id, project_id);
CREATE INDEX IF NOT EXISTS idx_greetings_site_id    ON greetings (org_id, site_id);

ALTER TABLE topics ADD COLUMN IF NOT EXISTS company_id TEXT NOT NULL DEFAULT '';
ALTER TABLE topics ADD COLUMN IF NOT EXISTS project_id TEXT NOT NULL DEFAULT '';
ALTER TABLE topics ADD COLUMN IF NOT EXISTS site_id    TEXT NOT NULL DEFAULT '';

CREATE INDEX IF NOT EXISTS idx_topics_company_id ON topics (org_id, company_id);
CREATE INDEX IF NOT EXISTS idx_topics_project_id ON topics (org_id, project_id);
CREATE INDEX IF NOT EXISTS idx_topics_site_id    ON topics (org_id, site_id);

ALTER TABLE tags ADD COLUMN IF NOT EXISTS company_id TEXT NOT NULL DEFAULT '';
ALTER TABLE tags ADD COLUMN IF NOT EXISTS project_id TEXT NOT NULL DEFAULT '';
ALTER TABLE tags ADD COLUMN IF NOT EXISTS site_id    TEXT NOT NULL DEFAULT '';

CREATE INDEX IF NOT EXISTS idx_tags_company_id ON tags (org_id, company_id);
CREATE INDEX IF NOT EXISTS idx_tags_project_id ON tags (org_id, project_id);
CREATE INDEX IF NOT EXISTS idx_tags_site_id    ON tags (org_id, site_id);
