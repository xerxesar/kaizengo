-- borehole.holeNumber was replaced by the independent code/name sequences.
-- The old column's default value makes every second modern insert collide on
-- its legacy unique index, so remove both the constraint/index and the column.
ALTER TABLE mines.boreholes DROP CONSTRAINT IF EXISTS uidx_boreholes_hole_number;
DROP INDEX IF EXISTS mines.uidx_boreholes_hole_number;
ALTER TABLE mines.boreholes DROP COLUMN IF EXISTS hole_number;
