package website

import (
	"context"
	"encoding/json"
	"fmt"
	"strings"
	"unicode"

	"kaizengo/internal/host/module"
	"kaizengo/internal/runtime/engine"
)

// siteSeedDocument is the schema of public/kaizen-seed.json shipped by a
// website boilerplate. It seeds the site options shown in the KaizenGo site
// edit form plus page definitions, content types, taxonomies and posts.
type siteSeedDocument struct {
	Version      int               `json:"version"`
	Site         map[string]any    `json:"site"`
	ContentTypes []seedContentType `json:"contentTypes"`
	Categories   []seedTaxonomy    `json:"categories"`
	Tags         []seedTaxonomy    `json:"tags"`
	Pages        []seedPage        `json:"pages"`
	Posts        []seedPost        `json:"posts"`
	Redirects    []seedRedirect    `json:"redirects"`
}

type seedContentType struct {
	Name        string `json:"name"`
	Title       string `json:"title"`
	Description string `json:"description"`
	Schema      any    `json:"schema"`
	Active      *bool  `json:"active"`
}

type seedTaxonomy struct {
	Slug        string `json:"slug"`
	Name        string `json:"name"`
	Description string `json:"description"`
	SortOrder   int    `json:"sortOrder"`
	Active      *bool  `json:"active"`
}

type seedPage struct {
	Slug       string `json:"slug"`
	Title      string `json:"title"`
	Locale     string `json:"locale"`
	Excerpt    string `json:"excerpt"`
	Status     string `json:"status"`
	Layout     any    `json:"layout"`
	Seo        any    `json:"seo"`
	ShowInNav  *bool  `json:"showInNav"`
	SortOrder  int    `json:"sortOrder"`
	Ssr        *bool  `json:"ssr"`
	ParentSlug string `json:"parentSlug"`
}

type seedPost struct {
	Slug       string   `json:"slug"`
	Title      string   `json:"title"`
	Locale     string   `json:"locale"`
	Type       string   `json:"type"`
	Excerpt    string   `json:"excerpt"`
	Status     string   `json:"status"`
	Body       any      `json:"body"`
	Data       any      `json:"data"`
	Seo        any      `json:"seo"`
	CoverImage string   `json:"coverImage"`
	Featured   *bool    `json:"featured"`
	Categories []string `json:"categories"`
	Tags       []string `json:"tags"`
}

type seedRedirect struct {
	FromPath   string `json:"fromPath"`
	ToPath     string `json:"toPath"`
	StatusCode int    `json:"statusCode"`
	Active     *bool  `json:"active"`
}

type siteSeedResult struct {
	Applied      bool     `json:"applied"`
	Error        string   `json:"error,omitempty"`
	Warnings     []string `json:"warnings,omitempty"`
	SiteOptions  bool     `json:"siteOptions"`
	ContentTypes int      `json:"contentTypes"`
	Categories   int      `json:"categories"`
	Tags         int      `json:"tags"`
	Pages        int      `json:"pages"`
	Posts        int      `json:"posts"`
	Redirects    int      `json:"redirects"`
}

func seedBoolPtr(v *bool, fallback bool) bool {
	if v == nil {
		return fallback
	}
	return *v
}

func seedTrim(v any) string {
	if v == nil {
		return ""
	}
	if s, ok := v.(string); ok {
		return strings.TrimSpace(s)
	}
	return strings.TrimSpace(fmt.Sprint(v))
}

func seedJSONValue(v any, fallback string) (string, error) {
	if v == nil {
		return fallback, nil
	}
	if s, ok := v.(string); ok {
		t := strings.TrimSpace(s)
		if t == "" {
			return fallback, nil
		}
		if !json.Valid([]byte(t)) {
			return "", fmt.Errorf("expected JSON, got %q", t)
		}
		return t, nil
	}
	b, err := json.Marshal(v)
	if err != nil {
		return "", err
	}
	return string(b), nil
}

