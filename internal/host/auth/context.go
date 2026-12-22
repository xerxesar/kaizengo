package auth

import "context"

type ctxKey struct{}

// Principal is the authenticated user attached to a request.
type Principal struct {
	UserID    string
	OrgID     string
	Email     string
	Name      string
	SessionID string
}

func WithPrincipal(ctx context.Context, p *Principal) context.Context {
	return context.WithValue(ctx, ctxKey{}, p)
}

func PrincipalFrom(ctx context.Context) (*Principal, bool) {
	p, ok := ctx.Value(ctxKey{}).(*Principal)
	return p, ok && p != nil
}

// Placement is the active company/site/project chosen by the user in the UI
// (sent as X-Kaizengo-Company-Id / -Project-Id / -Site-Id headers).
type Placement struct {
	CompanyID string
	ProjectID string
	SiteID    string
}

type placementKey struct{}

func WithPlacement(ctx context.Context, p Placement) context.Context {
	return context.WithValue(ctx, placementKey{}, p)
}

func PlacementFrom(ctx context.Context) (Placement, bool) {
	if ctx == nil {
		return Placement{}, false
	}
	p, ok := ctx.Value(placementKey{}).(Placement)
	return p, ok && (p.CompanyID != "" || p.ProjectID != "" || p.SiteID != "")
}

func MustPrincipal(ctx context.Context) (*Principal, error) {
	p, ok := PrincipalFrom(ctx)
	if !ok {
		return nil, ErrUnauthenticated
	}
	return p, nil
}
