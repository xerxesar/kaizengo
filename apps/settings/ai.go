package settings

import (
	"context"
	"strings"

	"kaizengo/internal/domain/acl"
	"kaizengo/internal/host/auth"
	"kaizengo/internal/host/module"
	"kaizengo/internal/runtime/ai"
	sdkgql "kaizengo/internal/runtime/gql"

	"github.com/graphql-go/graphql"
)

const aiSettingsResource = "settings.ai"

func registerAI(host *module.Host) {
	acl.Register(acl.ResourceDescriptor{
		App:         appName,
		Kind:        acl.KindAPI,
		Name:        "ai",
		Resource:    aiSettingsResource,
		Label:       "AI assistant settings",
		Description: "Update the AI assistant provider, model, limits, and API key",
		Actions:     []string{acl.ActUpdate},
		Surface:     "graphql",
	})

	providerType := graphql.NewObject(graphql.ObjectConfig{
		Name: "AIProviderOption",
		Fields: graphql.Fields{
			"id": &graphql.Field{
				Type: graphql.NewNonNull(graphql.String),
				Resolve: func(p graphql.ResolveParams) (any, error) {
					return p.Source.(ai.ProviderOption).ID, nil
				},
			},
			"label": &graphql.Field{
				Type: graphql.NewNonNull(graphql.String),
				Resolve: func(p graphql.ResolveParams) (any, error) {
					return p.Source.(ai.ProviderOption).Label, nil
				},
			},
			"defaultBaseUrl": &graphql.Field{
				Type: graphql.NewNonNull(graphql.String),
				Resolve: func(p graphql.ResolveParams) (any, error) {
					return p.Source.(ai.ProviderOption).DefaultBaseURL, nil
				},
			},
			"defaultModel": &graphql.Field{
				Type: graphql.NewNonNull(graphql.String),
				Resolve: func(p graphql.ResolveParams) (any, error) {
					return p.Source.(ai.ProviderOption).DefaultModel, nil
				},
			},
			"requiresApiKey": &graphql.Field{
				Type: graphql.NewNonNull(graphql.Boolean),
				Resolve: func(p graphql.ResolveParams) (any, error) {
					return p.Source.(ai.ProviderOption).RequiresAPIKey, nil
				},
			},
		},
	})

	aiSettingsType := graphql.NewObject(graphql.ObjectConfig{
		Name: "AISettings",
		Fields: graphql.Fields{
			"provider": &graphql.Field{
				Type: graphql.NewNonNull(graphql.String),
				Resolve: func(p graphql.ResolveParams) (any, error) {
					return p.Source.(ai.SettingsSnapshot).Provider, nil
				},
			},
			"baseUrl": &graphql.Field{
				Type: graphql.NewNonNull(graphql.String),
				Resolve: func(p graphql.ResolveParams) (any, error) {
					return p.Source.(ai.SettingsSnapshot).BaseURL, nil
				},
			},
			"model": &graphql.Field{
				Type: graphql.NewNonNull(graphql.String),
				Resolve: func(p graphql.ResolveParams) (any, error) {
					return p.Source.(ai.SettingsSnapshot).Model, nil
				},
			},
			"maxSteps": &graphql.Field{
				Type: graphql.NewNonNull(graphql.Int),
				Resolve: func(p graphql.ResolveParams) (any, error) {
					return p.Source.(ai.SettingsSnapshot).MaxSteps, nil
				},
			},
			"contextTokens": &graphql.Field{
				Type: graphql.NewNonNull(graphql.Int),
				Resolve: func(p graphql.ResolveParams) (any, error) {
					return p.Source.(ai.SettingsSnapshot).ContextTokens, nil
				},
			},
			"hasApiKey": &graphql.Field{
				Type: graphql.NewNonNull(graphql.Boolean),
				Resolve: func(p graphql.ResolveParams) (any, error) {
					return p.Source.(ai.SettingsSnapshot).HasAPIKey, nil
				},
			},
			"apiKeyHint": &graphql.Field{
				Type: graphql.NewNonNull(graphql.String),
				Resolve: func(p graphql.ResolveParams) (any, error) {
					return p.Source.(ai.SettingsSnapshot).APIKeyHint, nil
				},
			},
			"configured": &graphql.Field{
				Type: graphql.NewNonNull(graphql.Boolean),
				Resolve: func(p graphql.ResolveParams) (any, error) {
					return p.Source.(ai.SettingsSnapshot).Configured, nil
				},
			},
			"missingReason": &graphql.Field{
				Type: graphql.NewNonNull(graphql.String),
				Resolve: func(p graphql.ResolveParams) (any, error) {
					return p.Source.(ai.SettingsSnapshot).MissingReason, nil
				},
			},
			"providers": &graphql.Field{
				Type: graphql.NewNonNull(graphql.NewList(graphql.NewNonNull(providerType))),
				Resolve: func(p graphql.ResolveParams) (any, error) {
					return ai.Providers(), nil
				},
			},
			"canEdit": &graphql.Field{
				Type: graphql.NewNonNull(graphql.Boolean),
				Resolve: func(p graphql.ResolveParams) (any, error) {
					return canUpdateAISettings(host, p.Context), nil
				},
			},
		},
	})

	host.GQL.RegisterQuery("aiSettings", &graphql.Field{
		Type: graphql.NewNonNull(aiSettingsType),
		Resolve: func(p graphql.ResolveParams) (any, error) {
			if _, err := auth.MustPrincipal(p.Context); err != nil {
				return nil, err
			}
			return ai.Snapshot(), nil
		},
	})

	testResultType := graphql.NewObject(graphql.ObjectConfig{
		Name: "AITestResult",
		Fields: graphql.Fields{
			"ok": &graphql.Field{
				Type: graphql.NewNonNull(graphql.Boolean),
				Resolve: func(p graphql.ResolveParams) (any, error) {
					return p.Source.(map[string]any)["ok"], nil
				},
			},
			"message": &graphql.Field{
				Type: graphql.NewNonNull(graphql.String),
				Resolve: func(p graphql.ResolveParams) (any, error) {
					return p.Source.(map[string]any)["message"], nil
				},
			},
		},
	})

	host.GQL.RegisterMutation("testAiSettings", &graphql.Field{
		Type: graphql.NewNonNull(testResultType),
		Resolve: func(p graphql.ResolveParams) (any, error) {
			if _, err := sdkgql.RequireAction(host, acl.ServiceName, p, aiSettingsResource, acl.ActUpdate); err != nil {
				return nil, err
			}
			if err := ai.TestConnection(p.Context, ai.LoadConfig()); err != nil {
				return map[string]any{"ok": false, "message": err.Error()}, nil
			}
			return map[string]any{"ok": true, "message": "Connection successful."}, nil
		},
	})

	host.GQL.RegisterMutation("updateAiSettings", &graphql.Field{
		Type: graphql.NewNonNull(aiSettingsType),
		Args: graphql.FieldConfigArgument{
			"provider":      &graphql.ArgumentConfig{Type: graphql.String},
			"baseUrl":       &graphql.ArgumentConfig{Type: graphql.String},
			"model":         &graphql.ArgumentConfig{Type: graphql.String},
			"maxSteps":      &graphql.ArgumentConfig{Type: graphql.Int},
			"contextTokens": &graphql.ArgumentConfig{Type: graphql.Int},
			"apiKey":        &graphql.ArgumentConfig{Type: graphql.String},
			"clearApiKey":   &graphql.ArgumentConfig{Type: graphql.Boolean},
		},
		Resolve: func(p graphql.ResolveParams) (any, error) {
			principal, err := sdkgql.RequireAction(host, acl.ServiceName, p, aiSettingsResource, acl.ActUpdate)
			if err != nil {
				return nil, err
			}
			patch := ai.SettingsPatch{}
			if v, ok := p.Args["provider"].(string); ok {
				patch.Provider = v
			}
			if v, ok := p.Args["baseUrl"].(string); ok {
				patch.BaseURL = v
			}
			if v, ok := p.Args["model"].(string); ok {
				patch.Model = v
			}
			if v, ok := p.Args["maxSteps"].(int); ok {
				patch.MaxSteps = v
			}
			if v, ok := p.Args["contextTokens"].(int); ok {
				patch.ContextTokens = v
			}
			if v, ok := p.Args["apiKey"].(string); ok && strings.TrimSpace(v) != "" {
				key := strings.TrimSpace(v)
				patch.APIKey = &key
			}
			if v, ok := p.Args["clearApiKey"].(bool); ok && v {
				patch.ClearAPIKey = true
			}
			snap, err := ai.UpdateSettings(patch)
			if err != nil {
				return nil, err
			}
			auditAISettingsUpdate(host, principal, patch, snap)
			return snap, nil
		},
	})
}

