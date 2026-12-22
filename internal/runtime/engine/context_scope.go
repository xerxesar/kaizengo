package engine

import (
	"context"
	"fmt"
	"strings"

	"kaizengo/internal/domain/appspec"
	"kaizengo/internal/host/auth"
)

// ContextScope is the active organization/company/project/site placement for
// a request. Create stamps missing companyId/projectId/siteId context fields
// from it. Explicit field values always win, including an explicit empty
// string, which means the record is unbound (shared across all placements).
type ContextScope struct {
	CompanyID string
	ProjectID string
	SiteID    string
}

type contextScopeKey struct{}

// WithContextScope returns a context carrying the placement scope.
func WithContextScope(ctx context.Context, scope ContextScope) context.Context {
	if ctx == nil {
		ctx = context.Background()
	}
	return context.WithValue(ctx, contextScopeKey{}, scope)
}

// ContextScopeOf reads the placement scope from ctx (zero if none).
func ContextScopeOf(ctx context.Context) ContextScope {
	if ctx == nil {
		return ContextScope{}
	}
	if s, ok := ctx.Value(contextScopeKey{}).(ContextScope); ok {
		return s
	}
	if rc, ok := ctx.Value(requestContextKey{}).(RequestContext); ok {
		return ContextScope{CompanyID: rc.CompanyID, ProjectID: rc.ProjectID, SiteID: rc.SiteID}
	}
	if p, ok := auth.PlacementFrom(ctx); ok {
		return ContextScope{CompanyID: p.CompanyID, ProjectID: p.ProjectID, SiteID: p.SiteID}
	}
	return ContextScope{}
}

type requestContextKey struct{}

// WithRequestContextScope stores scope on a RequestContext carrier in ctx.
func scopeFromRequestContext(rc RequestContext) ContextScope {
	return ContextScope{CompanyID: rc.CompanyID, ProjectID: rc.ProjectID, SiteID: rc.SiteID}
}

// stampContextScope fills missing injected context fields from scope.
// Aliases company/project/site are accepted for companyId/projectId/siteId.
func (s *modelService) stampContextScope(scope ContextScope, fields map[string]any) {
	aliases := map[string]struct{ field, alias string }{
		"companyId": {"companyId", "company"},
		"projectId": {"projectId", "project"},
		"siteId":    {"siteId", "site"},
	}
	for field, a := range aliases {
		if _, ok := s.fieldBy(field); !ok {
			continue
		}
		if v, ok := fields[a.field]; !ok || v == nil || str(v) == "" {
			if av, ok := fields[a.alias]; ok && av != nil && str(av) != "" {
				fields[a.field] = av
			}
		}
	}
	if scope.CompanyID != "" {
		if _, ok := s.fieldBy("companyId"); ok {
			if _, provided := fields["companyId"]; !provided {
				fields["companyId"] = scope.CompanyID
			}
		}
	}
	if scope.ProjectID != "" {
		if _, ok := s.fieldBy("projectId"); ok {
			if _, provided := fields["projectId"]; !provided {
				fields["projectId"] = scope.ProjectID
			}
		}
	}
	if scope.SiteID != "" {
		if _, ok := s.fieldBy("siteId"); ok {
			if _, provided := fields["siteId"]; !provided {
				fields["siteId"] = scope.SiteID
			}
		}
	}
}

func (s *modelService) placementField(field, alias string) (appspec.FieldSpec, bool) {
	if f, ok := s.fieldBy(field); ok && f.Column() {
		return f, true
	}
	if f, ok := s.fieldBy(alias); ok && f.Column() {
		return f, true
	}
	return appspec.FieldSpec{}, false
}

func placementDimensions(scope ContextScope) []struct{ value, field, alias string } {
	return []struct{ value, field, alias string }{
		{scope.CompanyID, "companyId", "company"},
		{scope.ProjectID, "projectId", "project"},
		{scope.SiteID, "siteId", "site"},
	}
}

// placementSQL returns SQL predicates limiting rows to the active placement
// scope. A dimension the model does not carry is ignored. Empty context
// columns are unbound (shared) and match every scope.
func (s *modelService) placementSQL(ctx context.Context, startArg int) ([]string, []any, int) {
	if IsInternal(ctx) {
		return nil, nil, startArg
	}
	scope := ContextScopeOf(ctx)
	if scope.CompanyID == "" && scope.ProjectID == "" && scope.SiteID == "" {
		return nil, nil, startArg
	}
	var parts []string
	var args []any
	arg := startArg
	for _, d := range placementDimensions(scope) {
		if strings.TrimSpace(d.value) == "" {
			continue
		}
		f, ok := s.placementField(d.field, d.alias)
		if !ok {
			continue
		}
		col := quoteIdent(colName(f.Name))
		parts = append(parts, fmt.Sprintf("(%s = '' OR %s = $%d)", col, col, arg))
		args = append(args, strings.TrimSpace(d.value))
		arg++
	}
	return parts, args, arg
}

// recordInPlacement reports whether a loaded record is visible under the
// active placement scope (empty context columns are shared/unbound).
func (s *modelService) recordInPlacement(ctx context.Context, rec Record) bool {
	if IsInternal(ctx) {
		return true
	}
	scope := ContextScopeOf(ctx)
	if scope.CompanyID == "" && scope.ProjectID == "" && scope.SiteID == "" {
		return true
	}
	for _, d := range placementDimensions(scope) {
		if strings.TrimSpace(d.value) == "" {
			continue
		}
		f, ok := s.placementField(d.field, d.alias)
		if !ok {
			continue
		}
		v := strings.TrimSpace(str(rec[f.Name]))
		if v != "" && v != strings.TrimSpace(d.value) {
			return false
		}
	}
	return true
}
