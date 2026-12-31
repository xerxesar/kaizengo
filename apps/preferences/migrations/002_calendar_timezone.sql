-- Calendar system and display timezone preferences. Empty values fall back to
-- the platform settings defaults.
ALTER TABLE user_preferences ADD COLUMN IF NOT EXISTS calendar TEXT NOT NULL DEFAULT '';
ALTER TABLE user_preferences ADD COLUMN IF NOT EXISTS timezone TEXT NOT NULL DEFAULT '';
