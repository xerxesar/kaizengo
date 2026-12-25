package settings

import (
	"strings"

	"kaizengo/internal/host/auth"
	"kaizengo/internal/host/module"
	"kaizengo/internal/runtime/ai"

	"github.com/graphql-go/graphql"
)

func registerAI(host *module.Host) {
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

	host.GQL.RegisterMutation("updateAiSettings", &graphql.Field{
		Type: graphql.NewNonNull(aiSettingsType),
		Args: graphql.FieldConfigArgument{
			"provider":    &graphql.ArgumentConfig{Type: graphql.String},
			"baseUrl":     &graphql.ArgumentConfig{Type: graphql.String},
			"model":       &graphql.ArgumentConfig{Type: graphql.String},
			"maxSteps":    &graphql.ArgumentConfig{Type: graphql.Int},
			"apiKey":      &graphql.ArgumentConfig{Type: graphql.String},
			"clearApiKey": &graphql.ArgumentConfig{Type: graphql.Boolean},
		},
		Resolve: func(p graphql.ResolveParams) (any, error) {
			if _, err := auth.MustPrincipal(p.Context); err != nil {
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
			return snap, nil
		},
	})
}
