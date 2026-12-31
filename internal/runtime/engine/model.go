package engine

import (
	"context"
	"errors"
	"fmt"
	"strings"
	"time"

	"kaizengo/internal/domain/acl"
	"kaizengo/internal/domain/appspec"
	"kaizengo/internal/host/module"
	"kaizengo/internal/platform/history"
	"kaizengo/internal/platform/i18n"
	"kaizengo/internal/platform/sequence"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5/pgxpool"
)

var (
	errNotFound = errors.New("record not found")
	errRequired = errors.New("required field missing")
)

// Record is a persisted document for a declarative model.
type Record map[string]any

type modelService struct {
	pool         *pgxpool.Pool
	sequencePool sequence.Querier
	schema       string
	spec         appspec.AppSpec
	model        appspec.ModelSpec
	hooks        Hooks
	registry     *ModelRegistry
	host         *module.Host
}

func newModelService(pool *pgxpool.Pool, spec appspec.AppSpec, model appspec.ModelSpec, registry *HookRegistry) *modelService {
	return &modelService{
		pool:         pool,
		sequencePool: pool,
		schema:       spec.Schema,
		spec:         spec,
		model:        model,
		hooks:        registry.forModel(model.Name),
	}
}

func (s *modelService) List(ctx context.Context, orgID string) ([]Record, error) {
	var (
		recs []Record
		err  error
	)
	if s.skipACL(ctx) {
		recs, err = s.listRaw(ctx, orgID)
	} else {
		recs, err = s.listWithACL(ctx, orgID)
	}
	if err != nil {
		return nil, err
	}
	return s.applyListFilter(ctx, recs)
}

func (s *modelService) applyListFilter(ctx context.Context, recs []Record) ([]Record, error) {
	if s.hooks.ListFilter == nil || IsInternal(ctx) || len(recs) == 0 {
		return recs, nil
	}
	filtered, err := s.hooks.ListFilter(ctx, s.host, recs)
	if err != nil {
		return nil, err
	}
	if filtered == nil {
		return []Record{}, nil
	}
	return filtered, nil
}

func (s *modelService) listAll(ctx context.Context) ([]Record, error) {
	rows, err := s.db(ctx).Query(ctx, fmt.Sprintf(`
		SELECT %s FROM %s WHERE deleted = false ORDER BY created_at
	`, s.selectList(), s.qtable()))
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []Record{}
	for rows.Next() {
		rec, err := s.scan(rows)
		if err != nil {
			return nil, err
		}
		out = append(out, rec)
	}
	if err := rows.Err(); err != nil {
		return nil, err
	}
	if err := s.loadMany2Many(ctx, out); err != nil {
		return nil, err
	}
	return out, nil
}

func (s *modelService) findBy(ctx context.Context, field, value string) (Record, error) {
	col, err := s.columnFor(field)
	if err != nil {
		return nil, err
	}
	parts := []string{fmt.Sprintf("%s = $1", quoteIdent(col)), "deleted = false"}
	args := []any{value}
	pl, plArgs, _ := s.placementSQL(ctx, len(args)+1)
	parts = append(parts, pl...)
	args = append(args, plArgs...)
	row := s.db(ctx).QueryRow(ctx, fmt.Sprintf(
		`SELECT %s FROM %s WHERE %s LIMIT 1`,
		s.selectList(), s.qtable(), strings.Join(parts, " AND "),
	), args...)
	rec, err := s.scan(row)
	if err != nil {
		if strings.Contains(err.Error(), "no rows") {
			return nil, errNotFound
		}
		return nil, err
	}
	if err := s.loadMany2Many(ctx, []Record{rec}); err != nil {
		return nil, err
	}
	return rec, nil
}

