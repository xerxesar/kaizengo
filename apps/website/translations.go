package website

import (
	"fmt"
	"strings"

	"kaizengo/internal/runtime/engine"
)

func translatePage(c engine.HandlerCtx, args map[string]any) (any, error) {
	id := strings.TrimSpace(fmt.Sprint(args["id"]))
	locale := strings.TrimSpace(fmt.Sprint(args["locale"]))
	if id == "" || locale == "" {
		return nil, fmt.Errorf("translatePage: id and locale are required")
	}
	ic := engine.WithInternal(c.Context)
	source, err := c.Models.Get(ic, c.OrgID, "page", id)
	if err != nil {
		return nil, fmt.Errorf("translatePage: %w", err)
	}
	translationID := recString(source, "translationId")
	if translationID == "" {
		translationID = id
		if _, err := c.Models.Update(ic, c.OrgID, "page", id, map[string]any{"translationId": translationID}); err != nil {
			return nil, fmt.Errorf("translatePage: backfill translationId: %w", err)
		}
	}
	existing, _ := c.Models.List(ic, c.OrgID, "page")
	for _, row := range existing {
		if recString(row, "siteId") == recString(source, "siteId") &&
			recString(row, "translationId") == translationID &&
			strings.EqualFold(recString(row, "locale"), locale) {
			return nil, fmt.Errorf("translatePage: a %s translation already exists", locale)
		}
	}
	fields := map[string]any{
		"siteId":        recString(source, "siteId"),
		"title":         recString(source, "title"),
		"slug":          recString(source, "slug"),
		"locale":        locale,
		"translationId": translationID,
		"layout":        recString(source, "layout"),
		"excerpt":       recString(source, "excerpt"),
		"seo":           recString(source, "seo"),
		"parentId":      recString(source, "parentId"),
		"showInNav":     recBool(source, "showInNav"),
		"sortOrder":     recInt64(source, "sortOrder"),
		"ssr":           recBool(source, "ssr"),
		"status":        "draft",
	}
	return c.Models.Create(ic, c.OrgID, c.UserID, "page", fields)
}

func translateContentEntry(c engine.HandlerCtx, args map[string]any) (any, error) {
	id := strings.TrimSpace(fmt.Sprint(args["id"]))
	locale := strings.TrimSpace(fmt.Sprint(args["locale"]))
	if id == "" || locale == "" {
		return nil, fmt.Errorf("translateContentEntry: id and locale are required")
	}
	ic := engine.WithInternal(c.Context)
	source, err := c.Models.Get(ic, c.OrgID, "content_entry", id)
	if err != nil {
		return nil, fmt.Errorf("translateContentEntry: %w", err)
	}
	translationID := recString(source, "translationId")
	if translationID == "" {
		translationID = id
		if _, err := c.Models.Update(ic, c.OrgID, "content_entry", id, map[string]any{"translationId": translationID}); err != nil {
			return nil, fmt.Errorf("translateContentEntry: backfill translationId: %w", err)
		}
	}
	existing, _ := c.Models.List(ic, c.OrgID, "content_entry")
	for _, row := range existing {
		if recString(row, "siteId") == recString(source, "siteId") &&
			recString(row, "translationId") == translationID &&
			strings.EqualFold(recString(row, "locale"), locale) {
			return nil, fmt.Errorf("translateContentEntry: a %s translation already exists", locale)
		}
	}
	fields := map[string]any{
		"siteId":        recString(source, "siteId"),
		"typeId":        recString(source, "typeId"),
		"locale":        locale,
		"translationId": translationID,
		"slug":          recString(source, "slug"),
		"title":         recString(source, "title"),
		"excerpt":       recString(source, "excerpt"),
		"data":          recString(source, "data"),
		"seo":           recString(source, "seo"),
		"coverImage":    recString(source, "coverImage"),
		"featured":      recBool(source, "featured"),
		"categoryIds":   parseStringList(source["categoryIds"]),
		"tagIds":        parseStringList(source["tagIds"]),
		"status":        "draft",
	}
	return c.Models.Create(ic, c.OrgID, c.UserID, "content_entry", fields)
}
