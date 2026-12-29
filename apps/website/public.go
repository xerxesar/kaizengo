package website

import (
	"context"
	"encoding/json"
	"fmt"
	"log"
	"net/http"
	"strings"

	"kaizengo/internal/host/module"
	"kaizengo/internal/runtime/engine"

	"github.com/go-chi/chi/v5"
)

// publicHandlers serves the published-only public API. These routes are
// registered outside the session-protected /graphql group (see module.go):
// the site slug and content path are the only credentials. Every published
// content record is scoped to an org.
type publicHandlers struct {
	models *engine.ModelRegistry
	host   *module.Host
}

// siteResponse is the public representation of a site.
type siteResponse struct {
	ID            string           `json:"id"`
	Title         string           `json:"title"`
	Description   string           `json:"description"`
	Slug          string           `json:"slug"`
	Domain        string           `json:"domain"`
	RootMode      bool             `json:"rootMode"`
	BasePath      string           `json:"basePath"`
	Logo          string           `json:"logo"`
	Favicon       string           `json:"favicon"`
	DefaultLocale string           `json:"defaultLocale"`
	Locales       []string         `json:"locales"`
	Theme         map[string]any   `json:"theme"`
	SEODefaults   map[string]any   `json:"seoDefaults"`
	Navigation    []navigationItem `json:"navigation,omitempty"`
}

func siteBasePath(slug string, rootMode bool) string {
	if rootMode {
		return "/"
	}
	slug = strings.TrimSpace(slug)
	if slug == "" {
		return "/"
	}
	return "/s/" + slug
}

type translationLink struct {
	Locale string `json:"locale"`
	Path   string `json:"path"`
	Title  string `json:"title"`
	Kind   string `json:"kind"`
}

type publishedPageResponse struct {
	ID            string            `json:"id"`
	Title         string            `json:"title"`
	Slug          string            `json:"slug"`
	Locale        string            `json:"locale"`
	TranslationID string            `json:"translationId,omitempty"`
	Translations  []translationLink `json:"translations,omitempty"`
	Excerpt       string            `json:"excerpt"`
	Body          map[string]any    `json:"body"`
	SEO           map[string]any    `json:"seo"`
	AuthorName    string            `json:"authorName,omitempty"`
	Categories    []taxonomyRef     `json:"categories,omitempty"`
	Tags          []taxonomyRef     `json:"tags,omitempty"`
	CoverImage    string            `json:"coverImage,omitempty"`
	Featured      bool              `json:"featured,omitempty"`
	ShowInNav     bool              `json:"showInNav"`
	SortOrder     int64             `json:"sortOrder,omitempty"`
	SSR           bool              `json:"ssr"`
	Version       int64             `json:"version"`
	PublishedAt   string            `json:"publishedAt"`
}

type taxonomyListResponse struct {
	ID          string `json:"id"`
	Name        string `json:"name"`
	Slug        string `json:"slug"`
	Description string `json:"description,omitempty"`
	ParentID    string `json:"parentId,omitempty"`
	SortOrder   int64  `json:"sortOrder,omitempty"`
	Count       int    `json:"count"`
}

type navigationItem struct {
	Title string `json:"title"`
	Path  string `json:"path"`
	Order int    `json:"order"`
}

func writeJSON(w http.ResponseWriter, status int, payload any) {
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(status)
	_ = json.NewEncoder(w).Encode(payload)
}

func writeError(w http.ResponseWriter, status int, msg string) {
	writeJSON(w, status, map[string]string{"error": msg})
}

