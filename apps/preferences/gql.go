package preferences

import (
	"context"

	"kaizengo/internal/host/module"
	"kaizengo/internal/platform/config"
	"kaizengo/internal/platform/i18n"
	ptime "kaizengo/internal/platform/time"
	sdkgql "kaizengo/internal/runtime/gql"

	"github.com/graphql-go/graphql"
)

func registerGQL(host *module.Host, store *Store) {
	localeType := graphql.NewObject(graphql.ObjectConfig{
		Name: "PreferenceLocale",
		Fields: graphql.Fields{
			"id": &graphql.Field{
				Type: graphql.NewNonNull(graphql.String),
				Resolve: func(p graphql.ResolveParams) (any, error) {
					return p.Source.(i18n.LocaleInfo).ID, nil
				},
			},
			"name": &graphql.Field{
				Type: graphql.NewNonNull(graphql.String),
				Resolve: func(p graphql.ResolveParams) (any, error) {
					return p.Source.(i18n.LocaleInfo).Name, nil
				},
			},
			"dir": &graphql.Field{
				Type: graphql.NewNonNull(graphql.String),
				Resolve: func(p graphql.ResolveParams) (any, error) {
					return string(p.Source.(i18n.LocaleInfo).Dir), nil
				},
			},
		},
	})

	calendarOptionType := graphql.NewObject(graphql.ObjectConfig{
		Name: "PreferenceCalendar",
		Fields: graphql.Fields{
			"id": &graphql.Field{
				Type: graphql.NewNonNull(graphql.String),
				Resolve: func(p graphql.ResolveParams) (any, error) {
					return p.Source.(ptime.Calendar).ID(), nil
				},
			},
			"name": &graphql.Field{
				Type: graphql.NewNonNull(graphql.String),
				Resolve: func(p graphql.ResolveParams) (any, error) {
					return p.Source.(ptime.Calendar).Name(), nil
				},
			},
		},
	})

	defaultsType := graphql.NewObject(graphql.ObjectConfig{
		Name: "UserPreferenceDefaults",
		Fields: graphql.Fields{
			"locale": &graphql.Field{
				Type: graphql.NewNonNull(graphql.String),
				Resolve: func(p graphql.ResolveParams) (any, error) {
					return p.Source.(preferenceDefaults).Locale, nil
				},
			},
			"calendar": &graphql.Field{
				Type: graphql.NewNonNull(graphql.String),
				Resolve: func(p graphql.ResolveParams) (any, error) {
					return p.Source.(preferenceDefaults).Calendar, nil
				},
			},
			"timezone": &graphql.Field{
				Type: graphql.NewNonNull(graphql.String),
				Resolve: func(p graphql.ResolveParams) (any, error) {
					return p.Source.(preferenceDefaults).Timezone, nil
				},
			},
			"menuDisplay": &graphql.Field{
				Type: graphql.NewNonNull(graphql.String),
				Resolve: func(p graphql.ResolveParams) (any, error) {
					return p.Source.(preferenceDefaults).MenuDisplay, nil
				},
			},
			"theme": &graphql.Field{
				Type: graphql.NewNonNull(graphql.String),
				Resolve: func(p graphql.ResolveParams) (any, error) {
					return p.Source.(preferenceDefaults).Theme, nil
				},
			},
		},
	})

	preferencesType := graphql.NewObject(graphql.ObjectConfig{
		Name: "UserPreferences",
		Fields: graphql.Fields{
			"locale": &graphql.Field{
				Type: graphql.NewNonNull(graphql.String),
				Resolve: func(p graphql.ResolveParams) (any, error) {
					return p.Source.(preferenceSnapshot).Locale, nil
				},
			},
			"dir": &graphql.Field{
				Type: graphql.NewNonNull(graphql.String),
				Resolve: func(p graphql.ResolveParams) (any, error) {
					return string(i18n.Info(p.Source.(preferenceSnapshot).Locale).Dir), nil
				},
			},
			"calendar": &graphql.Field{
				Type: graphql.NewNonNull(graphql.String),
				Resolve: func(p graphql.ResolveParams) (any, error) {
					return p.Source.(preferenceSnapshot).Calendar, nil
				},
			},
			"timezone": &graphql.Field{
				Type: graphql.NewNonNull(graphql.String),
				Resolve: func(p graphql.ResolveParams) (any, error) {
					return p.Source.(preferenceSnapshot).Timezone, nil
				},
			},
			"menuDisplay": &graphql.Field{
				Type: graphql.NewNonNull(graphql.String),
				Resolve: func(p graphql.ResolveParams) (any, error) {
					return p.Source.(preferenceSnapshot).MenuDisplay, nil
				},
			},
			"theme": &graphql.Field{
				Type: graphql.NewNonNull(graphql.String),
				Resolve: func(p graphql.ResolveParams) (any, error) {
					return p.Source.(preferenceSnapshot).Theme, nil
				},
			},
			"hasPreferences": &graphql.Field{
				Type: graphql.NewNonNull(graphql.Boolean),
				Resolve: func(p graphql.ResolveParams) (any, error) {
					return p.Source.(preferenceSnapshot).HasPreferences, nil
				},
			},
			"defaults": &graphql.Field{
				Type: graphql.NewNonNull(defaultsType),
				Resolve: func(p graphql.ResolveParams) (any, error) {
					return p.Source.(preferenceSnapshot).Defaults, nil
				},
			},
			"locales": &graphql.Field{
				Type: graphql.NewNonNull(graphql.NewList(graphql.NewNonNull(localeType))),
				Resolve: func(p graphql.ResolveParams) (any, error) {
					return p.Source.(preferenceSnapshot).Locales, nil
				},
			},
			"calendars": &graphql.Field{
				Type: graphql.NewNonNull(graphql.NewList(graphql.NewNonNull(calendarOptionType))),
				Resolve: func(p graphql.ResolveParams) (any, error) {
					return p.Source.(preferenceSnapshot).Calendars, nil
				},
			},
		},
	})

	resolveSnapshot := func(p graphql.ResolveParams) (any, error) {
		principal, err := sdkgql.RequirePrincipal(p)
		if err != nil {
			return nil, err
		}
		ctx := p.Context
		if ctx == nil {
			ctx = context.Background()
		}
		stored, err := store.Get(ctx, principal.OrgID, principal.UserID)
		if err != nil {
			return nil, err
		}
		return buildSnapshot(stored), nil
	}

	host.GQL.RegisterQuery("userPreferences", &graphql.Field{
		Type:    graphql.NewNonNull(preferencesType),
		Resolve: resolveSnapshot,
	})

	host.GQL.RegisterMutation("updateUserPreferences", &graphql.Field{
		Type: graphql.NewNonNull(preferencesType),
		Args: graphql.FieldConfigArgument{
			"locale":      &graphql.ArgumentConfig{Type: graphql.NewNonNull(graphql.String)},
			"calendar":    &graphql.ArgumentConfig{Type: graphql.String},
			"timezone":    &graphql.ArgumentConfig{Type: graphql.String},
			"menuDisplay": &graphql.ArgumentConfig{Type: graphql.NewNonNull(graphql.String)},
			"theme":       &graphql.ArgumentConfig{Type: graphql.NewNonNull(graphql.String)},
		},
		Resolve: func(p graphql.ResolveParams) (any, error) {
			principal, err := sdkgql.RequirePrincipal(p)
			if err != nil {
				return nil, err
			}
			locale, _ := p.Args["locale"].(string)
			calendar, _ := p.Args["calendar"].(string)
			timezone, _ := p.Args["timezone"].(string)
			menuDisplay, _ := p.Args["menuDisplay"].(string)
			theme, _ := p.Args["theme"].(string)
			if calendar == "" {
				calendar = config.DefaultCalendar()
			}
			if timezone == "" {
				timezone = config.DefaultTimezone()
			}
			pref, err := validateDisplayPreference(locale, calendar, timezone, menuDisplay, theme)
			if err != nil {
				return nil, err
			}
			ctx := p.Context
			if ctx == nil {
				ctx = context.Background()
			}
			if err := store.Upsert(ctx, principal.OrgID, principal.UserID, pref); err != nil {
				return nil, err
			}
			return buildSnapshot(&pref), nil
		},
	})

	host.GQL.RegisterMutation("resetUserPreferences", &graphql.Field{
		Type: graphql.NewNonNull(preferencesType),
		Resolve: func(p graphql.ResolveParams) (any, error) {
			principal, err := sdkgql.RequirePrincipal(p)
			if err != nil {
				return nil, err
			}
			ctx := p.Context
			if ctx == nil {
				ctx = context.Background()
			}
			if err := store.Delete(ctx, principal.OrgID, principal.UserID); err != nil {
				return nil, err
			}
			return buildSnapshot(nil), nil
		},
	})
}
