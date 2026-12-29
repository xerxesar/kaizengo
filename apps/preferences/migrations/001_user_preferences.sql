-- Per-user display and language preferences. Missing rows fall back to the
-- platform defaults configured in the settings app.

CREATE TABLE IF NOT EXISTS user_preferences (
    org_id       TEXT NOT NULL,
    user_id      TEXT NOT NULL,
    locale       TEXT NOT NULL DEFAULT '',
    menu_display TEXT NOT NULL DEFAULT 'top',
    theme        TEXT NOT NULL DEFAULT 'modern-dark',
    updated_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
    PRIMARY KEY (org_id, user_id)
);