// resolveSite returns the site config for a given hostname or slug.
// GET /api/website/public/resolve?host=example.com
// GET /api/website/public/resolve?slug=acme
func (h *publicHandlers) resolveSite(w http.ResponseWriter, r *http.Request) {
	host := strings.TrimSpace(r.URL.Query().Get("host"))
	slug := strings.TrimSpace(r.URL.Query().Get("slug"))
	if host == "" && slug == "" {
		writeError(w, http.StatusBadRequest, "host or slug required")
		return
	}

	ic := engine.WithInternal(r.Context())

	var siteRec engine.Record
	var err error
	if slug != "" {
		siteRec, err = h.models.FindBy(ic, "site", "slug", slug)
	} else {
		// Host may include a port (localhost:3001); domain records store
		// hostnames without a port.
		hostname := host
		if i := strings.IndexByte(hostname, ':'); i >= 0 {
			hostname = hostname[:i]
		}
		// 1) custom domain mapped on the site record
		if hostname != "" {
			siteRec, err = h.models.FindBy(ic, "site", "domain", hostname)
		}
		// 2) fall back to a site whose slug matches the host
		if err != nil || siteRec == nil {
			siteRec, err = h.models.FindBy(ic, "site", "slug", hostname)
		}
	}

	if err != nil || siteRec == nil || !recBool(siteRec, "active") {
		writeError(w, http.StatusNotFound, "site not found")
		return
	}

	siteRec = h.maybeReloadDevSeed(r.Context(), siteRec)
	site := h.siteToResponse(ic, siteRec)
	writeJSON(w, http.StatusOK, site)
}

// maybeReloadDevSeed re-applies the site's kaizen-seed.json before serving
// public site config when dev mode is enabled. This lets a browser reload pick
// up seed edits made in the site boilerplate.
func (h *publicHandlers) maybeReloadDevSeed(ctx context.Context, siteRec engine.Record) engine.Record {
	if !recBool(siteRec, "devMode") || h.host == nil || h.models == nil {
		return siteRec
	}
	updated, result, err := reloadSeedForSite(ctx, h.host, h.models, recString(siteRec, "orgId"), recString(siteRec, "authorId"), siteRec)
	if err != nil {
		log.Printf("website: dev seed reload for site %s failed: %v", recString(siteRec, "slug"), err)
		return siteRec
	}
	if !result.Applied {
		log.Printf("website: dev seed reload for site %s skipped: %s", recString(siteRec, "slug"), result.Error)
		return siteRec
	}
	if updated != nil {
		return updated
	}
	return siteRec
}

// getSite returns the public site configuration for a site slug.
// GET /api/website/public/sites/{siteSlug}
func (h *publicHandlers) getSite(w http.ResponseWriter, r *http.Request) {
	siteSlug := chi.URLParam(r, "siteSlug")
	ic := engine.WithInternal(r.Context())
	siteRec, ok := h.activeSite(ic, siteSlug)
	if !ok {
		writeError(w, http.StatusNotFound, "site not found")
		return
	}
	siteRec = h.maybeReloadDevSeed(r.Context(), siteRec)
	writeJSON(w, http.StatusOK, h.siteToResponse(ic, siteRec))
}

// getPublishedPage returns one published page by slug.
// GET /api/website/public/sites/{siteSlug}/pages/{pageSlug}
func (h *publicHandlers) getPublishedPage(w http.ResponseWriter, r *http.Request) {
	siteSlug := chi.URLParam(r, "siteSlug")
	pageSlug := chi.URLParam(r, "pageSlug")
	locale := strings.TrimSpace(r.URL.Query().Get("locale"))

	ic := engine.WithInternal(r.Context())

	siteRec, ok := h.activeSite(ic, siteSlug)
	if !ok {
		writeError(w, http.StatusNotFound, "site not found")
		return
	}
	if locale == "" {
		locale = recString(siteRec, "defaultLocale")
	}
	if locale == "" {
		locale = "en"
	}

	pubRec, ok := h.findPublished(ic, recString(siteRec, "orgId"), recString(siteRec, "id"), locale, pageSlug, "page")
	if !ok {
		writeError(w, http.StatusNotFound, "page not found")
		return
	}

	writeJSON(w, http.StatusOK, h.publishedToResponse(ic, pubRec))
}

