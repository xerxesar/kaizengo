package website

import (
	"archive/zip"
	"bytes"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"mime"
	"net/http"
	"net/http/httputil"
	"net/url"
	"os"
	"path"
	"path/filepath"
	"strings"
	"sync"
	"time"

	"kaizengo/internal/host/auth"
	"kaizengo/internal/host/module"
	"kaizengo/internal/runtime/engine"

	"github.com/go-chi/chi/v5"
)

const (
	maxDistUploadBytes   = 100 << 20 // compressed zip limit
	maxDistUnpackedBytes = 256 << 20 // extracted limit
	maxDistFiles         = 5000
)

type distHandlers struct {
	models *engine.ModelRegistry
	host   *module.Host
}

var proxyCache sync.Map // target URL -> *httputil.ReverseProxy

func (d *distHandlers) proxyFor(target string) (*httputil.ReverseProxy, error) {
	if cached, ok := proxyCache.Load(target); ok {
		return cached.(*httputil.ReverseProxy), nil
	}
	u, err := url.Parse(target)
	if err != nil || u.Scheme == "" || u.Host == "" {
		return nil, fmt.Errorf("invalid proxy URL %q", target)
	}
	proxy := httputil.NewSingleHostReverseProxy(u)
	proxy.ErrorHandler = func(w http.ResponseWriter, r *http.Request, err error) {
		writeHTMLNotFound(w, "The proxied website is unavailable: "+err.Error())
	}
	actual, _ := proxyCache.LoadOrStore(target, proxy)
	return actual.(*httputil.ReverseProxy), nil
}

// proxyRequest forwards /s/<siteSlug>/... to a site's configured address
// (for example a Next.js Node server running with basePath /s/<siteSlug>).
func (d *distHandlers) proxyRequest(w http.ResponseWriter, r *http.Request, target string) {
	proxy, err := d.proxyFor(target)
	if err != nil {
		writeHTMLNotFound(w, err.Error())
		return
	}
	if r.Header.Get("X-Forwarded-Host") == "" {
		r.Header.Set("X-Forwarded-Host", r.Host)
	}
	if r.Header.Get("X-Forwarded-Proto") == "" {
		if r.TLS != nil {
			r.Header.Set("X-Forwarded-Proto", "https")
		} else {
			r.Header.Set("X-Forwarded-Proto", "http")
		}
	}
	proxy.ServeHTTP(w, r)
}

func distRootDir() string {
	if v := strings.TrimSpace(os.Getenv("WEBSITE_DIST_DIR")); v != "" {
		return v
	}
	return filepath.Join(".kaizengo", "website", "dist")
}

func safeSegment(s string) string {
	var b strings.Builder
	for _, r := range strings.TrimSpace(s) {
		if (r >= 'a' && r <= 'z') || (r >= 'A' && r <= 'Z') || (r >= '0' && r <= '9') || r == '-' || r == '_' {
			b.WriteRune(r)
		}
	}
	out := b.String()
	if out == "" {
		return "_"
	}
	return out
}

func siteDistDir(orgID, siteID string) string {
	return filepath.Join(distRootDir(), safeSegment(orgID), safeSegment(siteID))
}

// redirectToSlash sends /s/<slug> to /s/<slug>/ so relative asset URLs in the
// uploaded dist resolve inside the site's base path.
func (d *distHandlers) redirectToSlash(w http.ResponseWriter, r *http.Request) {
	slug := chi.URLParam(r, "siteSlug")
	ic := engine.WithInternal(r.Context())
	rec, err := d.models.FindBy(ic, "site", "slug", slug)
	if err != nil || rec == nil || !recBool(rec, "active") {
		writeHTMLNotFound(w, "Site not found")
		return
	}
	target := "/s/" + slug + "/"
	if r.URL.RawQuery != "" {
		target += "?" + r.URL.RawQuery
	}
	http.Redirect(w, r, target, http.StatusFound)
}