func auditAISettingsUpdate(host *module.Host, principal *auth.Principal, patch ai.SettingsPatch, snap ai.SettingsSnapshot) {
	if host == nil || host.Log == nil || principal == nil {
		return
	}

	keyChanged := patch.APIKey != nil && strings.TrimSpace(*patch.APIKey) != ""
	host.Log.Info("ai settings updated",
		"event", "ai.settings.update",
		"userId", principal.UserID,
		"orgId", principal.OrgID,
		"provider", snap.Provider,
		"baseUrl", snap.BaseURL,
		"model", snap.Model,
		"maxSteps", snap.MaxSteps,
		"contextTokens", snap.ContextTokens,
		"apiKeyChanged", keyChanged,
		"apiKeyCleared", patch.ClearAPIKey,
		"configured", snap.Configured,
	)
}

func canUpdateAISettings(host *module.Host, ctx context.Context) bool {
	principal, err := auth.MustPrincipal(ctx)
	if err != nil {
		return false
	}

	authz, err := sdkgql.LookupAuthorizer(host, acl.ServiceName)
	if err != nil {
		return false
	}

	decision, err := authz.Can(ctx, acl.Check{
		OrgID:    principal.OrgID,
		Resource: aiSettingsResource,
		Action:   acl.ActUpdate,
	})
	if err != nil {
		return false
	}

	return decision.Allowed
}