// listPublishedPages returns the index of published pages for a site.
// GET /api/website/public/sites/{siteSlug}/pages
func (h *publicHandlers) listPublishedPages(w http.ResponseWriter, r *http.Request) {
	siteSlug := chi.URLParam(r, "siteSlug")
	locale := strings.TrimSpace(r.URL.Query().Get("locale"))

	ic := engine.WithInternal(r.Context())

	siteRec, ok := h.activeSite(ic, siteSlug)
	if !ok {
		writeError(w, http.StatusNotFound, "site not found")
		return
	}
	if locale == "" {
		locale = recString(siteRec, "defaultLocale")
	}
	if locale == "" {
		locale = "en"
	}

	pages := h.publishedForSite(ic, siteRec, locale, "page")
	resp := make([]publishedPageResponse, 0, len(pages))
	for _, p := range pages {
		resp = append(resp, h.publishedToResponse(ic, p))
	}
	writeJSON(w, http.StatusOK, resp)
}

// listPublishedEntries returns the index of published content entries for a site.
// GET /api/website/public/sites/{siteSlug}/entries
func (h *publicHandlers) listPublishedEntries(w http.ResponseWriter, r *http.Request) {
	siteSlug := chi.URLParam(r, "siteSlug")
	ic := engine.WithInternal(r.Context())

	siteRec, ok := h.activeSite(ic, siteSlug)
	if !ok {
		writeError(w, http.StatusNotFound, "site not found")
		return
	}
	locale := strings.TrimSpace(r.URL.Query().Get("locale"))
	if locale == "" {
		locale = recString(siteRec, "defaultLocale")
	}
	if locale == "" {
		locale = "en"
	}
	entries := h.publishedForSite(ic, siteRec, locale, "entry")
	category := strings.TrimSpace(r.URL.Query().Get("category"))
	tag := strings.TrimSpace(r.URL.Query().Get("tag"))
	featuredOnly := r.URL.Query().Get("featured") == "true" || r.URL.Query().Get("featured") == "1"
	q := strings.ToLower(strings.TrimSpace(r.URL.Query().Get("q")))
	resp := make([]publishedPageResponse, 0, len(entries))
	for _, e := range entries {
		item := h.publishedToResponse(ic, e)
		if featuredOnly && !item.Featured {
			continue
		}
		if category != "" && !hasRefSlug(item.Categories, category) {
			continue
		}
		if tag != "" && !hasRefSlug(item.Tags, tag) {
			continue
		}
		if q != "" && !strings.Contains(strings.ToLower(item.Title+" "+item.Excerpt), q) {
			continue
		}
		resp = append(resp, item)
	}
	writeJSON(w, http.StatusOK, resp)
}

func hasRefSlug(refs []taxonomyRef, slug string) bool {
	for _, ref := range refs {
		if ref.Slug == slug {
			return true
		}
	}
	return false
}

// listCategories returns the active categories for a site with entry counts.
// GET /api/website/public/sites/{siteSlug}/categories
func (h *publicHandlers) listCategories(w http.ResponseWriter, r *http.Request) {
	h.listTaxonomy(w, r, "category", "categories")
}

// listTags returns the active tags for a site with entry counts.
// GET /api/website/public/sites/{siteSlug}/tags
func (h *publicHandlers) listTags(w http.ResponseWriter, r *http.Request) {
	h.listTaxonomy(w, r, "tag", "tags")
}

func (h *publicHandlers) listTaxonomy(w http.ResponseWriter, r *http.Request, model, snapshotField string) {
	siteSlug := chi.URLParam(r, "siteSlug")
	ic := engine.WithInternal(r.Context())
	siteRec, ok := h.activeSite(ic, siteSlug)
	if !ok {
		writeError(w, http.StatusNotFound, "site not found")
		return
	}
	locale := strings.TrimSpace(r.URL.Query().Get("locale"))
	if locale == "" {
		locale = recString(siteRec, "defaultLocale")
	}
	if locale == "" {
		locale = "en"
	}
	siteID := recString(siteRec, "id")
	orgID := recString(siteRec, "orgId")
	rows, err := h.models.List(ic, orgID, model)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "taxonomy lookup failed")
		return
	}
	counts := map[string]int{}
	for _, item := range h.publishedForSite(ic, siteRec, locale, "entry") {
		for _, ref := range parseTaxonomyRefs(item[snapshotField]) {
			counts[ref.ID]++
		}
	}
	out := make([]taxonomyListResponse, 0, len(rows))
	for _, row := range rows {
		if recString(row, "siteId") != siteID || !recBool(row, "active") {
			continue
		}
		id := recString(row, "id")
		out = append(out, taxonomyListResponse{
			ID:          id,
			Name:        recString(row, "name"),
			Slug:        recString(row, "slug"),
			Description: recString(row, "description"),
			ParentID:    recString(row, "parentId"),
			SortOrder:   recInt64(row, "sortOrder"),
			Count:       counts[id],
		})
	}
	writeJSON(w, http.StatusOK, out)
}