// serveDist serves the uploaded prebuilt website dist for a site. Unknown
// extensionless paths fall back to index.html (SPA / static-export routing).
func (d *distHandlers) serveDist(w http.ResponseWriter, r *http.Request) {
	slug := chi.URLParam(r, "siteSlug")
	ic := engine.WithInternal(r.Context())
	rec, err := d.models.FindBy(ic, "site", "slug", slug)
	if err != nil || rec == nil || !recBool(rec, "active") {
		writeHTMLNotFound(w, "Site not found")
		return
	}
	if r.TLS != nil || strings.EqualFold(r.Header.Get("X-Forwarded-Proto"), "https") {
		w.Header().Set("Strict-Transport-Security", "max-age=31536000")
	}
	if recString(rec, "serveMode") == "proxy" {
		target := strings.TrimSpace(recString(rec, "proxyUrl"))
		if target == "" {
			writeHTMLNotFound(w, "This site is configured to proxy an address, but no proxy URL is set")
			return
		}
		d.proxyRequest(w, r, target)
		return
	}
	if recInt64(rec, "distVersion") <= 0 {
		writeHTMLNotFound(w, "No website build has been uploaded for this site yet")
		return
	}

	base := siteDistDir(recString(rec, "orgId"), recString(rec, "id"))
	if !dirExists(base) {
		writeHTMLNotFound(w, "No website build has been uploaded for this site yet")
		return
	}
	rootMode := recBool(rec, "rootMode")
	rootBuilt := rootBuiltDist(base)
	rewriteRootAssets := rootBuilt && !rootMode
	serve := func(file, contentType string) {
		if rewriteRootAssets {
			serveRootDistFile(w, r, file, slug, contentType)
			return
		}
		serveStaticFile(w, r, file, contentType)
	}

	rel := strings.Trim(chi.URLParam(r, "*"), "/")
	if rel == "" {
		rel = "index.html"
	}
	clean := path.Clean("/" + rel)
	relPath := strings.TrimPrefix(clean, "/")
	full := filepath.Join(base, filepath.FromSlash(relPath))
	if !pathInside(base, full) {
		writeHTMLNotFound(w, "Not found")
		return
	}

	info, statErr := os.Stat(full)
	if statErr == nil && info.IsDir() {
		index := filepath.Join(full, "index.html")
		if idx, err := os.Stat(index); err == nil && !idx.IsDir() {
			serve(index, "text/html; charset=utf-8")
			return
		}
	}
	if statErr != nil || info.IsDir() {
		// Next.js static export with trailingSlash writes clean routes as
		// <route>/index.html. Serve that before falling back to root index.html.
		if filepath.Ext(relPath) == "" {
			routeIndex := filepath.Join(full, "index.html")
			if idx, err := os.Stat(routeIndex); err == nil && !idx.IsDir() {
				serve(routeIndex, "text/html; charset=utf-8")
				return
			}
			if d.hasPublishedRoute(r, rec, relPath) {
				index := filepath.Join(base, "index.html")
				if idx, err := os.Stat(index); err == nil && !idx.IsDir() {
					serve(index, "text/html; charset=utf-8")
					return
				}
			}
		}
		serveDistNotFound(w, base, rewriteRootAssets, slug)
		return
	}
	serve(full, "")
}

type distBuildInfo struct {
	modTime int64
	size    int64
	root    bool
}

var distBuildCache sync.Map // dist base dir -> distBuildInfo

// rootBuiltDist reports whether an uploaded dist was exported at the domain
// root (asset URLs like "/_next/...") rather than under /s/<slug>/.
func rootBuiltDist(base string) bool {
	index := filepath.Join(base, "index.html")
	info, err := os.Stat(index)
	if err != nil {
		return false
	}
	if cached, ok := distBuildCache.Load(base); ok {
		c := cached.(distBuildInfo)
		if c.modTime == info.ModTime().UnixNano() && c.size == info.Size() {
			return c.root
		}
	}
	raw, err := os.ReadFile(index)
	if err != nil {
		return false
	}
	text := string(raw)
	root := strings.Contains(text, `"/_next/`) || strings.Contains(text, `'/_next/`)
	distBuildCache.Store(base, distBuildInfo{
		modTime: info.ModTime().UnixNano(),
		size:    info.Size(),
		root:    root,
	})
	return root
}

func isRootDistTextFile(file string) bool {
	switch strings.ToLower(filepath.Ext(file)) {
	case ".html", ".htm", ".txt", ".js", ".mjs", ".css", ".json", ".xml", ".svg":
		return true
	default:
		return false
	}
}

