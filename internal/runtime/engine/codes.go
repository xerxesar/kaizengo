package engine

import (
	"context"
	"fmt"
	"strings"

	"kaizengo/internal/domain/appspec"
	"kaizengo/internal/platform/sequence"

	"github.com/jackc/pgx/v5/pgxpool"
)

func codeSequenceKey(spec appspec.AppSpec, model appspec.ModelSpec, f appspec.FieldSpec) string {
	key := strings.TrimSpace(f.Sequence)
	if key != "" {
		return key
	}
	key = spec.Name + "." + model.Name
	if f.Name != "code" {
		key += "." + f.Name
	}
	return key
}

func (s *modelService) assignCodeFields(ctx context.Context, orgID string, in map[string]any) error {
	sequencePool := s.sequencePool
	if sequencePool == nil {
		sequencePool = s.pool
	}

	for _, f := range s.model.Fields {
		if f.CanonicalType() != appspec.TypeCode {
			continue
		}
		if v, ok := in[f.Name]; ok {
			if s := strings.TrimSpace(fmt.Sprint(v)); s != "" && s != "<nil>" {
				continue
			}
		}
		// Number allocation commits independently of the business transaction.
		// Otherwise a rolled-back create reuses the same colliding code forever.
		code, err := sequence.Next(ctx, sequencePool, orgID, codeSequenceKey(s.spec, s.model, f), f.Prefix, f.Padding)
		if err != nil {
			return err
		}
		in[f.Name] = code
	}
	return nil
}

// backfillUniqueCodeFields assigns sequence codes to rows that still have the
// column default (”), or duplicate codes, before a unique index is created.
func backfillUniqueCodeFields(ctx context.Context, pool *pgxpool.Pool, schema string, spec appspec.AppSpec) error {
	for _, m := range spec.Models {
		if m.Virtual {
			continue
		}
		table := modelTable(m)
		qt := quoteIdent(schema) + "." + quoteIdent(table)
		for _, f := range m.Fields {
			if f.CanonicalType() != appspec.TypeCode || !f.Unique || !f.Column() {
				continue
			}
			qcol := quoteIdent(colName(f.Name))
			seqKey := codeSequenceKey(spec, m, f)
			assign := func(id, orgID string) error {
				code, err := sequence.Next(ctx, pool, orgID, seqKey, f.Prefix, f.Padding)
				if err != nil {
					return err
				}
				_, err = pool.Exec(ctx, fmt.Sprintf(`UPDATE %s SET %s = $1, updated_at = NOW() WHERE id = $2`, qt, qcol), code, id)
				return err
			}
			emptySQL := fmt.Sprintf(`SELECT id, org_id FROM %s WHERE deleted = false AND TRIM(%s) = '' ORDER BY org_id, created_at, id`, qt, qcol)
			if err := scanAssignRows(ctx, pool, emptySQL, assign); err != nil {
				return fmt.Errorf("model %s field %s: %w", m.Name, f.Name, err)
			}
			dupSQL := fmt.Sprintf(`
				SELECT id, org_id FROM (
					SELECT id, org_id,
						ROW_NUMBER() OVER (PARTITION BY org_id, TRIM(%s) ORDER BY created_at, id) AS rn
					FROM %s WHERE deleted = false AND TRIM(%s) <> ''
				) sub WHERE rn > 1`, qcol, qt, qcol)
			if err := scanAssignRows(ctx, pool, dupSQL, assign); err != nil {
				return fmt.Errorf("model %s field %s: %w", m.Name, f.Name, err)
			}
		}
	}
	return nil
}

type rowAssigner func(id, orgID string) error

func scanAssignRows(ctx context.Context, pool *pgxpool.Pool, sql string, assign rowAssigner) error {
	rows, err := pool.Query(ctx, sql)
	if err != nil {
		return err
	}
	defer rows.Close()
	for rows.Next() {
		var id, orgID string
		if err := rows.Scan(&id, &orgID); err != nil {
			return err
		}
		if err := assign(id, orgID); err != nil {
			return err
		}
	}
	return rows.Err()
}