// resolveContent looks up published content by path.
// GET /api/website/public/sites/{siteSlug}/content?path=about&locale=en
func (h *publicHandlers) resolveContent(w http.ResponseWriter, r *http.Request) {
	siteSlug := chi.URLParam(r, "siteSlug")
	path := strings.TrimSpace(r.URL.Query().Get("path"))
	locale := strings.TrimSpace(r.URL.Query().Get("locale"))
	if path == "" {
		path = "home"
	}

	ic := engine.WithInternal(r.Context())

	siteRec, ok := h.activeSite(ic, siteSlug)
	if !ok {
		writeError(w, http.StatusNotFound, "site not found")
		return
	}
	if locale == "" {
		locale = recString(siteRec, "defaultLocale")
	}
	if locale == "" {
		locale = "en"
	}

	if pubRec, ok := h.findPublished(ic, recString(siteRec, "orgId"), recString(siteRec, "id"), locale, path, ""); ok {
		writeJSON(w, http.StatusOK, h.publishedToResponse(ic, pubRec))
		return
	}

	writeError(w, http.StatusNotFound, "content not found")
}

// getNavigation returns a simple nav structure for the site.
// GET /api/website/public/sites/{siteSlug}/navigation
func (h *publicHandlers) getNavigation(w http.ResponseWriter, r *http.Request) {
	siteSlug := chi.URLParam(r, "siteSlug")
	locale := r.URL.Query().Get("locale")

	ic := engine.WithInternal(r.Context())

	siteRec, ok := h.activeSite(ic, siteSlug)
	if !ok {
		writeError(w, http.StatusNotFound, "site not found")
		return
	}
	if locale == "" {
		locale = recString(siteRec, "defaultLocale")
	}

	writeJSON(w, http.StatusOK, h.navigationForSite(ic, siteRec, locale))
}

// sitemap returns a simple sitemap for the site.
// GET /api/website/public/sites/{siteSlug}/sitemap
func (h *publicHandlers) sitemap(w http.ResponseWriter, r *http.Request) {
	siteSlug := chi.URLParam(r, "siteSlug")

	ic := engine.WithInternal(r.Context())

	siteRec, ok := h.activeSite(ic, siteSlug)
	if !ok {
		writeError(w, http.StatusNotFound, "site not found")
		return
	}

	origin := strings.TrimSpace(recString(siteRec, "domain"))
	if origin == "" {
		origin = r.Host
	}
	if !strings.Contains(origin, "://") {
		scheme := "https"
		if r.TLS == nil && (strings.Contains(origin, "localhost") || strings.HasPrefix(origin, "127.")) {
			scheme = "http"
		}
		origin = scheme + "://" + origin
	}
	base := strings.TrimRight(origin, "/")
	rootMode := recBool(siteRec, "rootMode")
	slug := recString(siteRec, "slug")

	w.Header().Set("Content-Type", "text/xml; charset=utf-8")
	fmt.Fprintf(w, `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
`)
	for _, p := range h.publishedForSite(ic, siteRec, recString(siteRec, "defaultLocale"), "page") {
		path := strings.Trim(recString(p, "path"), "/")
		if path == "home" {
			path = ""
		}
		loc := base + "/"
		if rootMode {
			if path != "" {
				loc = base + "/" + path
			}
		} else if path == "" {
			loc = base + "/s/" + slug + "/"
		} else {
			loc = base + "/s/" + slug + "/" + path
		}
		fmt.Fprintf(w, "  <url><loc>%s</loc></url>\n", loc)
	}
	fmt.Fprintf(w, "</urlset>\n")
}