func injectRuntimeBasePath(html, basePath string) string {
	baseJSON, _ := json.Marshal(basePath)
	chunksJSON, _ := json.Marshal(strings.TrimRight(basePath, "/") + "/_next/")
	script := fmt.Sprintf(`<script>window.__KG_BASE_PATH__=%s;window.TURBOPACK_CHUNK_BASE_PATH=%s;</script>`, baseJSON, chunksJSON)
	lower := strings.ToLower(html)
	idx := strings.Index(lower, "<head")
	if idx >= 0 {
		if end := strings.IndexByte(lower[idx:], '>'); end >= 0 {
			pos := idx + end + 1
			return html[:pos] + script + html[pos:]
		}
	}
	return script + html
}

// serveRootDistFile serves a root-built dist under /s/<slug>/ by rewriting
// Next asset prefixes and injecting the runtime base path for the site SDK.
func serveRootDistFile(w http.ResponseWriter, r *http.Request, file, slug, contentType string) {
	if !isRootDistTextFile(file) {
		serveStaticFile(w, r, file, contentType)
		return
	}
	raw, err := os.ReadFile(file)
	if err != nil {
		writeHTMLNotFound(w, "Not found")
		return
	}
	info, err := os.Stat(file)
	if err != nil || info.IsDir() {
		writeHTMLNotFound(w, "Not found")
		return
	}
	basePath := "/s/" + strings.Trim(slug, "/")
	text := strings.ReplaceAll(string(raw), "/_next/", basePath+"/_next/")
	ext := strings.ToLower(filepath.Ext(file))
	if ext == ".html" || ext == ".htm" {
		text = injectRuntimeBasePath(text, basePath)
	}
	contentType = contentTypeForDistFile(file, contentType)
	w.Header().Set("Content-Type", contentType)
	w.Header().Set("Cache-Control", cacheControlForDistFile(file))
	http.ServeContent(w, r, info.Name(), info.ModTime(), bytes.NewReader([]byte(text)))
}

func serveStaticFile(w http.ResponseWriter, r *http.Request, file, contentType string) {
	f, err := os.Open(file)
	if err != nil {
		writeHTMLNotFound(w, "Not found")
		return
	}
	defer f.Close()
	info, err := f.Stat()
	if err != nil || info.IsDir() {
		writeHTMLNotFound(w, "Not found")
		return
	}
	contentType = contentTypeForDistFile(file, contentType)
	w.Header().Set("Content-Type", contentType)
	w.Header().Set("Cache-Control", cacheControlForDistFile(file))
	http.ServeContent(w, r, info.Name(), info.ModTime(), f)
}

// contentTypeForDistFile keeps modern asset MIME types correct even on minimal
// servers whose system mime.types database lacks woff2/webp/avif entries.
func contentTypeForDistFile(file, contentType string) string {
	if contentType != "" {
		return contentType
	}
	ext := strings.ToLower(path.Ext(file))
	switch ext {
	case ".html", ".htm":
		return "text/html; charset=utf-8"
	case ".css":
		return "text/css; charset=utf-8"
	case ".js", ".mjs":
		return "text/javascript; charset=utf-8"
	case ".json":
		return "application/json; charset=utf-8"
	case ".xml":
		return "application/xml; charset=utf-8"
	case ".txt":
		return "text/plain; charset=utf-8"
	case ".svg":
		return "image/svg+xml"
	case ".png":
		return "image/png"
	case ".jpg", ".jpeg":
		return "image/jpeg"
	case ".webp":
		return "image/webp"
	case ".avif":
		return "image/avif"
	case ".gif":
		return "image/gif"
	case ".ico":
		return "image/x-icon"
	case ".woff":
		return "font/woff"
	case ".woff2":
		return "font/woff2"
	case ".ttf":
		return "font/ttf"
	case ".otf":
		return "font/otf"
	}
	if mimeType := mime.TypeByExtension(ext); mimeType != "" {
		return mimeType
	}
	return "application/octet-stream"
}

// cacheControlForDistFile gives hashed Next.js build assets long-lived immutable
// caching and keeps HTML fresh so new deployments are picked up immediately.
func cacheControlForDistFile(file string) string {
	p := filepath.ToSlash(strings.ToLower(file))
	if strings.Contains(p, "/_next/static/") {
		return "public, max-age=31536000, immutable"
	}
	switch path.Ext(p) {
	case ".html", ".htm":
		return "no-cache"
	case ".js", ".mjs", ".css":
		return "public, max-age=604800"
	case ".png", ".jpg", ".jpeg", ".webp", ".avif", ".gif", ".svg", ".ico", ".woff", ".woff2", ".ttf", ".otf":
		return "public, max-age=2592000"
	case ".json", ".xml", ".txt":
		return "public, max-age=3600"
	default:
		return "public, max-age=3600"
	}
}

