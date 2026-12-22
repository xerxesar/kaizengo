package engine

import (
	"context"
	"encoding/json"
	"fmt"
	"strings"

	"kaizengo/internal/domain/acl"
	"kaizengo/internal/domain/appspec"
)

// Dotted domain fields (e.g. `surveyId.code = "SUR/00001"`) are resolved
// through the many2one relation and replaced with an id membership filter on
// the outer model. This works for SQL and in-memory filtering alike.
func (s *modelService) expandRelationDomains(
	ctx context.Context,
	orgID string,
	expr *acl.DomainExpr,
) (*acl.DomainExpr, error) {
	if expr == nil {
		return nil, nil
	}
	switch expr.Kind {
	case "leaf":
		return s.expandRelationLeaf(ctx, orgID, expr)
	case "and", "or":
		out := &acl.DomainExpr{Kind: expr.Kind}
		for _, child := range expr.Children {
			next, err := s.expandRelationDomains(ctx, orgID, child)
			if err != nil {
				return nil, err
			}
			out.Children = append(out.Children, next)
		}
		return out, nil
	case "not":
		if len(expr.Children) == 0 {
			return expr, nil
		}
		child, err := s.expandRelationDomains(ctx, orgID, expr.Children[0])
		if err != nil {
			return nil, err
		}
		return &acl.DomainExpr{Kind: "not", Children: []*acl.DomainExpr{child}}, nil
	default:
		return expr, nil
	}
}

func (s *modelService) expandRelationLeaf(
	ctx context.Context,
	orgID string,
	leaf *acl.DomainExpr,
) (*acl.DomainExpr, error) {
	relationName, targetField, ok := strings.Cut(strings.TrimSpace(leaf.Field), ".")
	if !ok || relationName == "" || targetField == "" {
		return leaf, nil
	}
	relationField, found := fieldByName(s.model, relationName)
	if !found || relationField.CanonicalType() != appspec.TypeMany2One {
		return leaf, nil
	}
	ref, ok := relationField.ResolveRelation(s.spec.Name)
	if !ok {
		return leaf, nil
	}
	registry, err := s.relationTargetRegistry(ref.App)
	if err != nil {
		return nil, fmt.Errorf("domain %q: %w", leaf.Field, err)
	}
	encoded, err := json.Marshal([]any{[]any{targetField, leaf.Op, leaf.Value}})
	if err != nil {
		return nil, fmt.Errorf("domain %q: %w", leaf.Field, err)
	}
	page, err := registry.ListPage(ctx, orgID, ref.Model, ListPageOpts{
		Page:     1,
		PageSize: 0,
		Domain:   string(encoded),
	})
	if err != nil {
		return nil, fmt.Errorf("domain %q: %w", leaf.Field, err)
	}
	ids := make([]string, 0, len(page.Items))
	for _, rec := range page.Items {
		ids = append(ids, str(rec["id"]))
	}
	return &acl.DomainExpr{
		Kind:  "leaf",
		Field: relationName,
		Op:    relationMembershipOp(leaf.Op),
		Value: ids,
	}, nil
}

func (s *modelService) relationTargetRegistry(app string) (*ModelRegistry, error) {
	if app == "" || app == s.spec.Name {
		if s.registry != nil {
			return s.registry, nil
		}
	}
	if s.host != nil {
		return ModelsFromHost(s.host, app)
	}
	if s.registry != nil {
		return s.registry, nil
	}
	return nil, fmt.Errorf("model registry not initialized")
}

func relationMembershipOp(op string) string {
	switch strings.ToLower(strings.TrimSpace(op)) {
	case "=", "==", "eq", "in", "like", "ilike":
		return "in"
	default:
		return "not in"
	}
}
