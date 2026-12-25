package gql

import (
	"strings"

	"kaizengo/internal/host/auth"
	"kaizengo/internal/host/module"
	"kaizengo/internal/platform/listpresets"

	"github.com/graphql-go/graphql"
)

type presetSource struct{ listpresets.Preset }

// Register adds list view preset queries/mutations to the host GraphQL schema.
func Register(host *module.Host) {
	presetType := graphql.NewObject(graphql.ObjectConfig{
		Name: "ListViewPreset",
		Fields: graphql.Fields{
			"id": &graphql.Field{
				Type: graphql.NewNonNull(graphql.String),
				Resolve: func(p graphql.ResolveParams) (any, error) {
					return p.Source.(presetSource).ID, nil
				},
			},
			"model": &graphql.Field{
				Type: graphql.NewNonNull(graphql.String),
				Resolve: func(p graphql.ResolveParams) (any, error) {
					return p.Source.(presetSource).Model, nil
				},
			},
			"name": &graphql.Field{
				Type: graphql.NewNonNull(graphql.String),
				Resolve: func(p graphql.ResolveParams) (any, error) {
					return p.Source.(presetSource).Name, nil
				},
			},
			"ownerId": &graphql.Field{
				Type: graphql.NewNonNull(graphql.String),
				Resolve: func(p graphql.ResolveParams) (any, error) {
					return p.Source.(presetSource).OwnerID, nil
				},
			},
			"shared": &graphql.Field{
				Type: graphql.NewNonNull(graphql.Boolean),
				Resolve: func(p graphql.ResolveParams) (any, error) {
					return p.Source.(presetSource).Shared, nil
				},
			},
			"isDefault": &graphql.Field{
				Type: graphql.NewNonNull(graphql.Boolean),
				Resolve: func(p graphql.ResolveParams) (any, error) {
					return p.Source.(presetSource).IsDefault, nil
				},
			},
			"predefined": &graphql.Field{
				Type: graphql.NewNonNull(graphql.Boolean),
				Resolve: func(p graphql.ResolveParams) (any, error) {
					return p.Source.(presetSource).Predefined, nil
				},
			},
			"pageSize": &graphql.Field{
				Type: graphql.Int,
				Resolve: func(p graphql.ResolveParams) (any, error) {
					v := p.Source.(presetSource).PageSize
					if v <= 0 {
						return nil, nil
					}
					return v, nil
				},
			},
			"q": &graphql.Field{
				Type: graphql.String,
				Resolve: func(p graphql.ResolveParams) (any, error) {
					return p.Source.(presetSource).Q, nil
				},
			},
			"searchIn": &graphql.Field{
				Type: graphql.NewList(graphql.NewNonNull(graphql.String)),
				Resolve: func(p graphql.ResolveParams) (any, error) {
					return p.Source.(presetSource).SearchIn, nil
				},
			},
			"domain": &graphql.Field{
				Type: graphql.String,
				Resolve: func(p graphql.ResolveParams) (any, error) {
					return p.Source.(presetSource).Domain, nil
				},
			},
			"groupBy": &graphql.Field{
				Type: graphql.NewList(graphql.NewNonNull(graphql.String)),
				Resolve: func(p graphql.ResolveParams) (any, error) {
					return p.Source.(presetSource).GroupBy, nil
				},
			},
			"mapState": &graphql.Field{
				Type: graphql.String,
				Resolve: func(p graphql.ResolveParams) (any, error) {
					return p.Source.(presetSource).MapState, nil
				},
			},
			"createdAt": &graphql.Field{
				Type: graphql.NewNonNull(graphql.String),
				Resolve: func(p graphql.ResolveParams) (any, error) {
					return p.Source.(presetSource).CreatedAt.Format("2006-01-02T15:04:05Z07:00"), nil
				},
			},
			"updatedAt": &graphql.Field{
				Type: graphql.NewNonNull(graphql.String),
				Resolve: func(p graphql.ResolveParams) (any, error) {
					return p.Source.(presetSource).UpdatedAt.Format("2006-01-02T15:04:05Z07:00"), nil
				},
			},
		},
	})

	wrap := func(items []listpresets.Preset) []presetSource {
		out := make([]presetSource, len(items))
		for i, item := range items {
			out[i] = presetSource{item}
		}
		return out
	}

	host.GQL.RegisterQuery("listViewPresets", &graphql.Field{
		Type:        graphql.NewNonNull(graphql.NewList(graphql.NewNonNull(presetType))),
		Description: "List saved search/filter/group presets visible to the signed-in user for a model (own + shared).",
		Args: graphql.FieldConfigArgument{
			"model": &graphql.ArgumentConfig{Type: graphql.NewNonNull(graphql.String), Description: "Model key, e.g. crm.lead"},
		},
		Resolve: func(p graphql.ResolveParams) (any, error) {
			pr, err := auth.MustPrincipal(p.Context)
			if err != nil {
				return nil, err
			}
			model, _ := p.Args["model"].(string)
			items, err := listpresets.List(p.Context, pr.OrgID, strings.TrimSpace(model), pr.UserID)
			if err != nil {
				return nil, err
			}
			return wrap(items), nil
		},
	})

	host.GQL.RegisterQuery("defaultListViewPreset", &graphql.Field{
		Type:        presetType,
		Description: "Return the signed-in user's default saved list preset for a model, if any.",
		Args: graphql.FieldConfigArgument{
			"model": &graphql.ArgumentConfig{Type: graphql.NewNonNull(graphql.String), Description: "Model key, e.g. crm.lead"},
		},
		Resolve: func(p graphql.ResolveParams) (any, error) {
			pr, err := auth.MustPrincipal(p.Context)
			if err != nil {
				return nil, err
			}
			model, _ := p.Args["model"].(string)
			rec, err := listpresets.DefaultForUser(p.Context, pr.OrgID, strings.TrimSpace(model), pr.UserID)
			if err != nil || rec == nil {
				return nil, err
			}
			return presetSource{*rec}, nil
		},
	})

	saveInput := graphql.NewInputObject(graphql.InputObjectConfig{
		Name:        "SaveListViewPresetInput",
		Description: "Saved list search/filter/group preset. Pass as JSON to the input argument; domain is a JSON domain string.",
		Fields: graphql.InputObjectConfigFieldMap{
			"id":         &graphql.InputObjectFieldConfig{Type: graphql.String, Description: "Existing preset id to update; omit to create."},
			"model":      &graphql.InputObjectFieldConfig{Type: graphql.NewNonNull(graphql.String), Description: "Model key, e.g. crm.lead."},
			"name":       &graphql.InputObjectFieldConfig{Type: graphql.NewNonNull(graphql.String), Description: "Preset display name."},
			"shared":     &graphql.InputObjectFieldConfig{Type: graphql.Boolean, Description: "Visible to other users in the org."},
			"isDefault":  &graphql.InputObjectFieldConfig{Type: graphql.Boolean, Description: "Apply automatically when opening this model."},
			"predefined": &graphql.InputObjectFieldConfig{Type: graphql.Boolean, Description: "Show in the Filters menu alongside app presets."},
			"pageSize":   &graphql.InputObjectFieldConfig{Type: graphql.Int, Description: "Rows per page for this preset."},
			"q":          &graphql.InputObjectFieldConfig{Type: graphql.String, Description: "Quick search text."},
			"searchIn":   &graphql.InputObjectFieldConfig{Type: graphql.NewList(graphql.NewNonNull(graphql.String)), Description: "Field names for q."},
			"domain":     &graphql.InputObjectFieldConfig{Type: graphql.String, Description: `JSON filter domain, e.g. '[["stage","=","won"]]'.`},
			"groupBy":    &graphql.InputObjectFieldConfig{Type: graphql.NewList(graphql.NewNonNull(graphql.String)), Description: "Group fields in nested order."},
			"mapState":   &graphql.InputObjectFieldConfig{Type: graphql.String, Description: "Optional JSON map legend state (visibility/colors/shapes/order)."},
		},
	})

	host.GQL.RegisterMutation("saveListViewPreset", &graphql.Field{
		Type:        graphql.NewNonNull(presetType),
		Description: "Create or update a saved list search/filter/group preset for the signed-in user.",
		Args: graphql.FieldConfigArgument{
			"input": &graphql.ArgumentConfig{Type: graphql.NewNonNull(saveInput), Description: "Preset fields as a JSON object."},
		},
		Resolve: func(p graphql.ResolveParams) (any, error) {
			pr, err := auth.MustPrincipal(p.Context)
			if err != nil {
				return nil, err
			}
			raw, _ := p.Args["input"].(map[string]any)
			in := listpresets.SaveInput{
				OrgID:   pr.OrgID,
				OwnerID: pr.UserID,
			}
			if v, ok := raw["id"].(string); ok {
				in.ID = v
			}
			if v, ok := raw["model"].(string); ok {
				in.Model = v
			}
			if v, ok := raw["name"].(string); ok {
				in.Name = v
			}
			if v, ok := raw["shared"].(bool); ok {
				in.Shared = v
			}
			if v, ok := raw["isDefault"].(bool); ok {
				in.IsDefault = v
			}
			if v, ok := raw["predefined"].(bool); ok {
				in.Predefined = v
			}
			switch v := raw["pageSize"].(type) {
			case int:
				in.PageSize = v
			case int32:
				in.PageSize = int(v)
			case int64:
				in.PageSize = int(v)
			case float64:
				in.PageSize = int(v)
			}
			if v, ok := raw["q"].(string); ok {
				in.Q = v
			}
			if v, ok := raw["domain"].(string); ok {
				in.Domain = v
			}
			in.SearchIn = stringSliceArg(raw["searchIn"])
			in.GroupBy = stringSliceArg(raw["groupBy"])
			if v, ok := raw["mapState"].(string); ok {
				in.MapState = v
			}
			rec, err := listpresets.Save(p.Context, in)
			if err != nil {
				return nil, err
			}
			return presetSource{rec}, nil
		},
	})

	host.GQL.RegisterMutation("deleteListViewPreset", &graphql.Field{
		Type:        graphql.NewNonNull(graphql.Boolean),
		Description: "Delete a saved list search/filter/group preset by id.",
		Args: graphql.FieldConfigArgument{
			"id": &graphql.ArgumentConfig{Type: graphql.NewNonNull(graphql.String), Description: "Preset id from listViewPresets."},
		},
		Resolve: func(p graphql.ResolveParams) (any, error) {
			pr, err := auth.MustPrincipal(p.Context)
			if err != nil {
				return nil, err
			}
			id, _ := p.Args["id"].(string)
			if err := listpresets.Delete(p.Context, pr.OrgID, id, pr.UserID); err != nil {
				return nil, err
			}
			return true, nil
		},
	})
}

func stringSliceArg(v any) []string {
	switch t := v.(type) {
	case []string:
		return t
	case []any:
		out := make([]string, 0, len(t))
		for _, item := range t {
			if s, ok := item.(string); ok && strings.TrimSpace(s) != "" {
				out = append(out, strings.TrimSpace(s))
			}
		}
		return out
	default:
		return nil
	}
}
