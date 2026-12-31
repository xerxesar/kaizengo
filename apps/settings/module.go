package settings

//go:generate go run ../../cmd/kaizengo gen-types settings

import (
	"fmt"
	"strings"

	"kaizengo/internal/host/module"
	"kaizengo/internal/platform/config"
	"kaizengo/internal/platform/i18n"
	ptime "kaizengo/internal/platform/time"
	"kaizengo/internal/runtime/engine"

	"github.com/graphql-go/graphql"
)

const appName = "settings"
const appVersion = "0.1.0"

func init() {
	module.Register(engine.New(engine.Options{
		AppName: appName,
		Version: appVersion,
		Setup:   setup,
	}))
}

type snapshot struct {
	Locale          string
	Locales         []i18n.LocaleInfo
	DefaultCalendar string
	Timezone        string
	ShellTitle      string
	Theme           string
	MenuDisplay     string
	Calendars       []ptime.Calendar
}

func setup(host *module.Host, _ *engine.EventsSetup) error {
	calType := graphql.NewObject(graphql.ObjectConfig{
		Name: "SettingsCalendar",
		Fields: graphql.Fields{
			"id": &graphql.Field{
				Type: graphql.NewNonNull(graphql.String),
				Resolve: func(p graphql.ResolveParams) (any, error) {
					return p.Source.(ptime.Calendar).ID(), nil
				},
			},
			"enabled": &graphql.Field{
				Type: graphql.NewNonNull(graphql.Boolean),
				Resolve: func(p graphql.ResolveParams) (any, error) {
					return ptime.Enabled(p.Source.(ptime.Calendar).ID()), nil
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

	localeType := graphql.NewObject(graphql.ObjectConfig{
		Name: "LocaleInfo",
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

	settingsType := graphql.NewObject(graphql.ObjectConfig{
		Name: "PlatformSettings",
		Fields: graphql.Fields{
			"locale": &graphql.Field{
				Type: graphql.NewNonNull(graphql.String),
				Resolve: func(p graphql.ResolveParams) (any, error) {
					return p.Source.(snapshot).Locale, nil
				},
			},
			"locales": &graphql.Field{
				Type: graphql.NewNonNull(graphql.NewList(graphql.NewNonNull(localeType))),
				Resolve: func(p graphql.ResolveParams) (any, error) {
					return p.Source.(snapshot).Locales, nil
				},
			},
			"dir": &graphql.Field{
				Type: graphql.NewNonNull(graphql.String),
				Resolve: func(p graphql.ResolveParams) (any, error) {
					return string(i18n.Info(p.Source.(snapshot).Locale).Dir), nil
				},
			},
			"defaultCalendar": &graphql.Field{
				Type: graphql.NewNonNull(graphql.String),
				Resolve: func(p graphql.ResolveParams) (any, error) {
					return p.Source.(snapshot).DefaultCalendar, nil
				},
			},
			"timezone": &graphql.Field{
				Type: graphql.NewNonNull(graphql.String),
				Resolve: func(p graphql.ResolveParams) (any, error) {
					return p.Source.(snapshot).Timezone, nil
				},
			},
			"shellTitle": &graphql.Field{
				Type: graphql.NewNonNull(graphql.String),
				Resolve: func(p graphql.ResolveParams) (any, error) {
					return p.Source.(snapshot).ShellTitle, nil
				},
			},
			"theme": &graphql.Field{
				Type: graphql.NewNonNull(graphql.String),
				Resolve: func(p graphql.ResolveParams) (any, error) {
					return p.Source.(snapshot).Theme, nil
				},
			},
			"menuDisplay": &graphql.Field{
				Type: graphql.NewNonNull(graphql.String),
				Resolve: func(p graphql.ResolveParams) (any, error) {
					return p.Source.(snapshot).MenuDisplay, nil
				},
			},
			"calendars": &graphql.Field{
				Type: graphql.NewNonNull(graphql.NewList(graphql.NewNonNull(calType))),
				Resolve: func(p graphql.ResolveParams) (any, error) {
					return p.Source.(snapshot).Calendars, nil
				},
			},
			"labels": &graphql.Field{
				Type: graphql.NewNonNull(graphql.NewObject(graphql.ObjectConfig{
					Name: "SettingsLabels",
					Fields: graphql.Fields{
						"title":    labelField("settings.title"),
						"subtitle": labelField("settings.subtitle"),
						"locale":   labelField("settings.locale"),
						"calendar": labelField("settings.calendar"),
						"shell":    labelField("settings.shell"),
						"save":     labelField("settings.save"),
						"saved":    labelField("settings.saved"),
					},
				})),
				Resolve: func(graphql.ResolveParams) (any, error) {
					return struct{}{}, nil
				},
			},
		},
	})

	snap := func() snapshot {
		return snapshot{
			Locale:          i18n.Locale(),
			Locales:         i18n.LocaleInfos(),
			DefaultCalendar: config.DefaultCalendar(),
			Timezone:        config.DefaultTimezone(),
			ShellTitle:      config.ShellTitle(),
			Theme:           config.Theme(),
			MenuDisplay:     config.MenuDisplay(),
			Calendars:       ptime.List(),
		}
	}

	host.GQL.RegisterQuery("settings", &graphql.Field{
		Type: graphql.NewNonNull(settingsType),
		Resolve: func(graphql.ResolveParams) (any, error) {
			return snap(), nil
		},
	})

	host.GQL.RegisterMutation("updateSettings", &graphql.Field{
		Type: graphql.NewNonNull(settingsType),
		Args: graphql.FieldConfigArgument{
			"locale":           &graphql.ArgumentConfig{Type: graphql.String},
			"defaultCalendar":  &graphql.ArgumentConfig{Type: graphql.String},
			"timezone":         &graphql.ArgumentConfig{Type: graphql.String},
			"enabledCalendars": &graphql.ArgumentConfig{Type: graphql.NewList(graphql.NewNonNull(graphql.String))},
			"shellTitle":       &graphql.ArgumentConfig{Type: graphql.String},
			"theme":            &graphql.ArgumentConfig{Type: graphql.String},
			"menuDisplay":      &graphql.ArgumentConfig{Type: graphql.String},
		},
		Resolve: func(p graphql.ResolveParams) (any, error) {
			if v, ok := p.Args["locale"].(string); ok && v != "" {
				found := false
				for _, info := range i18n.LocaleInfos() {
					if info.ID == v {
						found = true
						break
					}
				}
				if !found {
					return nil, fmt.Errorf("unknown locale %q", v)
				}
				i18n.SetLocale(v)
			}
			if raw, ok := p.Args["enabledCalendars"]; ok {
				wanted := map[string]bool{}
				for _, id := range stringListArg(raw) {
					c, ok := ptime.Get(id)
					if !ok {
						return nil, fmt.Errorf("unknown calendar %q", id)
					}
					wanted[c.ID()] = true
				}
				wanted["gregorian"] = true
				for _, c := range ptime.List() {
					if err := ptime.SetEnabled(c.ID(), wanted[c.ID()]); err != nil {
						return nil, err
					}
				}
			}
			if v, ok := p.Args["defaultCalendar"].(string); ok && v != "" {
				c, ok := ptime.Get(v)
				if !ok {
					return nil, fmt.Errorf("unknown calendar %q", v)
				}
				if !ptime.Enabled(c.ID()) {
					return nil, fmt.Errorf("calendar %q is not enabled", c.ID())
				}
				config.SetDefaultCalendar(c.ID())
			}
			if v, ok := p.Args["timezone"].(string); ok && strings.TrimSpace(v) != "" {
				if err := config.SetDefaultTimezone(v); err != nil {
					return nil, fmt.Errorf("unknown timezone %q", v)
				}
			}
			if v, ok := p.Args["shellTitle"].(string); ok && v != "" {
				config.SetShellTitle(v)
			}
			if v, ok := p.Args["theme"].(string); ok && strings.TrimSpace(v) != "" {
				v = strings.TrimSpace(v)
				if !config.ValidTheme(v) {
					return nil, fmt.Errorf("unknown theme %q", v)
				}
				config.SetTheme(v)
			}
			if v, ok := p.Args["menuDisplay"].(string); ok && strings.TrimSpace(v) != "" {
				v = strings.TrimSpace(v)
				if !config.ValidMenuDisplay(v) {
					return nil, fmt.Errorf("unknown menu display %q", v)
				}
				config.SetMenuDisplay(v)
			}
			return snap(), nil
		},
	})

	registerAppsMenu(host)
	registerAI(host)

	return nil
}

func registerAppsMenu(host *module.Host) {
	appsMenuType := graphql.NewObject(graphql.ObjectConfig{
		Name: "AppsMenuSettings",
		Fields: graphql.Fields{
			"layout": &graphql.Field{
				Type: graphql.NewNonNull(graphql.String),
				Resolve: func(p graphql.ResolveParams) (any, error) {
					return p.Source.(config.AppsMenuSettings).Layout, nil
				},
			},
			"columns": &graphql.Field{
				Type: graphql.NewNonNull(graphql.Int),
				Resolve: func(p graphql.ResolveParams) (any, error) {
					return p.Source.(config.AppsMenuSettings).Columns, nil
				},
			},
			"categoryOrder": &graphql.Field{
				Type: graphql.NewNonNull(graphql.NewList(graphql.NewNonNull(graphql.String))),
				Resolve: func(p graphql.ResolveParams) (any, error) {
					return p.Source.(config.AppsMenuSettings).CategoryOrder, nil
				},
			},
			"hiddenApps": &graphql.Field{
				Type: graphql.NewNonNull(graphql.NewList(graphql.NewNonNull(graphql.String))),
				Resolve: func(p graphql.ResolveParams) (any, error) {
					return p.Source.(config.AppsMenuSettings).HiddenApps, nil
				},
			},
		},
	})

	host.GQL.RegisterQuery("appsMenu", &graphql.Field{
		Type: graphql.NewNonNull(appsMenuType),
		Resolve: func(graphql.ResolveParams) (any, error) {
			return config.AppsMenu(), nil
		},
	})

	host.GQL.RegisterMutation("updateAppsMenu", &graphql.Field{
		Type: graphql.NewNonNull(appsMenuType),
		Args: graphql.FieldConfigArgument{
			"layout":        &graphql.ArgumentConfig{Type: graphql.String},
			"columns":       &graphql.ArgumentConfig{Type: graphql.Int},
			"categoryOrder": &graphql.ArgumentConfig{Type: graphql.NewList(graphql.NewNonNull(graphql.String))},
			"hiddenApps":    &graphql.ArgumentConfig{Type: graphql.NewList(graphql.NewNonNull(graphql.String))},
		},
		Resolve: func(p graphql.ResolveParams) (any, error) {
			next := config.AppsMenu()
			if v, ok := p.Args["layout"].(string); ok && strings.TrimSpace(v) != "" {
				next.Layout = v
			}
			if v, ok := p.Args["columns"].(int); ok {
				next.Columns = v
			}
			if raw, ok := p.Args["categoryOrder"]; ok {
				next.CategoryOrder = stringListArg(raw)
			}
			if raw, ok := p.Args["hiddenApps"]; ok {
				next.HiddenApps = stringListArg(raw)
			}
			return config.UpdateAppsMenu(next)
		},
	})
}

func stringListArg(v any) []string {
	switch list := v.(type) {
	case []string:
		return append([]string(nil), list...)
	case []any:
		out := make([]string, 0, len(list))
		for _, item := range list {
			if s, ok := item.(string); ok {
				out = append(out, s)
			}
		}
		return out
	default:
		return nil
	}
}

func labelField(key string) *graphql.Field {
	return &graphql.Field{
		Type: graphql.NewNonNull(graphql.String),
		Resolve: func(graphql.ResolveParams) (any, error) {
			return i18n.T(key), nil
		},
	}
}