func seedSlug(value string) string {
	var b strings.Builder
	lastDash := false
	for _, r := range strings.ToLower(strings.TrimSpace(value)) {
		if unicode.IsLetter(r) || unicode.IsDigit(r) {
			b.WriteRune(r)
			lastDash = false
			continue
		}
		if !lastDash && b.Len() > 0 {
			b.WriteByte('-')
			lastDash = true
		}
	}
	return strings.Trim(b.String(), "-")
}

func seedTitle(value string) string {
	value = strings.TrimSpace(value)
	if value == "" {
		return ""
	}
	runes := []rune(value)
	runes[0] = unicode.ToUpper(runes[0])
	return string(runes)
}

func applySiteSeed(
	ctx context.Context,
	host *module.Host,
	models *engine.ModelRegistry,
	orgID, userID, siteID string,
	raw []byte,
) siteSeedResult {
	result := siteSeedResult{}
	var doc siteSeedDocument
	if err := json.Unmarshal(raw, &doc); err != nil {
		result.Error = "invalid kaizen-seed.json: " + err.Error()
		return result
	}
	ic := engine.WithInternal(ctx)
	warn := func(format string, args ...any) {
		result.Warnings = append(result.Warnings, fmt.Sprintf(format, args...))
	}
	handler := engine.HandlerCtx{
		Context: ic,
		OrgID:   orgID,
		UserID:  userID,
		Models:  models,
		Host:    host,
	}
	publish := func(kind, id string) {
		if id == "" {
			return
		}
		if _, err := publishContent(handler, map[string]any{"id": id, "kind": kind}); err != nil {
			warn("publish %s %s: %v", kind, id, err)
		}
	}

	// --- Site options shown in the KaizenGo site edit form ---
	siteFields := map[string]any{}
	for _, key := range []string{"title", "description", "logo", "favicon", "defaultLocale", "domain"} {
		if value, ok := doc.Site[key]; ok {
			siteFields[key] = seedTrim(value)
		}
	}
	if value, ok := doc.Site["locales"]; ok {
		if encoded, err := seedJSONValue(value, `["en"]`); err == nil {
			siteFields["locales"] = encoded
		} else {
			warn("site.locales: %v", err)
		}
	}
	if value, ok := doc.Site["theme"]; ok {
		if encoded, err := seedJSONValue(value, `{}`); err == nil {
			siteFields["theme"] = encoded
		} else {
			warn("site.theme: %v", err)
		}
	}
	if value, ok := doc.Site["seoDefaults"]; ok {
		if encoded, err := seedJSONValue(value, `{}`); err == nil {
			siteFields["seoDefaults"] = encoded
		} else {
			warn("site.seoDefaults: %v", err)
		}
	}
	if value, ok := doc.Site["active"]; ok {
		if b, ok := value.(bool); ok {
			siteFields["active"] = b
		}
	}
	if value, ok := doc.Site["rootMode"]; ok {
		if b, ok := value.(bool); ok {
			siteFields["rootMode"] = b
		}
	}
	if len(siteFields) > 0 {
		if _, err := models.Update(engine.WithInternalWrite(ctx), orgID, "site", siteID, siteFields); err != nil {
			warn("update site options: %v", err)
		} else {
			result.SiteOptions = true
		}
	}

	// --- Content types ---
	contentTypesByName := map[string]engine.Record{}
	if rows, err := models.List(ic, orgID, "content_type"); err != nil {
		warn("list content types: %v", err)
	} else {
		for _, row := range rows {
			contentTypesByName[strings.ToLower(recString(row, "name"))] = row
		}
	}
	ensureContentType := func(name, title, description string, schema any) (engine.Record, error) {
		name = strings.TrimSpace(name)
		if name == "" {
			name = "article"
		}
		key := strings.ToLower(name)
		if existing, ok := contentTypesByName[key]; ok {
			return existing, nil
		}
		if title == "" {
			title = seedTitle(name)
		}
		if description == "" {
			description = "Structured content for the website."
		}
		encoded, err := seedJSONValue(schema, `{"fields":[]}`)
		if err != nil {
			encoded = `{"fields":[]}`
		}
		fields := map[string]any{
			"name":        name,
			"title":       title,
			"description": description,
			"schema":      encoded,
			"active":      true,
		}
		rec, err := models.Create(ic, orgID, userID, "content_type", fields)
		if err != nil {
			return nil, err
		}
		contentTypesByName[key] = rec
		result.ContentTypes++
		return rec, nil
	}
	for _, item := range doc.ContentTypes {
		name := strings.TrimSpace(item.Name)
		if name == "" {
			name = seedSlug(item.Title)
		}
		if name == "" {
			warn("contentTypes: skipping entry without name/title")
			continue
		}
		key := strings.ToLower(name)
		schemaJSON, err := seedJSONValue(item.Schema, `{"fields":[]}`)
		if err != nil {
			warn("content type %s schema: %v", name, err)
			schemaJSON = `{"fields":[]}`
		}
		title := strings.TrimSpace(item.Title)
		if title == "" {
			title = seedTitle(name)
		}
		fields := map[string]any{
			"name":        name,
			"title":       title,
			"description": item.Description,
			"schema":      schemaJSON,
			"active":      seedBoolPtr(item.Active, true),
		}
		if existing, ok := contentTypesByName[key]; ok {
			rec, err := models.Update(ic, orgID, "content_type", recString(existing, "id"), fields)
			if err != nil {
				warn("update content type %s: %v", name, err)
				continue
			}
			contentTypesByName[key] = rec
		} else {
			rec, err := models.Create(ic, orgID, userID, "content_type", fields)
			if err != nil {
				warn("create content type %s: %v", name, err)
				continue
			}
			contentTypesByName[key] = rec
		}
		result.ContentTypes++
	}

	// --- Categories & tags ---
	categoriesBySlug := map[string]engine.Record{}
	if rows, err := models.List(ic, orgID, "category"); err != nil {
		warn("list categories: %v", err)
	} else {
		for _, row := range rows {
			if recString(row, "siteId") == siteID {
				categoriesBySlug[recString(row, "slug")] = row
			}
		}
	}
	ensureCategory := func(slug, name, description string, sortOrder int, active *bool) (engine.Record, error) {
		slug = strings.TrimSpace(slug)
		if slug == "" {
			slug = seedSlug(name)
		}
		if slug == "" {
			return nil, fmt.Errorf("slug is required")
		}
		if strings.TrimSpace(name) == "" {
			name = seedTitle(slug)
		}
		fields := map[string]any{
			"name":        name,
			"slug":        slug,
			"description": description,
			"sortOrder":   sortOrder,
			"active":      seedBoolPtr(active, true),
		}
		if existing, ok := categoriesBySlug[slug]; ok {
			rec, err := models.Update(ic, orgID, "category", recString(existing, "id"), fields)
			if err != nil {
				return nil, err
			}
			categoriesBySlug[slug] = rec
			return rec, nil
		}
		fields["siteId"] = siteID
		rec, err := models.Create(ic, orgID, userID, "category", fields)
		if err != nil {
			return nil, err
		}
		categoriesBySlug[slug] = rec
		return rec, nil
	}
	for _, item := range doc.Categories {
		if _, err := ensureCategory(item.Slug, item.Name, item.Description, item.SortOrder, item.Active); err != nil {
			warn("category %s: %v", item.Slug, err)
			continue
		}
		result.Categories++
	}

	tagsBySlug := map[string]engine.Record{}
	if rows, err := models.List(ic, orgID, "tag"); err != nil {
		warn("list tags: %v", err)
	} else {
		for _, row := range rows {
			if recString(row, "siteId") == siteID {
				tagsBySlug[recString(row, "slug")] = row
			}
		}
	}
	ensureTag := func(slug, name, description string, active *bool) (engine.Record, error) {
		slug = strings.TrimSpace(slug)
		if slug == "" {
			slug = seedSlug(name)
		}
		if slug == "" {
			return nil, fmt.Errorf("slug is required")
		}
		if strings.TrimSpace(name) == "" {
			name = seedTitle(slug)
		}
		fields := map[string]any{
			"name":        name,
			"slug":        slug,
			"description": description,
			"active":      seedBoolPtr(active, true),
		}
		if existing, ok := tagsBySlug[slug]; ok {
			rec, err := models.Update(ic, orgID, "tag", recString(existing, "id"), fields)
			if err != nil {
				return nil, err
			}
			tagsBySlug[slug] = rec
			return rec, nil
		}
		fields["siteId"] = siteID
		rec, err := models.Create(ic, orgID, userID, "tag", fields)
		if err != nil {
			return nil, err
		}
		tagsBySlug[slug] = rec
		return rec, nil
	}
	for _, item := range doc.Tags {
		if _, err := ensureTag(item.Slug, item.Name, item.Description, item.Active); err != nil {
			warn("tag %s: %v", item.Slug, err)
			continue
		}
		result.Tags++
	}

	// --- Pages ---
	pagesByKey := map[string]engine.Record{}
	pageTranslationBySlug := map[string]string{}
	if rows, err := models.List(ic, orgID, "page"); err != nil {
		warn("list pages: %v", err)
	} else {
		for _, row := range rows {
			if recString(row, "siteId") == siteID {
				key := recString(row, "locale") + "|" + recString(row, "slug")
				pagesByKey[key] = row
				slug := recString(row, "slug")
				if slug != "" && pageTranslationBySlug[slug] == "" {
					tid := recString(row, "translationId")
					if tid == "" {
						tid = recString(row, "id")
					}
					pageTranslationBySlug[slug] = tid
				}
			}
		}
	}
	for _, item := range doc.Pages {
		slug := strings.TrimSpace(item.Slug)
		if slug == "" {
			slug = seedSlug(item.Title)
		}
		if slug == "" {
			warn("pages: skipping entry without slug/title")
			continue
		}
		title := strings.TrimSpace(item.Title)
		if title == "" {
			title = seedTitle(slug)
		}
		locale := strings.TrimSpace(item.Locale)
		if locale == "" {
			locale = "en"
		}
		status := strings.TrimSpace(item.Status)
		if status == "" {
			status = "published"
		}
		layoutJSON, err := seedJSONValue(item.Layout, `{"schemaVersion":3,"root":{"props":{}},"content":[]}`)
		if err != nil {
			warn("page %s layout: %v", slug, err)
			layoutJSON = `{"schemaVersion":3,"root":{"props":{}},"content":[]}`
		}
		seoJSON, err := seedJSONValue(item.Seo, `{}`)
		if err != nil {
			warn("page %s seo: %v", slug, err)
			seoJSON = `{}`
		}
		fields := map[string]any{
			"title":     title,
			"slug":      slug,
			"locale":    locale,
			"layout":    layoutJSON,
			"excerpt":   item.Excerpt,
			"seo":       seoJSON,
			"status":    status,
			"showInNav": seedBoolPtr(item.ShowInNav, true),
			"sortOrder": item.SortOrder,
			"ssr":       seedBoolPtr(item.Ssr, false),
		}
		if parentSlug := strings.TrimSpace(item.ParentSlug); parentSlug != "" {
			if parent, ok := pagesByKey[locale+"|"+parentSlug]; ok {
				fields["parentId"] = recString(parent, "id")
			}
		}
		key := locale + "|" + slug
		translationID := pageTranslationBySlug[slug]
		existingPage, hasExistingPage := pagesByKey[key]
		if hasExistingPage && translationID == "" {
			translationID = recString(existingPage, "id")
			pageTranslationBySlug[slug] = translationID
		}
		if translationID != "" {
			fields["translationId"] = translationID
		}
		var pageID string
		if hasExistingPage {
			rec, err := models.Update(ic, orgID, "page", recString(existingPage, "id"), fields)
			if err != nil {
				warn("update page %s: %v", slug, err)
				continue
			}
			pagesByKey[key] = rec
			pageID = recString(rec, "id")
		} else {
			fields["siteId"] = siteID
			rec, err := models.Create(ic, orgID, userID, "page", fields)
			if err != nil {
				warn("create page %s: %v", slug, err)
				continue
			}
			pagesByKey[key] = rec
			pageID = recString(rec, "id")
			if translationID == "" {
				translationID = pageID
				pageTranslationBySlug[slug] = translationID
				if updated, err := models.Update(ic, orgID, "page", pageID, map[string]any{"translationId": translationID}); err != nil {
					warn("page %s translationId: %v", slug, err)
				} else {
					pagesByKey[key] = updated
				}
			}
		}
		result.Pages++
		if strings.EqualFold(status, "published") {
			publish("page", pageID)
		}
	}

	// --- Posts / content entries ---
	entriesByKey := map[string]engine.Record{}
	entryTranslationBySlug := map[string]string{}
	if rows, err := models.List(ic, orgID, "content_entry"); err != nil {
		warn("list content entries: %v", err)
	} else {
		for _, row := range rows {
			if recString(row, "siteId") == siteID {
				key := recString(row, "locale") + "|" + recString(row, "slug")
				entriesByKey[key] = row
				slug := recString(row, "slug")
				if slug != "" && entryTranslationBySlug[slug] == "" {
					tid := recString(row, "translationId")
					if tid == "" {
						tid = recString(row, "id")
					}
					entryTranslationBySlug[slug] = tid
				}
			}
		}
	}
	for _, item := range doc.Posts {
		slug := strings.TrimSpace(item.Slug)
		if slug == "" {
			slug = seedSlug(item.Title)
		}
		if slug == "" {
			warn("posts: skipping entry without slug/title")
			continue
		}
		title := strings.TrimSpace(item.Title)
		if title == "" {
			title = seedTitle(slug)
		}
		locale := strings.TrimSpace(item.Locale)
		if locale == "" {
			locale = "en"
		}
		typeName := strings.TrimSpace(item.Type)
		if typeName == "" {
			typeName = "article"
		}
		contentType, err := ensureContentType(typeName, "", "", nil)
		if err != nil {
			warn("post %s content type %s: %v", slug, typeName, err)
			continue
		}
		status := strings.TrimSpace(item.Status)
		if status == "" {
			status = "published"
		}

		var dataJSON string
		if item.Data != nil {
			dataJSON, err = seedJSONValue(item.Data, `{}`)
			if err != nil {
				warn("post %s data: %v", slug, err)
				dataJSON = `{}`
			}
		} else if item.Body != nil {
			body := item.Body
			if s, ok := body.(string); ok {
				body = map[string]any{"html": s}
			}
			encoded, err := json.Marshal(map[string]any{"body": body})
			if err != nil {
				warn("post %s body: %v", slug, err)
				encoded = []byte(`{"body":{"html":""}}`)
			}
			dataJSON = string(encoded)
		} else {
			dataJSON = `{}`
		}
		seoJSON, err := seedJSONValue(item.Seo, `{}`)
		if err != nil {
			warn("post %s seo: %v", slug, err)
			seoJSON = `{}`
		}

		categoryIDs := make([]string, 0, len(item.Categories))
		for _, slugRef := range item.Categories {
			slugRef = strings.TrimSpace(slugRef)
			if slugRef == "" {
				continue
			}
			rec, err := ensureCategory(slugRef, "", "", 0, nil)
			if err != nil {
				warn("post %s category %s: %v", slug, slugRef, err)
				continue
			}
			categoryIDs = append(categoryIDs, recString(rec, "id"))
		}
		tagIDs := make([]string, 0, len(item.Tags))
		for _, slugRef := range item.Tags {
			slugRef = strings.TrimSpace(slugRef)
			if slugRef == "" {
				continue
			}
			rec, err := ensureTag(slugRef, "", "", nil)
			if err != nil {
				warn("post %s tag %s: %v", slug, slugRef, err)
				continue
			}
			tagIDs = append(tagIDs, recString(rec, "id"))
		}

		fields := map[string]any{
			"typeId":      recString(contentType, "id"),
			"locale":      locale,
			"slug":        slug,
			"title":       title,
			"excerpt":     item.Excerpt,
			"data":        dataJSON,
			"seo":         seoJSON,
			"coverImage":  item.CoverImage,
			"featured":    seedBoolPtr(item.Featured, false),
			"categoryIds": categoryIDs,
			"tagIds":      tagIDs,
			"status":      status,
		}
		key := locale + "|" + slug
		translationID := entryTranslationBySlug[slug]
		existingEntry, hasExistingEntry := entriesByKey[key]
		if hasExistingEntry && translationID == "" {
			translationID = recString(existingEntry, "id")
			entryTranslationBySlug[slug] = translationID
		}
		if translationID != "" {
			fields["translationId"] = translationID
		}
		var entryID string
		if hasExistingEntry {
			rec, err := models.Update(ic, orgID, "content_entry", recString(existingEntry, "id"), fields)
			if err != nil {
				warn("update post %s: %v", slug, err)
				continue
			}
			entriesByKey[key] = rec
			entryID = recString(rec, "id")
		} else {
			fields["siteId"] = siteID
			rec, err := models.Create(ic, orgID, userID, "content_entry", fields)
			if err != nil {
				warn("create post %s: %v", slug, err)
				continue
			}
			entriesByKey[key] = rec
			entryID = recString(rec, "id")
			if translationID == "" {
				translationID = entryID
				entryTranslationBySlug[slug] = translationID
				if updated, err := models.Update(ic, orgID, "content_entry", entryID, map[string]any{"translationId": translationID}); err != nil {
					warn("post %s translationId: %v", slug, err)
				} else {
					entriesByKey[key] = updated
				}
			}
		}
		result.Posts++
		if strings.EqualFold(status, "published") {
			publish("entry", entryID)
		}
	}

	// --- Redirects ---
	redirectsByFrom := map[string]engine.Record{}
	if rows, err := models.List(ic, orgID, "redirect"); err != nil {
		warn("list redirects: %v", err)
	} else {
		for _, row := range rows {
			if recString(row, "siteId") == siteID {
				redirectsByFrom[recString(row, "fromPath")] = row
			}
		}
	}
	for _, item := range doc.Redirects {
		from := strings.TrimSpace(item.FromPath)
		to := strings.TrimSpace(item.ToPath)
		if from == "" || to == "" {
			warn("redirects: skipping entry without fromPath/toPath")
			continue
		}
		code := item.StatusCode
		if code == 0 {
			code = 301
		}
		fields := map[string]any{
			"fromPath":   from,
			"toPath":     to,
			"statusCode": code,
			"active":     seedBoolPtr(item.Active, true),
		}
		if existing, ok := redirectsByFrom[from]; ok {
			if _, err := models.Update(ic, orgID, "redirect", recString(existing, "id"), fields); err != nil {
				warn("update redirect %s: %v", from, err)
				continue
			}
		} else {
			fields["siteId"] = siteID
			if _, err := models.Create(ic, orgID, userID, "redirect", fields); err != nil {
				warn("create redirect %s: %v", from, err)
				continue
			}
		}
		result.Redirects++
	}

	result.Applied = true
	return result
}
