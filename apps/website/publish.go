package website

import (
	"context"
	"encoding/json"
	"fmt"
	"strings"
	"time"

	"kaizengo/internal/runtime/engine"
)

type taxonomyRef struct {
	ID   string `json:"id,omitempty"`
	Name string `json:"name"`
	Slug string `json:"slug"`
}

func taxonomyRefs(c engine.HandlerCtx, ic context.Context, sourceRec engine.Record, field, model string) []taxonomyRef {
	ids := parseStringList(sourceRec[field])
	if len(ids) == 0 {
		return []taxonomyRef{}
	}
	out := make([]taxonomyRef, 0, len(ids))
	for _, id := range ids {
		rec, err := c.Models.Get(ic, c.OrgID, model, id)
		if err != nil || rec == nil {
			continue
		}
		out = append(out, taxonomyRef{
			ID:   recString(rec, "id"),
			Name: recString(rec, "name"),
			Slug: recString(rec, "slug"),
		})
	}
	return out
}

func refsJSON(refs []taxonomyRef) string {
	if refs == nil {
		refs = []taxonomyRef{}
	}
	b, err := json.Marshal(refs)
	if err != nil {
		return "[]"
	}
	return string(b)
}

func authorNameFor(c engine.HandlerCtx, ic context.Context, sourceRec engine.Record) string {
	if name := strings.TrimSpace(recString(sourceRec, "authorName")); name != "" {
		return name
	}
	if c.Host == nil {
		return ""
	}
	identity, err := engine.ModelsFromHost(c.Host, "identity")
	if err != nil {
		return ""
	}
	uid := recString(sourceRec, "author")
	if uid == "" {
		uid = recString(sourceRec, "authorId")
	}
	if uid == "" {
		return ""
	}
	user, err := identity.GetByID(ic, "user", uid)
	if err != nil || user == nil {
		return ""
	}
	return recString(user, "name")
}

