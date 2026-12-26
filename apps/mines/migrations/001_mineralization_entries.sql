-- Backfill inline mineralization entries for logs that already have
-- log_mineralization lines (mineral + observation level).

UPDATE logs l
SET mineralization_entries = sub.entries
FROM (
  SELECT
    lm.log_id,
    jsonb_agg(
      jsonb_build_object(
        'mineralId', lm.mineral_id,
        'level', COALESCE(NULLIF(BTRIM(lm.observation_level), ''), 'v')
      )
      ORDER BY lm.created_at, lm.id
    )::text AS entries
  FROM log_mineralizations lm
  WHERE lm.deleted = false
  GROUP BY lm.log_id
) sub
WHERE l.id = sub.log_id
  AND COALESCE(l.mineralization_entries, '') IN ('', '[]');
