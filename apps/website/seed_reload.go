package website

import (
	"context"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"os"
	"path/filepath"
	"strings"
	"time"

	"kaizengo/internal/host/auth"
	"kaizengo/internal/host/module"
	"kaizengo/internal/runtime/engine"

	"github.com/go-chi/chi/v5"
)

const maxSeedFileBytes = 10 << 20

var seedHTTPClient = &http.Client{Timeout: 8 * time.Second}

// loadSeedBytesForSite reads public/kaizen-seed.json from the site's current
// uploaded dist, or fetches it from the proxied frontend in proxy mode.
func loadSeedBytesForSite(site engine.Record) ([]byte, error) {
	slug := recString(site, "slug")
	if recString(site, "serveMode") == "proxy" {
		target := strings.TrimRight(strings.TrimSpace(recString(site, "proxyUrl")), "/")
		if target == "" {
			return nil, fmt.Errorf("site is in proxy mode but has no proxy URL")
		}
		seedURL := target + "/s/" + url.PathEscape(slug) + "/kaizen-seed.json"
		req, err := http.NewRequest(http.MethodGet, seedURL, nil)
		if err != nil {
			return nil, fmt.Errorf("invalid seed URL: %w", err)
		}
		resp, err := seedHTTPClient.Do(req)
		if err != nil {
			return nil, fmt.Errorf("could not fetch %s: %w", seedURL, err)
		}
		defer resp.Body.Close()
		if resp.StatusCode != http.StatusOK {
			return nil, fmt.Errorf("could not fetch %s (HTTP %d)", seedURL, resp.StatusCode)
		}
		raw, err := io.ReadAll(io.LimitReader(resp.Body, maxSeedFileBytes+1))
		if err != nil {
			return nil, fmt.Errorf("could not read %s: %w", seedURL, err)
		}
		if len(raw) > maxSeedFileBytes {
			return nil, fmt.Errorf("%s is too large", seedURL)
		}
		return raw, nil
	}

	if recInt64(site, "distVersion") <= 0 {
		return nil, fmt.Errorf("no website build has been uploaded for this site")
	}
	base := siteDistDir(recString(site, "orgId"), recString(site, "id"))
	candidates := []string{
		filepath.Join(base, "kaizen-seed.json"),
		filepath.Join(base, "public", "kaizen-seed.json"),
	}
	for _, candidate := range candidates {
		raw, err := os.ReadFile(candidate)
		if err == nil {
			if len(raw) > maxSeedFileBytes {
				return nil, fmt.Errorf("kaizen-seed.json is too large")
			}
			return raw, nil
		}
	}
	return nil, fmt.Errorf("kaizen-seed.json was not found in the uploaded build")
}

// reloadSeedForSite loads and applies the site's seed file. It returns the
// refreshed site record so callers (public site queries in dev mode) can
// expose the newly seeded options immediately.
func reloadSeedForSite(
	ctx context.Context,
	host *module.Host,
	models *engine.ModelRegistry,
	orgID, userID string,
	site engine.Record,
) (engine.Record, siteSeedResult, error) {
	siteID := recString(site, "id")
	raw, err := loadSeedBytesForSite(site)
	if err != nil {
		return site, siteSeedResult{Error: err.Error()}, err
	}
	if strings.TrimSpace(userID) == "" {
		userID = recString(site, "authorId")
	}
	result := applySiteSeed(ctx, host, models, orgID, userID, siteID, raw)
	if !result.Applied {
		errText := result.Error
		if errText == "" {
			errText = "could not apply kaizen-seed.json"
		}
		return site, result, fmt.Errorf("%s", errText)
	}
	updated, err := models.Get(engine.WithInternal(ctx), orgID, "site", siteID)
	if err != nil {
		return site, result, nil
	}
	return updated, result, nil
}

// reloadSeed is the staff endpoint used by the site editor's Reload seed button.
// POST /api/website/sites/{siteId}/seed
func (d *distHandlers) reloadSeed(w http.ResponseWriter, r *http.Request) {
	principal, ok := auth.PrincipalFrom(r.Context())
	if !ok {
		writeError(w, http.StatusUnauthorized, "authentication required")
		return
	}
	siteID := strings.TrimSpace(chi.URLParam(r, "siteId"))
	site, err := d.models.Get(r.Context(), principal.OrgID, "site", siteID)
	if err != nil {
		writeError(w, http.StatusNotFound, "site not found")
		return
	}
	_, result, err := reloadSeedForSite(r.Context(), d.host, d.models, principal.OrgID, principal.UserID, site)
	if err != nil {
		writeError(w, http.StatusBadRequest, err.Error())
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"seed": result})
}
