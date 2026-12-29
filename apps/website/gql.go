package website

import (
	"context"
	"encoding/json"
	"net/http"
	"strings"

	"kaizengo/internal/runtime/engine"

	"github.com/go-chi/chi/v5"
	"github.com/graphql-go/graphql"
	"github.com/graphql-go/graphql/language/ast"
)

// publicGraphQL serves a read-only GraphQL API over a site's published content,
// generated from the same models as the REST endpoints. Custom frontends (and
// the Next.js boilerplate SDK) can query site config, pages, posts, categories,
// tags and navigation from one endpoint:
//
//	POST /api/website/public/sites/{siteSlug}/graphql
func (h *publicHandlers) publicGraphQL(w http.ResponseWriter, r *http.Request) {
	siteSlug := chi.URLParam(r, "siteSlug")
	ic := engine.WithInternal(r.Context())
	siteRec, ok := h.activeSite(ic, siteSlug)
	if !ok {
		writeError(w, http.StatusNotFound, "site not found")
		return
	}

	r.Body = http.MaxBytesReader(w, r.Body, 1<<20)
	defer r.Body.Close()
	var req struct {
		Query         string         `json:"query"`
		Variables     map[string]any `json:"variables"`
		OperationName string         `json:"operationName"`
	}
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		writeError(w, http.StatusBadRequest, "invalid GraphQL request body")
		return
	}
	if strings.TrimSpace(req.Query) == "" {
		writeError(w, http.StatusBadRequest, "query is required")
		return
	}

	schema := h.publicGraphQLSchema(r.Context(), ic, siteRec)
	result := graphql.Do(graphql.Params{
		Schema:         schema,
		RequestString:  req.Query,
		VariableValues: req.Variables,
		OperationName:  req.OperationName,
		Context:        r.Context(),
	})
	writeJSON(w, http.StatusOK, result)
}

func jsonScalar() *graphql.Scalar {
	return graphql.NewScalar(graphql.ScalarConfig{
		Name:        "JSON",
		Description: "Arbitrary JSON value",
		Serialize:   func(v any) any { return v },
		ParseValue:  func(v any) any { return v },
		ParseLiteral: func(valueAST ast.Value) any {
			switch v := valueAST.(type) {
			case *ast.StringValue:
				return v.Value
			case *ast.IntValue:
				return v.Value
			case *ast.FloatValue:
				return v.Value
			case *ast.BooleanValue:
				return v.Value
			}
			return nil
		},
	})
}