func serveDistNotFound(w http.ResponseWriter, base string, rootBuilt bool, slug string) {
	raw, err := os.ReadFile(filepath.Join(base, "404.html"))
	if err != nil {
		writeHTMLNotFound(w, "Not found")
		return
	}
	text := string(raw)
	if rootBuilt {
		basePath := "/s/" + strings.Trim(slug, "/")
		text = strings.ReplaceAll(text, "/_next/", basePath+"/_next/")
		text = injectRuntimeBasePath(text, basePath)
	}
	w.Header().Set("Content-Type", "text/html; charset=utf-8")
	w.Header().Set("Cache-Control", "no-cache")
	w.WriteHeader(http.StatusNotFound)
	_, _ = w.Write([]byte(text))
}

// hasPublishedRoute reports whether a path resolves to a published CMS page,
// blog listing or entry for this site. Only then should a missing static file
// fall back to the runtime shell; unknown paths get a real 404 response.
func (d *distHandlers) hasPublishedRoute(r *http.Request, site engine.Record, relPath string) bool {
	if d.models == nil {
		return false
	}
	clean := strings.Trim(path.Clean("/"+relPath), "/")
	if clean == "" || clean == "blog" {
		return true
	}
	kind := "page"
	target := clean
	if strings.HasPrefix(clean, "blog/") {
		kind = "entry"
		target = strings.TrimPrefix(clean, "blog/")
	}
	ic := engine.WithInternal(r.Context())
	rows, err := d.models.List(ic, recString(site, "orgId"), "published_content")
	if err != nil {
		return false
	}
	siteID := recString(site, "id")
	for _, row := range rows {
		if recString(row, "siteId") != siteID || !recBool(row, "active") {
			continue
		}
		if recString(row, "kind") == kind && recString(row, "path") == target {
			return true
		}
	}
	return false
}

func writeHTMLNotFound(w http.ResponseWriter, message string) {
	w.Header().Set("Content-Type", "text/html; charset=utf-8")
	w.WriteHeader(http.StatusNotFound)
	fmt.Fprintf(w, `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>%s</title><style>body{font-family:system-ui,sans-serif;max-width:40rem;margin:4rem auto;padding:0 2rem;text-align:center}h1{font-size:1.25rem}</style></head><body><h1>%s</h1></body></html>`,
		message, message)
}

func dirExists(p string) bool {
	info, err := os.Stat(p)
	return err == nil && info.IsDir()
}

func pathInside(base, target string) bool {
	baseAbs, err1 := filepath.Abs(base)
	targetAbs, err2 := filepath.Abs(target)
	if err1 != nil || err2 != nil {
		return false
	}
	rel, err := filepath.Rel(baseAbs, targetAbs)
	if err != nil {
		return false
	}
	return rel == "." || (rel != ".." && !strings.HasPrefix(rel, ".."+string(filepath.Separator)))
}

type distUploadResponse struct {
	Version        int64           `json:"version"`
	Files          int             `json:"files"`
	Bytes          int64           `json:"bytes"`
	UploadedAt     string          `json:"uploadedAt"`
	HasIndex       bool            `json:"hasIndex"`
	ExtractedEntry string          `json:"entry"`
	Seed           *siteSeedResult `json:"seed,omitempty"`
}

