package engine

import (
	"context"
	"fmt"
	"sort"
	"strings"

	"kaizengo/internal/domain/appspec"
)

// validateRelations checks that every supplied many2one/many2many value points
// at an active record in the current organization. It runs inside the write
// transaction (when present) before any row is inserted, so callers get a
// field-level domain error instead of a Postgres foreign key failure.
func (s *modelService) validateRelations(ctx context.Context, orgID string, fields map[string]any) error {
	for _, f := range s.model.Fields {
		v, ok := fields[f.Name]
		if !ok || v == nil {
			continue
		}
		switch f.CanonicalType() {
		case appspec.TypeMany2One:
			id := strings.TrimSpace(str(v))
			if id == "" {
				continue
			}
			if err := s.validateRelationIDs(ctx, orgID, f, []string{id}); err != nil {
				return err
			}
		case appspec.TypeMany2Many:
			ids, err := asStringSlice(v)
			if err != nil {
				return err
			}
			if len(ids) == 0 {
				continue
			}
			if err := s.validateRelationIDs(ctx, orgID, f, ids); err != nil {
				return err
			}
		}
	}
	return nil
}

func (s *modelService) validateRelationIDs(ctx context.Context, orgID string, f appspec.FieldSpec, ids []string) error {
	ref, ok := f.ResolveRelation(s.spec.Name)
	if !ok {
		return nil
	}
	reg, err := s.relationTargetRegistry(ref.App)
	if err != nil {
		return nil
	}
	target, err := reg.require(ref.Model)
	if err != nil || target == nil {
		return nil
	}
	seen := make(map[string]struct{}, len(ids))
	unique := make([]string, 0, len(ids))
	for _, raw := range ids {
		id := strings.TrimSpace(raw)
		if id == "" {
			continue
		}
		if _, dup := seen[id]; dup {
			continue
		}
		seen[id] = struct{}{}
		unique = append(unique, id)
	}
	if len(unique) == 0 {
		return nil
	}
	rows, err := s.db(ctx).Query(ctx, fmt.Sprintf(
		`SELECT id FROM %s WHERE org_id = $1 AND deleted = false AND id = ANY($2::text[])`,
		target.qtable(),
	), orgID, unique)
	if err != nil {
		return err
	}
	found := make(map[string]struct{}, len(unique))
	for rows.Next() {
		var id string
		if err := rows.Scan(&id); err != nil {
			rows.Close()
			return err
		}
		found[id] = struct{}{}
	}
	err = rows.Err()
	rows.Close()
	if err != nil {
		return err
	}
	missing := make([]string, 0, len(unique))
	for _, id := range unique {
		if _, ok := found[id]; !ok {
			missing = append(missing, id)
		}
	}
	if len(missing) == 0 {
		return nil
	}
	sort.Strings(missing)
	modelName := humanizeIdentifier(s.model.Name)
	targetName := humanizeIdentifier(ref.Model)
	fieldName := f.Name
	if len(missing) == 1 {
		return fmt.Errorf("%s.%s references an unknown or inactive %s record: %s",
			modelName, fieldName, targetName, missing[0])
	}
	return fmt.Errorf("%s.%s contains %d unknown or inactive %s record ids: %s",
		modelName, fieldName, len(missing), targetName, strings.Join(missing, ", "))
}