func (h *publicHandlers) publicGraphQLSchema(ctx context.Context, ic context.Context, siteRec engine.Record) graphql.Schema {
	jsonType := jsonScalar()

	taxonomyType := graphql.NewObject(graphql.ObjectConfig{
		Name: "Taxonomy",
		Fields: graphql.Fields{
			"id":          &graphql.Field{Type: graphql.NewNonNull(graphql.ID)},
			"name":        &graphql.Field{Type: graphql.NewNonNull(graphql.String)},
			"slug":        &graphql.Field{Type: graphql.NewNonNull(graphql.String)},
			"description": &graphql.Field{Type: graphql.String},
			"parentId":    &graphql.Field{Type: graphql.String},
			"sortOrder":   &graphql.Field{Type: graphql.Int},
			"count":       &graphql.Field{Type: graphql.Int},
		},
	})

	navType := graphql.NewObject(graphql.ObjectConfig{
		Name: "NavItem",
		Fields: graphql.Fields{
			"title": &graphql.Field{Type: graphql.NewNonNull(graphql.String)},
			"path":  &graphql.Field{Type: graphql.NewNonNull(graphql.String)},
			"order": &graphql.Field{Type: graphql.NewNonNull(graphql.Int)},
		},
	})

	translationType := graphql.NewObject(graphql.ObjectConfig{
		Name: "Translation",
		Fields: graphql.Fields{
			"locale": &graphql.Field{Type: graphql.NewNonNull(graphql.String)},
			"path":   &graphql.Field{Type: graphql.NewNonNull(graphql.String)},
			"title":  &graphql.Field{Type: graphql.String},
			"kind":   &graphql.Field{Type: graphql.String},
		},
	})

	contentType := graphql.NewObject(graphql.ObjectConfig{
		Name: "Content",
		Fields: graphql.Fields{
			"id":            &graphql.Field{Type: graphql.NewNonNull(graphql.ID)},
			"kind":          &graphql.Field{Type: graphql.String},
			"title":         &graphql.Field{Type: graphql.NewNonNull(graphql.String)},
			"slug":          &graphql.Field{Type: graphql.NewNonNull(graphql.String)},
			"path":          &graphql.Field{Type: graphql.NewNonNull(graphql.String)},
			"locale":        &graphql.Field{Type: graphql.String},
			"translationId": &graphql.Field{Type: graphql.String},
			"translations":  &graphql.Field{Type: graphql.NewNonNull(graphql.NewList(graphql.NewNonNull(translationType)))},
			"excerpt":       &graphql.Field{Type: graphql.String},
			"body":          &graphql.Field{Type: jsonType},
			"seo":           &graphql.Field{Type: jsonType},
			"authorName":    &graphql.Field{Type: graphql.String},
			"categories":    &graphql.Field{Type: graphql.NewNonNull(graphql.NewList(graphql.NewNonNull(taxonomyType)))},
			"tags":          &graphql.Field{Type: graphql.NewNonNull(graphql.NewList(graphql.NewNonNull(taxonomyType)))},
			"coverImage":    &graphql.Field{Type: graphql.String},
			"featured":      &graphql.Field{Type: graphql.NewNonNull(graphql.Boolean)},
			"showInNav":     &graphql.Field{Type: graphql.NewNonNull(graphql.Boolean)},
			"sortOrder":     &graphql.Field{Type: graphql.NewNonNull(graphql.Int)},
			"ssr":           &graphql.Field{Type: graphql.NewNonNull(graphql.Boolean)},
			"version":       &graphql.Field{Type: graphql.NewNonNull(graphql.Int)},
			"publishedAt":   &graphql.Field{Type: graphql.String},
		},
	})

	siteType := graphql.NewObject(graphql.ObjectConfig{
		Name: "Site",
		Fields: graphql.Fields{
			"id":            &graphql.Field{Type: graphql.NewNonNull(graphql.ID)},
			"title":         &graphql.Field{Type: graphql.String},
			"description":   &graphql.Field{Type: graphql.String},
			"slug":          &graphql.Field{Type: graphql.NewNonNull(graphql.String)},
			"domain":        &graphql.Field{Type: graphql.String},
			"rootMode":      &graphql.Field{Type: graphql.NewNonNull(graphql.Boolean)},
			"basePath":      &graphql.Field{Type: graphql.NewNonNull(graphql.String)},
			"logo":          &graphql.Field{Type: graphql.String},
			"favicon":       &graphql.Field{Type: graphql.String},
			"defaultLocale": &graphql.Field{Type: graphql.String},
			"locales":       &graphql.Field{Type: graphql.NewNonNull(graphql.NewList(graphql.NewNonNull(graphql.String)))},
			"theme":         &graphql.Field{Type: jsonType},
			"seoDefaults":   &graphql.Field{Type: jsonType},
			"navigation":    &graphql.Field{Type: graphql.NewNonNull(graphql.NewList(graphql.NewNonNull(navType)))},
		},
	})

	defaultLocale := func(raw string) string {
		locale := strings.TrimSpace(raw)
		if locale != "" {
			return locale
		}
		locale = recString(siteRec, "defaultLocale")
		if locale == "" {
			locale = "en"
		}
		return locale
	}

	contentMap := func(rec engine.Record) map[string]any {
		resp := h.publishedToResponse(ic, rec)
		translationLinks := make([]map[string]any, 0, len(resp.Translations))
		for _, tr := range resp.Translations {
			translationLinks = append(translationLinks, map[string]any{
				"locale": tr.Locale,
				"path":   tr.Path,
				"title":  tr.Title,
				"kind":   tr.Kind,
			})
		}
		return map[string]any{
			"id":            resp.ID,
			"kind":          recString(rec, "kind"),
			"title":         resp.Title,
			"slug":          resp.Slug,
			"path":          recString(rec, "path"),
			"locale":        resp.Locale,
			"translationId": resp.TranslationID,
			"translations":  translationLinks,
			"excerpt":       resp.Excerpt,
			"body":          resp.Body,
			"seo":           resp.SEO,
			"authorName":    resp.AuthorName,
			"categories":    taxonomyRefMaps(resp.Categories),
			"tags":          taxonomyRefMaps(resp.Tags),
			"coverImage":    resp.CoverImage,
			"featured":      resp.Featured,
			"showInNav":     resp.ShowInNav,
			"sortOrder":     int(resp.SortOrder),
			"ssr":           resp.SSR,
			"version":       int(resp.Version),
			"publishedAt":   resp.PublishedAt,
		}
	}

	siteMap := func() map[string]any {
		site := h.siteToResponse(ic, siteRec)
		navigation := make([]map[string]any, 0, len(site.Navigation))
		for _, item := range site.Navigation {
			navigation = append(navigation, map[string]any{"title": item.Title, "path": item.Path, "order": item.Order})
		}
		return map[string]any{
			"id":            site.ID,
			"title":         site.Title,
			"description":   site.Description,
			"slug":          site.Slug,
			"domain":        site.Domain,
			"rootMode":      site.RootMode,
			"basePath":      site.BasePath,
			"logo":          site.Logo,
			"favicon":       site.Favicon,
			"defaultLocale": site.DefaultLocale,
			"locales":       site.Locales,
			"theme":         site.Theme,
			"seoDefaults":   site.SEODefaults,
			"navigation":    navigation,
		}
	}

	taxonomyItems := func(locale, model, snapshotField string) []map[string]any {
		siteID := recString(siteRec, "id")
		orgID := recString(siteRec, "orgId")
		rows, err := h.models.List(ic, orgID, model)
		if err != nil {
			return []map[string]any{}
		}
		counts := map[string]int{}
		for _, item := range h.publishedForSite(ic, siteRec, locale, "entry") {
			for _, ref := range parseTaxonomyRefs(item[snapshotField]) {
				counts[ref.ID]++
			}
		}
		out := make([]map[string]any, 0, len(rows))
		for _, row := range rows {
			if recString(row, "siteId") != siteID || !recBool(row, "active") {
				continue
			}
			id := recString(row, "id")
			out = append(out, map[string]any{
				"id":          id,
				"name":        recString(row, "name"),
				"slug":        recString(row, "slug"),
				"description": recString(row, "description"),
				"parentId":    recString(row, "parentId"),
				"sortOrder":   int(recInt64(row, "sortOrder")),
				"count":       counts[id],
			})
		}
		return out
	}

	entriesFor := func(locale, category, tag, q string, featured *bool) []map[string]any {
		rows := h.publishedForSite(ic, siteRec, defaultLocale(locale), "entry")
		out := make([]map[string]any, 0, len(rows))
		ql := strings.ToLower(strings.TrimSpace(q))
		for _, row := range rows {
			item := h.publishedToResponse(ic, row)
			if featured != nil && item.Featured != *featured {
				continue
			}
			if category != "" && !hasRefSlug(item.Categories, category) {
				continue
			}
			if tag != "" && !hasRefSlug(item.Tags, tag) {
				continue
			}
			if ql != "" && !strings.Contains(strings.ToLower(item.Title+" "+item.Excerpt), ql) {
				continue
			}
			out = append(out, contentMap(row))
		}
		return out
	}

	fields := graphql.Fields{
		"site": &graphql.Field{
			Type: graphql.NewNonNull(siteType),
			Resolve: func(p graphql.ResolveParams) (any, error) {
				if updated := h.maybeReloadDevSeed(p.Context, siteRec); updated != nil {
					siteRec = updated
				}
				return siteMap(), nil
			},
		},
		"navigation": &graphql.Field{
			Type: graphql.NewNonNull(graphql.NewList(graphql.NewNonNull(navType))),
			Args: graphql.FieldConfigArgument{
				"locale": &graphql.ArgumentConfig{Type: graphql.String},
			},
			Resolve: func(p graphql.ResolveParams) (any, error) {
				locale := defaultLocale(argString(p.Args, "locale"))
				nav := h.navigationForSite(ic, siteRec, locale)
				out := make([]map[string]any, 0, len(nav))
				for _, item := range nav {
					out = append(out, map[string]any{"title": item.Title, "path": item.Path, "order": item.Order})
				}
				return out, nil
			},
		},
		"pages": &graphql.Field{
			Type: graphql.NewNonNull(graphql.NewList(graphql.NewNonNull(contentType))),
			Args: graphql.FieldConfigArgument{
				"locale": &graphql.ArgumentConfig{Type: graphql.String},
			},
			Resolve: func(p graphql.ResolveParams) (any, error) {
				locale := defaultLocale(argString(p.Args, "locale"))
				rows := h.publishedForSite(ic, siteRec, locale, "page")
				out := make([]map[string]any, 0, len(rows))
				for _, row := range rows {
					out = append(out, contentMap(row))
				}
				return out, nil
			},
		},
		"page": &graphql.Field{
			Type: contentType,
			Args: graphql.FieldConfigArgument{
				"slug":   &graphql.ArgumentConfig{Type: graphql.NewNonNull(graphql.String)},
				"locale": &graphql.ArgumentConfig{Type: graphql.String},
			},
			Resolve: func(p graphql.ResolveParams) (any, error) {
				slug := argString(p.Args, "slug")
				locale := defaultLocale(argString(p.Args, "locale"))
				rec, ok := h.findPublished(ic, recString(siteRec, "orgId"), recString(siteRec, "id"), locale, slug, "page")
				if !ok {
					return nil, nil
				}
				return contentMap(rec), nil
			},
		},
		"content": &graphql.Field{
			Type: contentType,
			Args: graphql.FieldConfigArgument{
				"path":   &graphql.ArgumentConfig{Type: graphql.NewNonNull(graphql.String)},
				"locale": &graphql.ArgumentConfig{Type: graphql.String},
			},
			Resolve: func(p graphql.ResolveParams) (any, error) {
				path := strings.Trim(strings.TrimSpace(argString(p.Args, "path")), "/")
				if path == "" {
					path = "home"
				}
				locale := defaultLocale(argString(p.Args, "locale"))
				rec, ok := h.findPublished(ic, recString(siteRec, "orgId"), recString(siteRec, "id"), locale, path, "")
				if !ok {
					return nil, nil
				}
				return contentMap(rec), nil
			},
		},
		"posts": &graphql.Field{
			Type: graphql.NewNonNull(graphql.NewList(graphql.NewNonNull(contentType))),
			Args: graphql.FieldConfigArgument{
				"locale":   &graphql.ArgumentConfig{Type: graphql.String},
				"category": &graphql.ArgumentConfig{Type: graphql.String},
				"tag":      &graphql.ArgumentConfig{Type: graphql.String},
				"featured": &graphql.ArgumentConfig{Type: graphql.Boolean},
				"q":        &graphql.ArgumentConfig{Type: graphql.String},
			},
			Resolve: func(p graphql.ResolveParams) (any, error) {
				var featured *bool
				if v, ok := p.Args["featured"].(bool); ok {
					featured = &v
				}
				return entriesFor(
					argString(p.Args, "locale"),
					argString(p.Args, "category"),
					argString(p.Args, "tag"),
					argString(p.Args, "q"),
					featured,
				), nil
			},
		},
		"post": &graphql.Field{
			Type: contentType,
			Args: graphql.FieldConfigArgument{
				"slug":   &graphql.ArgumentConfig{Type: graphql.NewNonNull(graphql.String)},
				"locale": &graphql.ArgumentConfig{Type: graphql.String},
			},
			Resolve: func(p graphql.ResolveParams) (any, error) {
				slug := argString(p.Args, "slug")
				locale := defaultLocale(argString(p.Args, "locale"))
				rec, ok := h.findPublished(ic, recString(siteRec, "orgId"), recString(siteRec, "id"), locale, slug, "entry")
				if !ok {
					return nil, nil
				}
				return contentMap(rec), nil
			},
		},
		"categories": &graphql.Field{
			Type: graphql.NewNonNull(graphql.NewList(graphql.NewNonNull(taxonomyType))),
			Args: graphql.FieldConfigArgument{
				"locale": &graphql.ArgumentConfig{Type: graphql.String},
			},
			Resolve: func(p graphql.ResolveParams) (any, error) {
				return taxonomyItems(defaultLocale(argString(p.Args, "locale")), "category", "categories"), nil
			},
		},
		"tags": &graphql.Field{
			Type: graphql.NewNonNull(graphql.NewList(graphql.NewNonNull(taxonomyType))),
			Args: graphql.FieldConfigArgument{
				"locale": &graphql.ArgumentConfig{Type: graphql.String},
			},
			Resolve: func(p graphql.ResolveParams) (any, error) {
				return taxonomyItems(defaultLocale(argString(p.Args, "locale")), "tag", "tags"), nil
			},
		},
	}

	schema, _ := graphql.NewSchema(graphql.SchemaConfig{
		Query: graphql.NewObject(graphql.ObjectConfig{
			Name:   "PublicQuery",
			Fields: fields,
		}),
	})
	return schema
}

func taxonomyRefMaps(refs []taxonomyRef) []map[string]any {
	out := make([]map[string]any, 0, len(refs))
	for _, ref := range refs {
		out = append(out, map[string]any{
			"id":   ref.ID,
			"name": ref.Name,
			"slug": ref.Slug,
		})
	}
	return out
}

func argString(args map[string]any, key string) string {
	if v, ok := args[key].(string); ok {
		return v
	}
	return ""
}