// uploadDist accepts a zip of a prebuilt website dist (field "file" in a
// multipart form, or a raw application/zip body), extracts it safely and
// replaces the site's previous dist. It is staff-only (session + model ACL).
func (d *distHandlers) uploadDist(w http.ResponseWriter, r *http.Request) {
	principal, ok := auth.PrincipalFrom(r.Context())
	if !ok {
		writeError(w, http.StatusUnauthorized, "authentication required")
		return
	}
	siteID := chi.URLParam(r, "siteId")
	site, err := d.models.Get(r.Context(), principal.OrgID, "site", siteID)
	if err != nil {
		writeError(w, http.StatusNotFound, "site not found")
		return
	}

	r.Body = http.MaxBytesReader(w, r.Body, maxDistUploadBytes)
	seedRequested := strings.EqualFold(strings.TrimSpace(r.URL.Query().Get("seed")), "true") || r.URL.Query().Get("seed") == "1"
	var readerAt io.ReaderAt
	var zipSize int64
	var cleanup []func()
	defer func() {
		for _, fn := range cleanup {
			fn()
		}
	}()

	ct := strings.ToLower(r.Header.Get("Content-Type"))
	if strings.HasPrefix(ct, "multipart/form-data") {
		if err := r.ParseMultipartForm(16 << 20); err != nil {
			writeError(w, http.StatusBadRequest, "invalid multipart upload: "+err.Error())
			return
		}
		file, hdr, err := r.FormFile("file")
		if err != nil {
			writeError(w, http.StatusBadRequest, "missing zip file field 'file'")
			return
		}
		cleanup = append(cleanup, func() { _ = file.Close() })
		readerAt, zipSize = file, hdr.Size
		if v := strings.TrimSpace(r.FormValue("seed")); v != "" {
			seedRequested = strings.EqualFold(v, "true") || v == "1"
		}
	} else {
		raw, err := io.ReadAll(r.Body)
		if err != nil {
			writeError(w, http.StatusBadRequest, "reading upload body: "+err.Error())
			return
		}
		if len(raw) == 0 {
			writeError(w, http.StatusBadRequest, "empty upload")
			return
		}
		readerAt, zipSize = bytes.NewReader(raw), int64(len(raw))
	}

	zr, err := zip.NewReader(readerAt, zipSize)
	if err != nil {
		writeError(w, http.StatusBadRequest, "invalid zip archive: "+err.Error())
		return
	}

	if err := os.MkdirAll(distRootDir(), 0o755); err != nil {
		writeError(w, http.StatusInternalServerError, "could not prepare dist storage")
		return
	}
	tempDir, err := os.MkdirTemp(distRootDir(), "upload-*")
	if err != nil {
		writeError(w, http.StatusInternalServerError, "could not create temp dir")
		return
	}
	defer func() { _ = os.RemoveAll(tempDir) }()

	files, totalBytes, err := extractZip(zr, tempDir)
	if err != nil {
		writeError(w, http.StatusBadRequest, err.Error())
		return
	}

	root, err := normalizeDistRoot(tempDir)
	if err != nil {
		writeError(w, http.StatusBadRequest, err.Error())
		return
	}

	targetDir := siteDistDir(principal.OrgID, recString(site, "id"))
	if err := os.MkdirAll(filepath.Dir(targetDir), 0o755); err != nil {
		writeError(w, http.StatusInternalServerError, "could not prepare site dist dir")
		return
	}
	backup := targetDir + ".old-" + fmt.Sprint(time.Now().UnixNano())
	hadExisting := dirExists(targetDir)
	if hadExisting {
		if err := os.Rename(targetDir, backup); err != nil {
			writeError(w, http.StatusInternalServerError, "could not replace previous dist")
			return
		}
	}
	if err := os.Rename(root, targetDir); err != nil {
		if hadExisting {
			_ = os.Rename(backup, targetDir)
		}
		writeError(w, http.StatusInternalServerError, "could not install dist")
		return
	}
	if hadExisting {
		_ = os.RemoveAll(backup)
	}
	distBuildCache.Delete(targetDir)

	now := time.Now().UTC().Format(time.RFC3339)
	version := recInt64(site, "distVersion") + 1
	if _, err := d.models.Update(engine.WithInternalWrite(r.Context()), principal.OrgID, "site", siteID, map[string]any{
		"distVersion":    version,
		"distUploadedAt": now,
	}); err != nil {
		writeError(w, http.StatusInternalServerError, "could not update site dist metadata: "+err.Error())
		return
	}

	response := distUploadResponse{
		Version:        version,
		Files:          files,
		Bytes:          totalBytes,
		UploadedAt:     now,
		HasIndex:       true,
		ExtractedEntry: "index.html",
	}
	if seedRequested {
		seedPath := filepath.Join(targetDir, "kaizen-seed.json")
		if !fileExists(seedPath) {
			fallback := filepath.Join(targetDir, "public", "kaizen-seed.json")
			if fileExists(fallback) {
				seedPath = fallback
			}
		}
		if !fileExists(seedPath) {
			response.Seed = &siteSeedResult{
				Applied: false,
				Error:   "kaizen-seed.json was not found in the uploaded build",
			}
		} else {
			raw, readErr := os.ReadFile(seedPath)
			if readErr != nil {
				response.Seed = &siteSeedResult{Applied: false, Error: "could not read kaizen-seed.json: " + readErr.Error()}
			} else {
				result := applySiteSeed(r.Context(), d.host, d.models, principal.OrgID, principal.UserID, siteID, raw)
				response.Seed = &result
			}
		}
	}
	writeJSON(w, http.StatusOK, response)
}

