package auth

import (
	"fmt"

	"kaizengo/internal/domain/acl"
	iauth "kaizengo/internal/host/auth"
	"kaizengo/internal/host/module"
	sdkgql "kaizengo/internal/runtime/gql"

	"github.com/graphql-go/graphql"
)

func registerGQL(host *module.Host, svc *Service) {
	host.GQL.RegisterQuery("me", &graphql.Field{
		Type: graphql.NewNonNull(newAuthUserType()),
		Resolve: func(p graphql.ResolveParams) (any, error) {
			return svc.Me(p.Context)
		},
	})

	host.GQL.RegisterMutation("changePassword", &graphql.Field{
		Type: graphql.NewNonNull(graphql.Boolean),
		Args: graphql.FieldConfigArgument{
			"currentPassword": &graphql.ArgumentConfig{Type: graphql.NewNonNull(graphql.String)},
			"newPassword":     &graphql.ArgumentConfig{Type: graphql.NewNonNull(graphql.String)},
		},
		Resolve: func(p graphql.ResolveParams) (any, error) {
			principal, err := iauth.MustPrincipal(p.Context)
			if err != nil {
				return nil, err
			}
			currentPassword, _ := p.Args["currentPassword"].(string)
			newPassword, _ := p.Args["newPassword"].(string)
			if err := svc.ChangePassword(p.Context, principal.UserID, currentPassword, newPassword, principal.SessionID); err != nil {
				return nil, err
			}
			return true, nil
		},
	})

	host.GQL.RegisterMutation("setUserPassword", &graphql.Field{
		Type: graphql.NewNonNull(graphql.Boolean),
		Args: graphql.FieldConfigArgument{
			"userId":      &graphql.ArgumentConfig{Type: graphql.NewNonNull(graphql.ID)},
			"newPassword": &graphql.ArgumentConfig{Type: graphql.NewNonNull(graphql.String)},
		},
		Resolve: func(p graphql.ResolveParams) (any, error) {
			principal, err := sdkgql.RequireAction(host, acl.ServiceName, p, "identity.user", acl.ActUpdate)
			if err != nil {
				return nil, err
			}
			userID, _ := p.Args["userId"].(string)
			newPassword, _ := p.Args["newPassword"].(string)
			keepSessionID := ""
			if userID == principal.UserID {
				keepSessionID = principal.SessionID
			}
			if err := svc.ResetPassword(p.Context, userID, principal.OrgID, newPassword, keepSessionID); err != nil {
				return nil, err
			}
			return true, nil
		},
	})
}

func newAuthUserType() *graphql.Object {
	return graphql.NewObject(graphql.ObjectConfig{
		Name: "AuthUser",
		Fields: graphql.Fields{
			"id":    nonNullString(func(p graphql.ResolveParams) string { return sourceAuthUser(p).ID }),
			"orgId": nonNullString(func(p graphql.ResolveParams) string { return sourceAuthUser(p).OrgID }),
			"email": nonNullString(func(p graphql.ResolveParams) string { return sourceAuthUser(p).Email }),
			"name":  nonNullString(func(p graphql.ResolveParams) string { return sourceAuthUser(p).Name }),
			"roles": &graphql.Field{
				Type: graphql.NewNonNull(graphql.NewList(graphql.NewNonNull(graphql.String))),
				Resolve: func(p graphql.ResolveParams) (any, error) {
					return sourceAuthUser(p).Roles, nil
				},
			},
		},
	})
}

func nonNullString(fn func(graphql.ResolveParams) string) *graphql.Field {
	return &graphql.Field{
		Type: graphql.NewNonNull(graphql.String),
		Resolve: func(p graphql.ResolveParams) (any, error) {
			return fn(p), nil
		},
	}
}

func sourceAuthUser(p graphql.ResolveParams) AuthUser {
	switch v := p.Source.(type) {
	case AuthUser:
		return v
	case *AuthUser:
		return *v
	default:
		panic(fmt.Sprintf("expected AuthUser, got %T", p.Source))
	}
}