// publishContent creates/updates a published_content snapshot from a draft
// page or content entry. It copies the draft data and taxonomy/author metadata
// to the published table and marks the source as published.
func publishContent(c engine.HandlerCtx, args map[string]any) (any, error) {
	id, _ := args["id"].(string)
	kind, _ := args["kind"].(string)
	if id == "" || kind == "" {
		return nil, fmt.Errorf("publishContent: id and kind are required")
	}

	ic := engine.WithInternal(c.Context)
	now := time.Now().UTC()

	var sourceModel string
	switch kind {
	case "page":
		sourceModel = "page"
	case "entry", "post":
		kind = "entry"
		sourceModel = "content_entry"
	default:
		return nil, fmt.Errorf("publishContent: unknown kind %q", kind)
	}

	sourceRec, err := c.Models.Get(ic, c.OrgID, sourceModel, id)
	if err != nil {
		return nil, fmt.Errorf("publishContent: %w", err)
	}

	siteID := recString(sourceRec, "siteId")
	slug := recString(sourceRec, "slug")
	locale := recString(sourceRec, "locale")
	title := recString(sourceRec, "title")
	excerpt := recString(sourceRec, "excerpt")
	seo := recString(sourceRec, "seo")
	expiresAt := recString(sourceRec, "expiresAt")
	coverImage := recString(sourceRec, "coverImage")
	featured := recBool(sourceRec, "featured")
	showInNav := true
	if _, ok := sourceRec["showInNav"]; ok {
		showInNav = recBool(sourceRec, "showInNav")
	}
	translationID := recString(sourceRec, "translationId")
	if translationID == "" {
		translationID = id
	}
	sortOrder := recInt64(sourceRec, "sortOrder")
	ssr := recBool(sourceRec, "ssr")

	// Build the path from slug
	path := slug

	// Get the body — for pages it's layout, for entries it's data
	var body string
	if kind == "page" {
		body = recString(sourceRec, "layout")
	} else {
		body = recString(sourceRec, "data")
	}

	categories := []taxonomyRef{}
	tags := []taxonomyRef{}
	if kind == "entry" {
		categories = taxonomyRefs(c, ic, sourceRec, "categoryIds", "category")
		tags = taxonomyRefs(c, ic, sourceRec, "tagIds", "tag")
	}
	authorName := authorNameFor(c, ic, sourceRec)

	// Look for existing published version
	existing, err := c.Models.FindBy(ic, "published_content", "sourceId", id)
	if err == nil && existing != nil {
		// Update existing
		version := recInt64(existing, "version") + 1
		fields := map[string]any{
			"kind":          kind,
			"locale":        locale,
			"translationId": translationID,
			"path":          path,
			"title":         title,
			"excerpt":       excerpt,
			"body":          body,
			"seo":           seo,
			"authorName":    authorName,
			"categories":    refsJSON(categories),
			"tags":          refsJSON(tags),
			"coverImage":    coverImage,
			"featured":      featured,
			"showInNav":     showInNav,
			"sortOrder":     sortOrder,
			"ssr":           ssr,
			"version":       version,
			"publishedBy":   c.UserID,
			"publishedAt":   now.Format(time.RFC3339),
			"active":        true,
		}
		if expiresAt != "" {
			fields["expiresAt"] = expiresAt
		}
		if _, err := c.Models.Update(ic, c.OrgID, "published_content", recString(existing, "id"), fields); err != nil {
			return nil, fmt.Errorf("publishContent update: %w", err)
		}
	} else {
		// Create new
		fields := map[string]any{
			"siteId":        siteID,
			"kind":          kind,
			"sourceId":      id,
			"locale":        locale,
			"translationId": translationID,
			"path":          path,
			"title":         title,
			"excerpt":       excerpt,
			"body":          body,
			"seo":           seo,
			"authorName":    authorName,
			"categories":    refsJSON(categories),
			"tags":          refsJSON(tags),
			"coverImage":    coverImage,
			"featured":      featured,
			"showInNav":     showInNav,
			"sortOrder":     sortOrder,
			"ssr":           ssr,
			"version":       1,
			"publishedBy":   c.UserID,
			"publishedAt":   now.Format(time.RFC3339),
			"active":        true,
		}
		if expiresAt != "" {
			fields["expiresAt"] = expiresAt
		}
		if _, err := c.Models.Create(ic, c.OrgID, c.UserID, "published_content", fields); err != nil {
			return nil, fmt.Errorf("publishContent create: %w", err)
		}
	}

	// Update source status to published
	if _, err := c.Models.Update(ic, c.OrgID, sourceModel, id, map[string]any{
		"status":      "published",
		"publishedAt": now.Format(time.RFC3339),
	}); err != nil {
		return nil, fmt.Errorf("publishContent update source: %w", err)
	}

	return c.Models.FindBy(ic, "published_content", "sourceId", id)
}

// unpublishContent marks an active published_content record as inactive.
func unpublishContent(c engine.HandlerCtx, args map[string]any) (any, error) {
	id, _ := args["id"].(string)
	if id == "" {
		return nil, fmt.Errorf("unpublishContent: id is required")
	}

	ic := engine.WithInternal(c.Context)
	pub, err := c.Models.FindBy(ic, "published_content", "sourceId", id)
	if err != nil {
		return nil, fmt.Errorf("unpublishContent: %w", err)
	}

	pubID := recString(pub, "id")
	if _, err := c.Models.Update(ic, c.OrgID, "published_content", pubID, map[string]any{
		"active": false,
	}); err != nil {
		return nil, fmt.Errorf("unpublishContent update: %w", err)
	}

	// Reflect unpublished state on the draft source as well.
	sourceID := recString(pub, "sourceId")
	switch recString(pub, "kind") {
	case "page":
		_, _ = c.Models.Update(ic, c.OrgID, "page", sourceID, map[string]any{"status": "draft"})
	case "entry":
		_, _ = c.Models.Update(ic, c.OrgID, "content_entry", sourceID, map[string]any{"status": "draft"})
	}

	return c.Models.Get(ic, c.OrgID, "published_content", pubID)
}