// deleteDist removes the site's uploaded build and resets its dist metadata.
func (d *distHandlers) deleteDist(w http.ResponseWriter, r *http.Request) {
	principal, ok := auth.PrincipalFrom(r.Context())
	if !ok {
		writeError(w, http.StatusUnauthorized, "authentication required")
		return
	}
	siteID := chi.URLParam(r, "siteId")
	if _, err := d.models.Get(r.Context(), principal.OrgID, "site", siteID); err != nil {
		writeError(w, http.StatusNotFound, "site not found")
		return
	}
	distDir := siteDistDir(principal.OrgID, siteID)
	if err := os.RemoveAll(distDir); err != nil {
		writeError(w, http.StatusInternalServerError, "could not remove dist")
		return
	}
	distBuildCache.Delete(distDir)
	if _, err := d.models.Update(engine.WithInternalWrite(r.Context()), principal.OrgID, "site", siteID, map[string]any{
		"distVersion":    0,
		"distUploadedAt": "",
	}); err != nil {
		writeError(w, http.StatusInternalServerError, "could not update site metadata: "+err.Error())
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"ok": true})
}

func extractZip(zr *zip.Reader, root string) (int, int64, error) {
	var total int64
	files := 0
	for _, f := range zr.File {
		name := strings.ReplaceAll(f.Name, "\\", "/")
		if strings.HasPrefix(name, "__MACOSX/") || strings.HasSuffix(name, "/.DS_Store") || name == ".DS_Store" {
			continue
		}
		clean := path.Clean("/" + name)
		rel := strings.TrimPrefix(clean, "/")
		if rel == "" || strings.HasPrefix(rel, "..") {
			continue
		}
		target := filepath.Join(root, filepath.FromSlash(rel))
		if !pathInside(root, target) {
			return 0, 0, errors.New("zip contains an unsafe path")
		}
		if f.FileInfo().IsDir() || strings.HasSuffix(name, "/") {
			continue
		}
		files++
		if files > maxDistFiles {
			return 0, 0, fmt.Errorf("zip has too many files (max %d)", maxDistFiles)
		}
		if err := os.MkdirAll(filepath.Dir(target), 0o755); err != nil {
			return 0, 0, err
		}
		rc, err := f.Open()
		if err != nil {
			return 0, 0, err
		}
		out, err := os.OpenFile(target, os.O_CREATE|os.O_WRONLY|os.O_TRUNC, 0o644)
		if err != nil {
			_ = rc.Close()
			return 0, 0, err
		}
		remaining := maxDistUnpackedBytes - total
		n, copyErr := io.Copy(out, io.LimitReader(rc, remaining+1))
		_ = rc.Close()
		closeErr := out.Close()
		if copyErr != nil {
			return 0, 0, copyErr
		}
		if closeErr != nil {
			return 0, 0, closeErr
		}
		total += n
		if total > maxDistUnpackedBytes {
			return 0, 0, errors.New("zip is too large when unpacked")
		}
	}
	if files == 0 {
		return 0, 0, errors.New("zip contains no files")
	}
	return files, total, nil
}

// normalizeDistRoot accepts zips whose files sit inside one top-level folder
// (common when zipping a dist directory). It returns the directory containing
// index.html.
func normalizeDistRoot(dir string) (string, error) {
	if fileExists(filepath.Join(dir, "index.html")) {
		return dir, nil
	}
	entries, err := os.ReadDir(dir)
	if err != nil {
		return "", err
	}
	var dirs []string
	for _, e := range entries {
		if e.IsDir() {
			dirs = append(dirs, e.Name())
		}
	}
	if len(dirs) == 1 {
		sub := filepath.Join(dir, dirs[0])
		if fileExists(filepath.Join(sub, "index.html")) {
			return sub, nil
		}
	}
	return "", errors.New("zip must contain index.html at the root (or inside one top-level folder)")
}

func fileExists(path string) bool {
	info, err := os.Stat(path)
	return err == nil && !info.IsDir()
}