// robotsTxt returns a robots.txt for the site.
// GET /api/website/public/sites/{siteSlug}/robots
func (h *publicHandlers) robotsTxt(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Content-Type", "text/plain; charset=utf-8")
	fmt.Fprintf(w, "User-agent: *\nAllow: /\n")
}

// --- Helpers ---

func (h *publicHandlers) activeSite(ic context.Context, slug string) (engine.Record, bool) {
	if h.models == nil || slug == "" {
		return nil, false
	}
	rec, err := h.models.FindBy(ic, "site", "slug", slug)
	if err != nil || rec == nil || !recBool(rec, "active") {
		return nil, false
	}
	return rec, true
}

// publishedForSite returns active published snapshots for one site and locale.
func (h *publicHandlers) publishedForSite(ic context.Context, site engine.Record, locale, kind string) []engine.Record {
	orgID := recString(site, "orgId")
	siteID := recString(site, "id")
	rows, err := h.models.List(ic, orgID, "published_content")
	if err != nil {
		return nil
	}
	out := make([]engine.Record, 0, len(rows))
	for _, row := range rows {
		if recString(row, "siteId") != siteID || !recBool(row, "active") {
			continue
		}
		if kind != "" && recString(row, "kind") != kind {
			continue
		}
		if locale != "" && recString(row, "locale") != locale {
			continue
		}
		out = append(out, row)
	}
	return out
}

func (h *publicHandlers) findPublished(ic context.Context, orgID, siteID, locale, path, kind string) (engine.Record, bool) {
	rows, err := h.models.List(ic, orgID, "published_content")
	if err != nil {
		return nil, false
	}
	for _, row := range rows {
		if recString(row, "siteId") != siteID || !recBool(row, "active") {
			continue
		}
		if kind != "" && recString(row, "kind") != kind {
			continue
		}
		if recString(row, "locale") != locale || recString(row, "path") != path {
			continue
		}
		return row, true
	}
	return nil, false
}

func (h *publicHandlers) navigationForSite(ic context.Context, site engine.Record, locale string) []navigationItem {
	pages := h.publishedForSite(ic, site, locale, "page")
	type ordered struct {
		item  navigationItem
		order int64
	}
	items := make([]ordered, 0, len(pages))
	for i, p := range pages {
		if _, ok := p["showInNav"]; ok && !recBool(p, "showInNav") {
			continue
		}
		items = append(items, ordered{
			item: navigationItem{
				Title: recString(p, "title"),
				Path:  recString(p, "path"),
				Order: i,
			},
			order: recInt64(p, "sortOrder"),
		})
	}
	// stable insertion sort by sortOrder (page creation order kept for ties)
	for i := 1; i < len(items); i++ {
		for j := i; j > 0 && items[j].order < items[j-1].order; j-- {
			items[j], items[j-1] = items[j-1], items[j]
		}
	}
	nav := make([]navigationItem, 0, len(items))
	for i, it := range items {
		it.item.Order = i
		nav = append(nav, it.item)
	}
	return nav
}

func (h *publicHandlers) siteToResponse(ic context.Context, rec engine.Record) siteResponse {
	locales := parseStringList(rec["locales"])
	theme := parseJSONMap(rec["theme"])
	seo := parseJSONMap(rec["seoDefaults"])
	locale := recString(rec, "defaultLocale")
	if locale == "" {
		locale = "en"
	}
	slug := recString(rec, "slug")
	rootMode := recBool(rec, "rootMode")

	return siteResponse{
		ID:            recString(rec, "id"),
		Title:         recString(rec, "title"),
		Description:   recString(rec, "description"),
		Slug:          slug,
		Domain:        recString(rec, "domain"),
		RootMode:      rootMode,
		BasePath:      siteBasePath(slug, rootMode),
		Logo:          recString(rec, "logo"),
		Favicon:       recString(rec, "favicon"),
		DefaultLocale: locale,
		Locales:       locales,
		Theme:         theme,
		SEODefaults:   seo,
		Navigation:    h.navigationForSite(ic, rec, locale),
	}
}