func (s *modelService) listBy(ctx context.Context, orgID, field, value string) ([]Record, error) {
	if f, ok := s.fieldBy(field); ok && f.CanonicalType() == appspec.TypeMany2Many {
		jt := quoteIdent(s.schema) + "." + quoteIdent(junctionTable(s.model.Name, f.Name))
		parts := []string{`org_id = $1`, `deleted = false`, fmt.Sprintf(
			`EXISTS (SELECT 1 FROM %s r WHERE r.org_id = %s.org_id AND r.left_id = %s.id AND r.right_id = $2)`,
			jt, s.qtable(), s.qtable(),
		)}
		args := []any{orgID, value}
		pl, plArgs, _ := s.placementSQL(ctx, len(args)+1)
		parts = append(parts, pl...)
		args = append(args, plArgs...)
		rows, err := s.db(ctx).Query(ctx, fmt.Sprintf(`
			SELECT %s FROM %s WHERE %s ORDER BY updated_at DESC
		`, s.selectList(), s.qtable(), strings.Join(parts, " AND ")), args...)
		if err != nil {
			return nil, err
		}
		defer rows.Close()
		out := []Record{}
		for rows.Next() {
			rec, err := s.scan(rows)
			if err != nil {
				return nil, err
			}
			out = append(out, rec)
		}
		if err := rows.Err(); err != nil {
			return nil, err
		}
		if err := s.loadMany2Many(ctx, out); err != nil {
			return nil, err
		}
		return out, nil
	}
	col, err := s.columnFor(field)
	if err != nil {
		return nil, err
	}
	parts := []string{"org_id = $1", fmt.Sprintf("%s = $2", quoteIdent(col)), "deleted = false"}
	args := []any{orgID, value}
	pl, plArgs, _ := s.placementSQL(ctx, len(args)+1)
	parts = append(parts, pl...)
	args = append(args, plArgs...)
	rows, err := s.db(ctx).Query(ctx, fmt.Sprintf(`
		SELECT %s FROM %s WHERE %s ORDER BY updated_at DESC
	`, s.selectList(), s.qtable(), strings.Join(parts, " AND ")), args...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []Record{}
	for rows.Next() {
		rec, err := s.scan(rows)
		if err != nil {
			return nil, err
		}
		out = append(out, rec)
	}
	if err := rows.Err(); err != nil {
		return nil, err
	}
	if err := s.loadMany2Many(ctx, out); err != nil {
		return nil, err
	}
	return out, nil
}

func (s *modelService) fieldBy(name string) (appspec.FieldSpec, bool) {
	return fieldByName(s.model, name)
}

func (s *modelService) columnFor(field string) (string, error) {
	switch field {
	case "id", "orgId", "authorId", "createdAt", "updatedAt", "deleted":
		return colName(field), nil
	case "organization":
		return "org_id", nil
	case "modifiedAt":
		return "updated_at", nil
	case "company":
		field = "companyId"
	case "project":
		field = "projectId"
	case "site":
		field = "siteId"
	}
	f, ok := s.fieldBy(field)
	if !ok {
		return "", fmt.Errorf("unknown field %q on model %q", field, s.model.Name)
	}
	if !f.Column() {
		return "", fmt.Errorf("field %q is not a column", field)
	}
	return colName(f.Name), nil
}

func (s *modelService) Get(ctx context.Context, orgID, id string) (Record, error) {
	rec, err := s.getRaw(ctx, id)
	if err != nil {
		return nil, err
	}
	if str(rec["orgId"]) != orgID || boolVal(rec["deleted"]) {
		return nil, errNotFound
	}
	if !s.recordInPlacement(ctx, rec) {
		return nil, errNotFound
	}
	if s.skipACL(ctx) {
		return rec, nil
	}
	return s.maskRead(ctx, orgID, rec)
}

func (s *modelService) rejectExternalWrite(ctx context.Context) error {
	if !s.model.Internal || AllowsInternalWrite(ctx) {
		return nil
	}
	return i18n.Error(s.spec.Name + ".error." + s.model.Name + ".internal")
}

func (s *modelService) Create(ctx context.Context, orgID, authorID string, fields map[string]any) (Record, error) {
	if err := s.rejectExternalWrite(ctx); err != nil {
		return nil, err
	}
	if !s.skipACL(ctx) {
		cleaned, err := s.enforceWrite(ctx, orgID, acl.ActCreate, nil, fields)
		if err != nil {
			return nil, err
		}
		fields = cleaned
	}
	id := uuid.NewString()
	if v, ok := fields["id"].(string); ok && strings.TrimSpace(v) != "" {
		id = strings.TrimSpace(v)
	}
	if err := s.assignCodeFields(ctx, orgID, fields); err != nil {
		return nil, err
	}
	s.stampContextScope(ContextScopeOf(ctx), fields)
	payload, err := s.normalizeFields(ctx, fields, true)
	if err != nil {
		return nil, err
	}
	payload["id"] = id
	payload["orgId"] = orgID
	payload["authorId"] = authorID

	hc := HookContext{
		Context: ctx, App: s.spec, Model: s.model,
		OrgID: orgID, UserID: authorID, RecordID: id, Fields: payload,
		Models: s.registry, Host: s.host,
	}
	if err := s.runHook(s.hooks.BeforeCreate, hc); err != nil {
		return nil, err
	}
	if err := runExtensions(modelPoint(s.spec.Name, s.model.Name, "beforeCreate"), hc, true); err != nil {
		return nil, err
	}
	if err := s.stampComputes(ctx, orgID, hc.Fields, nil); err != nil {
		return nil, err
	}
	if err := validateSpecFields(s.model, hc.Fields); err != nil {
		return nil, err
	}
	if err := s.validateRelations(ctx, orgID, hc.Fields); err != nil {
		return nil, err
	}

	if err := s.insertRecord(ctx, hc.Fields); err != nil {
		return nil, err
	}
	if err := s.syncMany2Many(ctx, orgID, id, hc.Fields, true); err != nil {
		return nil, err
	}
	// Load without ACL mask for hooks; mask on return for external callers.
	rec, err := s.getRaw(ctx, id)
	if err != nil {
		return nil, err
	}
	if str(rec["orgId"]) != orgID || boolVal(rec["deleted"]) {
		return nil, errNotFound
	}
	hc.Record = rec
	_ = s.runHook(s.hooks.AfterCreate, hc)
	_ = runExtensions(modelPoint(s.spec.Name, s.model.Name, "afterCreate"), hc, false)
	if s.model.HistoryEnabled() {
		changes := historyCreateChanges(s.model, rec)
		actor := historyActor(ctx, authorID)
		s.recordHistory(ctx, orgID, history.ActionCreate, id, actor, changes)
		s.recordRelatedParentHistory(ctx, orgID, history.ActionCreate, id, actor, nil, rec, changes)
	}
	syncSearchIndex(ctx, s.spec, s.model, orgID, rec, false)
	if s.skipACL(ctx) {
		return rec, nil
	}
	return s.maskRead(ctx, orgID, rec)
}

func (s *modelService) Update(ctx context.Context, orgID, id string, fields map[string]any) (Record, error) {
	if err := s.rejectExternalWrite(ctx); err != nil {
		return nil, err
	}
	rec, err := s.getRaw(ctx, id)
	if err != nil {
		return nil, err
	}
	if str(rec["orgId"]) != orgID || boolVal(rec["deleted"]) {
		return nil, errNotFound
	}
	if !s.recordInPlacement(ctx, rec) {
		return nil, errNotFound
	}

	if !IsInternal(ctx) {
		if err := validateEditableIn(s.model, rec, fields); err != nil {
			return nil, err
		}
	}

	if !s.skipACL(ctx) {
		// record-level + field write check
		authz := s.authorizer()
		res := s.resourceName()
		if err := authz.MustAllow(ctx, acl.Check{
			OrgID: orgID, Resource: res, Action: acl.ActUpdate, Record: rec,
		}); err != nil {
			return nil, err
		}
		cleaned, err := s.enforceWrite(ctx, orgID, acl.ActUpdate, rec, fields)
		if err != nil {
			return nil, err
		}
		fields = cleaned
	}
	s.stampContextScope(ContextScope{}, fields)
	payload, err := s.normalizeFields(ctx, fields, false)
	if err != nil {
		return nil, err
	}
	hc := HookContext{
		Context: ctx, App: s.spec, Model: s.model,
		OrgID: orgID, UserID: actorID(ctx), RecordID: id, Fields: payload, Record: rec,
		Models: s.registry, Host: s.host,
	}
	if err := s.runHook(s.hooks.BeforeUpdate, hc); err != nil {
		return nil, err
	}
	if err := runExtensions(modelPoint(s.spec.Name, s.model.Name, "beforeUpdate"), hc, true); err != nil {
		return nil, err
	}
	if err := s.stampComputes(ctx, orgID, hc.Fields, rec); err != nil {
		return nil, err
	}
	if err := validateSpecFields(s.model, hc.Fields); err != nil {
		return nil, err
	}
	if err := s.validateRelations(ctx, orgID, hc.Fields); err != nil {
		return nil, err
	}

	if err := s.updateRecord(ctx, id, hc.Fields); err != nil {
		return nil, err
	}
	if err := s.syncMany2Many(ctx, orgID, id, hc.Fields, false); err != nil {
		return nil, err
	}
	updated, err := s.getRaw(ctx, id)
	if err != nil {
		return nil, err
	}
	hc.Record = updated
	_ = s.runHook(s.hooks.AfterUpdate, hc)
	_ = runExtensions(modelPoint(s.spec.Name, s.model.Name, "afterUpdate"), hc, false)
	if s.model.HistoryEnabled() {
		if changes := historyUpdateChanges(s.model, rec, updated); len(changes) > 0 {
			actor := actorID(ctx)
			s.recordHistory(ctx, orgID, history.ActionUpdate, id, actor, changes)
			s.recordRelatedParentHistory(ctx, orgID, history.ActionUpdate, id, actor, rec, updated, changes)
		}
	}
	syncSearchIndex(ctx, s.spec, s.model, orgID, updated, false)
	if s.skipACL(ctx) {
		return updated, nil
	}
	return s.maskRead(ctx, orgID, updated)
}

func (s *modelService) Delete(ctx context.Context, orgID, id string) error {
	if err := s.rejectExternalWrite(ctx); err != nil {
		return err
	}
	rec, err := s.getRaw(ctx, id)
	if err != nil {
		return err
	}
	if str(rec["orgId"]) != orgID || boolVal(rec["deleted"]) {
		return errNotFound
	}
	if !s.recordInPlacement(ctx, rec) {
		return errNotFound
	}
	if !s.skipACL(ctx) {
		authz := s.authorizer()
		if err := authz.MustAllow(ctx, acl.Check{
			OrgID: orgID, Resource: s.resourceName(), Action: acl.ActDelete, Record: rec,
		}); err != nil {
			return err
		}
	}
	hc := HookContext{
		Context: ctx, App: s.spec, Model: s.model,
		OrgID: orgID, UserID: actorID(ctx), RecordID: id, Record: rec,
		Models: s.registry, Host: s.host,
	}
	if err := s.runHook(s.hooks.BeforeDelete, hc); err != nil {
		return err
	}
	if err := runExtensions(modelPoint(s.spec.Name, s.model.Name, "beforeDelete"), hc, true); err != nil {
		return err
	}

	if err := s.softDeleteRecord(ctx, id); err != nil {
		return err
	}
	if err := s.clearMany2Many(ctx, orgID, id); err != nil {
		return err
	}
	_ = s.runHook(s.hooks.AfterDelete, hc)
	_ = runExtensions(modelPoint(s.spec.Name, s.model.Name, "afterDelete"), hc, false)
	if s.model.HistoryEnabled() {
		changes := historyDeleteChanges(s.model, rec)
		actor := actorID(ctx)
		s.recordHistory(ctx, orgID, history.ActionDelete, id, actor, changes)
		s.recordRelatedParentHistory(ctx, orgID, history.ActionDelete, id, actor, rec, nil, changes)
	}
	syncSearchIndex(ctx, s.spec, s.model, orgID, rec, true)
	return nil
}

func (s *modelService) runHook(fn func(HookContext) error, hc HookContext) error {
	if fn == nil {
		return nil
	}
	return fn(hc)
}

func (s *modelService) normalizeFields(ctx context.Context, in map[string]any, requireAll bool) (map[string]any, error) {
	out := map[string]any{}
	for _, f := range s.model.Fields {
		if f.Computed() {
			continue
		}
		if f.Readonly && !requireAll && !IsInternal(ctx) && !AllowsCommandPatch(ctx) {
			// Generic updates may not change readonly fields; named patch commands and system jobs may.
			continue
		}
		v, ok := in[f.Name]
		missing := !ok || v == nil
		if missing || (fmt.Sprint(v) == "" && f.Default != nil) {
			if requireAll && f.Default != nil {
				v = f.Default
			} else if requireAll && f.Required && !f.Readonly {
				return nil, fmt.Errorf("%w: %s", errRequired, f.Name)
			} else if requireAll && missing {
				v = fieldZero(f)
			} else if !requireAll {
				continue
			}
		}
		if f.Readonly && requireAll && f.Default != nil && missing {
			v = f.Default
		}
		switch {
		case f.CanonicalType() == appspec.TypeOne2Many:
			continue
		case f.IsEnum():
			sval := strings.TrimSpace(fmt.Sprint(v))
			if sval == "" && f.Required {
				return nil, fmt.Errorf("%w: %s", errRequired, f.Name)
			}
			if sval != "" && !enumContains(f.Values, sval) {
				return nil, fmt.Errorf("field %s must be one of %v", f.Name, f.Values)
			}
			out[f.Name] = sval
		default:
			nv, err := coerceStoredValue(f, v)
			if err != nil {
				return nil, err
			}
			if f.Required && isEmptyValue(f, nv) {
				return nil, fmt.Errorf("%w: %s", errRequired, f.Name)
			}
			out[f.Name] = nv
		}
	}
	return out, nil
}

func fieldZero(f appspec.FieldSpec) any {
	switch f.CanonicalType() {
	case appspec.TypeInt:
		return 0
	case appspec.TypeNumber:
		return 0.0
	case appspec.TypeBool:
		return false
	case appspec.TypeMany2Many:
		return []string{}
	case appspec.TypeMany2One:
		return nil
	default:
		return ""
	}
}

func enumContains(values []string, want string) bool {
	for _, v := range values {
		if v == want {
			return true
		}
	}
	return false
}

func (s *modelService) insertRecord(ctx context.Context, p map[string]any) error {
	now := time.Now().UTC()
	cols := []string{"id", "org_id", "author_id", "deleted", "created_at", "updated_at"}
	args := []any{str(p["id"]), str(p["orgId"]), str(p["authorId"]), false, now, now}
	for _, f := range s.model.Fields {
		if !f.Column() {
			continue
		}
		cols = append(cols, colName(f.Name))
		args = append(args, projectValue(f, p[f.Name]))
	}
	derivedCols, derivedVals := calendarDerivedAssignments(s.model, p)
	cols = append(cols, derivedCols...)
	args = append(args, derivedVals...)
	placeholders := make([]string, len(args))
	for i := range args {
		placeholders[i] = fmt.Sprintf("$%d", i+1)
	}
	setters := []string{"updated_at = excluded.updated_at", "deleted = excluded.deleted"}
	for _, f := range s.model.Fields {
		if !f.Column() {
			continue
		}
		setters = append(setters, fmt.Sprintf("%s = excluded.%s", quoteIdent(colName(f.Name)), quoteIdent(colName(f.Name))))
	}
	_, err := s.db(ctx).Exec(ctx, fmt.Sprintf(`
		INSERT INTO %s (%s) VALUES (%s)
		ON CONFLICT(id) DO UPDATE SET %s
	`, s.qtable(), joinIdents(cols), strings.Join(placeholders, ","), strings.Join(setters, ", ")), args...)
	if err != nil {
		return friendlyDBError(err, s.model, p)
	}
	return nil
}

func (s *modelService) updateRecord(ctx context.Context, id string, p map[string]any) error {
	now := time.Now().UTC()
	sets := []string{"updated_at = $2"}
	args := []any{id, now}
	i := 3
	for _, f := range s.model.Fields {
		if _, ok := p[f.Name]; !ok || !f.Column() {
			continue
		}
		sets = append(sets, fmt.Sprintf("%s = $%d", quoteIdent(colName(f.Name)), i))
		args = append(args, projectValue(f, p[f.Name]))
		i++
	}
	derivedCols, derivedVals := calendarDerivedAssignments(s.model, p)
	for j, col := range derivedCols {
		sets = append(sets, fmt.Sprintf("%s = $%d", quoteIdent(col), i))
		args = append(args, derivedVals[j])
		i++
	}
	_, err := s.db(ctx).Exec(ctx, fmt.Sprintf(`UPDATE %s SET %s WHERE id = $1`, s.qtable(), strings.Join(sets, ", ")), args...)
	if err != nil {
		return friendlyDBError(err, s.model, p)
	}
	return nil
}

func (s *modelService) softDeleteRecord(ctx context.Context, id string) error {
	_, err := s.db(ctx).Exec(ctx, fmt.Sprintf(`
		UPDATE %s SET deleted = true, updated_at = $2 WHERE id = $1
	`, s.qtable()), id, time.Now().UTC())
	return err
}

func (s *modelService) getRaw(ctx context.Context, id string) (Record, error) {
	row := s.db(ctx).QueryRow(ctx, fmt.Sprintf(`SELECT %s FROM %s WHERE id = $1`, s.selectList(), s.qtable()), id)
	rec, err := s.scan(row)
	if err != nil {
		if strings.Contains(err.Error(), "no rows") {
			return nil, errNotFound
		}
		return nil, err
	}
	if err := s.loadMany2Many(ctx, []Record{rec}); err != nil {
		return nil, err
	}
	return rec, nil
}

type scanner interface {
	Scan(dest ...any) error
}

func (s *modelService) scan(row scanner) (Record, error) {
	var (
		id, orgID, authorID  string
		deleted              bool
		createdAt, updatedAt time.Time
	)
	dest := []any{&id, &orgID, &authorID, &deleted, &createdAt, &updatedAt}
	stored := storedFields(s.model)
	fieldPtrs := make([]any, len(stored))
	for i, f := range stored {
		fieldPtrs[i] = scanPtr(f)
		dest = append(dest, fieldPtrs[i])
	}
	if err := row.Scan(dest...); err != nil {
		return nil, err
	}
	rec := Record{
		"id":        id,
		"orgId":     orgID,
		"authorId":  authorID,
		"deleted":   deleted,
		"createdAt": createdAt.UTC().Format(time.RFC3339),
		"updatedAt": updatedAt.UTC().Format(time.RFC3339),
	}
	for i, f := range stored {
		rec[f.Name] = derefScan(f, fieldPtrs[i])
	}
	// Default context aliases (unless disabled on the model).
	if !s.model.ContextDisabled("organization") {
		rec["organization"] = orgID
	}
	if !s.model.ContextDisabled("modifiedAt") {
		rec["modifiedAt"] = updatedAt.UTC().Format(time.RFC3339)
	}
	return rec, nil
}

func (s *modelService) selectList() string {
	cols := []string{"id", "org_id", "author_id", "deleted", "created_at", "updated_at"}
	for _, f := range storedFields(s.model) {
		cols = append(cols, colName(f.Name))
	}
	return joinIdents(cols)
}

func (s *modelService) qtable() string {
	return quoteIdent(s.schema) + "." + quoteIdent(modelTable(s.model))
}

func quoteIdent(s string) string {
	return `"` + strings.ReplaceAll(s, `"`, `""`) + `"`
}

func joinIdents(cols []string) string {
	out := make([]string, len(cols))
	for i, c := range cols {
		out[i] = quoteIdent(c)
	}
	return strings.Join(out, ", ")
}

func str(v any) string {
	if v == nil {
		return ""
	}
	return fmt.Sprint(v)
}

func boolVal(v any) bool {
	b, _ := v.(bool)
	return b
}

func (s *modelService) many2ManyFields() []appspec.FieldSpec {
	var out []appspec.FieldSpec
	for _, f := range s.model.Fields {
		if f.CanonicalType() == appspec.TypeMany2Many {
			out = append(out, f)
		}
	}
	return out
}

func (s *modelService) junctionSQL(field string) string {
	return quoteIdent(s.schema) + "." + quoteIdent(junctionTable(s.model.Name, field))
}

// loadMany2Many fills many2many id lists with one query per field.
func (s *modelService) loadMany2Many(ctx context.Context, recs []Record) error {
	if len(recs) == 0 {
		return nil
	}
	fields := s.many2ManyFields()
	if len(fields) == 0 {
		return s.fillComputed(ctx, recs)
	}
	byOrg := map[string][]Record{}
	for _, rec := range recs {
		for _, f := range fields {
			rec[f.Name] = []string{}
		}
		byOrg[str(rec["orgId"])] = append(byOrg[str(rec["orgId"])], rec)
	}
	for orgID, group := range byOrg {
		ids := make([]string, len(group))
		index := map[string]Record{}
		for i, rec := range group {
			ids[i] = str(rec["id"])
			index[ids[i]] = rec
		}
		for _, f := range fields {
			rows, err := s.db(ctx).Query(ctx, fmt.Sprintf(
				`SELECT left_id, right_id FROM %s WHERE org_id = $1 AND left_id = ANY($2::text[])`,
				s.junctionSQL(f.Name),
			), orgID, ids)
			if err != nil {
				return err
			}
			for rows.Next() {
				var left, right string
				if err := rows.Scan(&left, &right); err != nil {
					rows.Close()
					return err
				}
				rec := index[left]
				rec[f.Name] = append(rec[f.Name].([]string), right)
			}
			err = rows.Err()
			rows.Close()
			if err != nil {
				return err
			}
		}
	}
	return s.fillComputed(ctx, recs)
}

// syncMany2Many replaces junction rows for fields present in the payload.
// replaceAll writes every many2many field, including an empty list.
func (s *modelService) syncMany2Many(ctx context.Context, orgID, id string, fields map[string]any, replaceAll bool) error {
	for _, f := range s.many2ManyFields() {
		v, ok := fields[f.Name]
		if !ok && !replaceAll {
			continue
		}
		ids, err := asStringSlice(v)
		if err != nil {
			return err
		}
		if err := s.validateRelationIDs(ctx, orgID, f, ids); err != nil {
			return err
		}
		jt := s.junctionSQL(f.Name)
		if _, err := s.db(ctx).Exec(ctx, fmt.Sprintf(`DELETE FROM %s WHERE org_id = $1 AND left_id = $2`, jt), orgID, id); err != nil {
			return friendlyDBError(err, s.model, fields)
		}
		if len(ids) == 0 {
			continue
		}
		if _, err := s.db(ctx).Exec(ctx, fmt.Sprintf(
			`INSERT INTO %s (org_id, left_id, right_id) SELECT $1, $2, x FROM unnest($3::text[]) AS x`, jt,
		), orgID, id, ids); err != nil {
			return friendlyDBError(err, s.model, fields)
		}
	}
	return nil
}

func (s *modelService) clearMany2Many(ctx context.Context, orgID, id string) error {
	for _, f := range s.many2ManyFields() {
		if _, err := s.db(ctx).Exec(ctx, fmt.Sprintf(
			`DELETE FROM %s WHERE org_id = $1 AND left_id = $2`, s.junctionSQL(f.Name),
		), orgID, id); err != nil {
			return err
		}
	}
	return nil
}