func (h *publicHandlers) publishedToResponse(ic context.Context, rec engine.Record) publishedPageResponse {
	translationID := recString(rec, "translationId")
	if translationID == "" {
		translationID = recString(rec, "sourceId")
	}
	return publishedPageResponse{
		ID:            recString(rec, "id"),
		Title:         recString(rec, "title"),
		Slug:          recString(rec, "path"),
		Locale:        recString(rec, "locale"),
		TranslationID: translationID,
		Translations:  h.translationsFor(ic, rec, translationID),
		Excerpt:       recString(rec, "excerpt"),
		Body:          parseJSONMap(rec["body"]),
		SEO:           parseJSONMap(rec["seo"]),
		AuthorName:    recString(rec, "authorName"),
		Categories:    parseTaxonomyRefs(rec["categories"]),
		Tags:          parseTaxonomyRefs(rec["tags"]),
		CoverImage:    recString(rec, "coverImage"),
		Featured:      recBool(rec, "featured"),
		ShowInNav:     !hasKey(rec, "showInNav") || recBool(rec, "showInNav"),
		SortOrder:     recInt64(rec, "sortOrder"),
		SSR:           recBool(rec, "ssr"),
		Version:       recInt64(rec, "version"),
		PublishedAt:   recString(rec, "publishedAt"),
	}
}

func parseStringList(v any) []string {
	switch a := v.(type) {
	case []string:
		return a
	case []any:
		out := make([]string, 0, len(a))
		for _, item := range a {
			if s, ok := item.(string); ok {
				out = append(out, s)
			}
		}
		return out
	case string:
		var out []string
		_ = json.Unmarshal([]byte(a), &out)
		return out
	}
	return []string{}
}

func parseJSONMap(v any) map[string]any {
	switch a := v.(type) {
	case map[string]any:
		return a
	case string:
		out := map[string]any{}
		_ = json.Unmarshal([]byte(a), &out)
		return out
	case []byte:
		out := map[string]any{}
		_ = json.Unmarshal(a, &out)
		return out
	}
	return map[string]any{}
}

func hasKey(rec engine.Record, key string) bool {
	_, ok := rec[key]
	return ok
}

func parseTaxonomyRefs(v any) []taxonomyRef {
	var raw []byte
	switch x := v.(type) {
	case []byte:
		raw = x
	case string:
		raw = []byte(x)
	default:
		return []taxonomyRef{}
	}
	var out []taxonomyRef
	if err := json.Unmarshal(raw, &out); err != nil {
		return []taxonomyRef{}
	}
	return out
}

// translationsFor returns all active published translations sharing a translationId.
func (h *publicHandlers) translationsFor(ic context.Context, rec engine.Record, translationID string) []translationLink {
	if translationID == "" {
		return nil
	}
	siteID := recString(rec, "siteId")
	orgID := recString(rec, "orgId")
	rows, err := h.models.List(ic, orgID, "published_content")
	if err != nil {
		return nil
	}
	out := make([]translationLink, 0)
	seen := map[string]bool{}
	for _, row := range rows {
		if recString(row, "siteId") != siteID || !recBool(row, "active") {
			continue
		}
		tid := recString(row, "translationId")
		if tid == "" {
			tid = recString(row, "sourceId")
		}
		if tid != translationID {
			continue
		}
		locale := recString(row, "locale")
		if seen[locale] {
			continue
		}
		seen[locale] = true
		out = append(out, translationLink{
			Locale: locale,
			Path:   recString(row, "path"),
			Title:  recString(row, "title"),
			Kind:   recString(row, "kind"),
		})
	}
	// stable ordering by locale
	for i := 1; i < len(out); i++ {
		for j := i; j > 0 && out[j].Locale < out[j-1].Locale; j-- {
			out[j], out[j-1] = out[j-1], out[j]
		}
	}
	return out
}
