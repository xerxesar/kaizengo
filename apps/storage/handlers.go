package storage

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"mime"
	"net/http"
	"strconv"
	"strings"

	"kaizengo/internal/domain/acl"
	"kaizengo/internal/host/auth"
	"kaizengo/internal/host/module"
	pstorage "kaizengo/internal/platform/storage"

	"github.com/go-chi/chi/v5"
)

type handlers struct {
	svc  *Service
	host *module.Host
}

func (h *handlers) authorize(ctx context.Context, p *auth.Principal, action string, rec map[string]any) error {
	authz, err := lookupAuthorizer(h.host)
	if err != nil {
		return err
	}
	return authz.MustAllow(ctx, acl.Check{
		OrgID:    p.OrgID,
		Resource: "storage.file",
		Action:   action,
		Record:   rec,
	})
}

func (h *handlers) upload(w http.ResponseWriter, r *http.Request) {
	p, ok := auth.PrincipalFrom(r.Context())
	if !ok || p == nil {
		writeError(w, http.StatusUnauthorized, "authentication required")
		return
	}
	if err := h.authorize(r.Context(), p, acl.ActCreate, nil); err != nil {
		writeError(w, http.StatusForbidden, "permission denied")
		return
	}
	maxBytes := h.svc.maxUploadBytes()
	if r.Body != nil {
		r.Body = http.MaxBytesReader(w, r.Body, maxBytes+(1<<20))
	}
	opts := pstorage.PutOptions{
		OrgID:      p.OrgID,
		AuthorID:   p.UserID,
		App:        appName,
		Visibility: pstorage.VisibilityPrivate,
	}
	var body io.Reader
	ct := strings.ToLower(strings.TrimSpace(r.Header.Get("Content-Type")))
	if strings.HasPrefix(ct, "multipart/form-data") {
		if err := r.ParseMultipartForm(32 << 20); err != nil {
			if isMaxBytesError(err) {
				writeError(w, http.StatusRequestEntityTooLarge, "upload is too large")
				return
			}
			writeError(w, http.StatusBadRequest, "invalid multipart upload: "+err.Error())
			return
		}
		if r.MultipartForm != nil {
			defer r.MultipartForm.RemoveAll()
		}
		file, hdr, err := r.FormFile("file")
		if err != nil {
			writeError(w, http.StatusBadRequest, "missing file field 'file'")
			return
		}
		defer file.Close()
		opts.Name = hdr.Filename
		opts.ContentType = hdr.Header.Get("Content-Type")
		if v := strings.TrimSpace(r.FormValue("app")); v != "" {
			opts.App = v
		}
		if v := strings.TrimSpace(r.FormValue("visibility")); v != "" {
			opts.Visibility = v
		}
		if v := strings.TrimSpace(r.FormValue("name")); v != "" {
			opts.Name = v
		}
		if v := strings.TrimSpace(r.FormValue("bucket")); v != "" {
			opts.Bucket = v
		}
		if v := strings.TrimSpace(r.FormValue("folderId")); v != "" {
			opts.FolderID = v
		}
		if raw := strings.TrimSpace(r.FormValue("metadata")); raw != "" {
			meta, err := parseMetadata(raw)
			if err != nil {
				writeError(w, http.StatusBadRequest, err.Error())
				return
			}
			opts.Metadata = meta
		}
		if owner, ok, err := ownerFromValues(
			r.FormValue("ownerApp"),
			r.FormValue("ownerModel"),
			r.FormValue("ownerRecordId"),
			opts.App,
		); err != nil {
			writeError(w, http.StatusBadRequest, err.Error())
			return
		} else if ok {
			opts.Owner = &owner
		}
		body = file
	} else {
		opts.Name = firstNonEmpty(r.URL.Query().Get("name"), r.Header.Get("X-File-Name"), "upload")
		opts.App = firstNonEmpty(r.URL.Query().Get("app"), r.Header.Get("X-Storage-App"), appName)
		opts.Bucket = firstNonEmpty(r.URL.Query().Get("bucket"), r.Header.Get("X-Storage-Bucket"))
		opts.FolderID = firstNonEmpty(r.URL.Query().Get("folderId"), r.Header.Get("X-Storage-Folder-Id"))
		opts.Visibility = firstNonEmpty(r.URL.Query().Get("visibility"), r.Header.Get("X-Storage-Visibility"), pstorage.VisibilityPrivate)
		opts.ContentType = r.Header.Get("Content-Type")
		if raw := strings.TrimSpace(r.URL.Query().Get("metadata")); raw != "" {
			meta, err := parseMetadata(raw)
			if err != nil {
				writeError(w, http.StatusBadRequest, err.Error())
				return
			}
			opts.Metadata = meta
		}
		if owner, ok, err := ownerFromValues(
			firstNonEmpty(r.URL.Query().Get("ownerApp"), r.Header.Get("X-Storage-Owner-App")),
			firstNonEmpty(r.URL.Query().Get("ownerModel"), r.Header.Get("X-Storage-Owner-Model")),
			firstNonEmpty(r.URL.Query().Get("ownerRecordId"), r.Header.Get("X-Storage-Owner-Record-Id")),
			opts.App,
		); err != nil {
			writeError(w, http.StatusBadRequest, err.Error())
			return
		} else if ok {
			opts.Owner = &owner
		}
		body = r.Body
	}
	if opts.Owner != nil {
		if err := authorizeOwnerRecord(r.Context(), h.host, p.OrgID, acl.ActCreate, *opts.Owner); err != nil {
			if errors.Is(err, auth.ErrForbidden) {
				writeError(w, http.StatusForbidden, "permission denied")
			} else {
				writeStorageError(w, err)
			}
			return
		}
	}
	if strings.TrimSpace(opts.Name) == "" {
		opts.Name = "upload"
	}
	file, err := h.svc.Put(r.Context(), opts, body)
	if err != nil {
		writeStorageError(w, err)
		return
	}
	writeJSON(w, http.StatusCreated, file)
}

func (h *handlers) serve(w http.ResponseWriter, r *http.Request) {
	p, ok := auth.PrincipalFrom(r.Context())
	if !ok || p == nil {
		writeError(w, http.StatusUnauthorized, "authentication required")
		return
	}
	id := strings.TrimSpace(chi.URLParam(r, "id"))
	f, err := h.svc.Stat(r.Context(), p.OrgID, id)
	if err != nil {
		writeStorageError(w, err)
		return
	}
	if err := authorizeStorageFile(r.Context(), h.host, acl.ActRead, f); err != nil {
		if errors.Is(err, auth.ErrForbidden) {
			writeError(w, http.StatusForbidden, "permission denied")
		} else {
			writeStorageError(w, err)
		}
		return
	}
	if r.Method == http.MethodHead {
		writeFileHeaders(w, r, f, "private, max-age=3600")
		w.WriteHeader(http.StatusOK)
		return
	}
	f, body, err := h.svc.Open(r.Context(), p.OrgID, id)
	if err != nil {
		writeStorageError(w, err)
		return
	}
	defer body.Close()
	streamFile(w, r, f, body, "private, max-age=3600")
}

func (h *handlers) servePublic(w http.ResponseWriter, r *http.Request) {
	id := strings.TrimSpace(chi.URLParam(r, "id"))
	f, body, err := h.svc.OpenPublic(r.Context(), id)
	if err != nil {
		writeStorageError(w, err)
		return
	}
	defer body.Close()
	if r.Method == http.MethodHead {
		writeFileHeaders(w, r, f, "public, max-age=86400")
		w.WriteHeader(http.StatusOK)
		return
	}
	streamFile(w, r, f, body, "public, max-age=86400")
}

func (h *handlers) remove(w http.ResponseWriter, r *http.Request) {
	p, ok := auth.PrincipalFrom(r.Context())
	if !ok || p == nil {
		writeError(w, http.StatusUnauthorized, "authentication required")
		return
	}
	id := strings.TrimSpace(chi.URLParam(r, "id"))
	f, err := h.svc.Stat(r.Context(), p.OrgID, id)
	if err != nil {
		writeStorageError(w, err)
		return
	}
	if err := authorizeStorageFile(r.Context(), h.host, acl.ActDelete, f); err != nil {
		if errors.Is(err, auth.ErrForbidden) {
			writeError(w, http.StatusForbidden, "permission denied")
		} else {
			writeStorageError(w, err)
		}
		return
	}
	if err := h.svc.Delete(r.Context(), p.OrgID, id); err != nil {
		writeStorageError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"ok": true})
}

func ownerFromValues(app, model, recordID, defaultApp string) (pstorage.OwnerRef, bool, error) {
	owner := pstorage.OwnerRef{
		App:      strings.TrimSpace(app),
		Model:    strings.TrimSpace(model),
		RecordID: strings.TrimSpace(recordID),
	}
	if owner.Empty() {
		return owner, false, nil
	}
	if owner.App == "" {
		owner.App = strings.TrimSpace(defaultApp)
	}
	if owner.App == "" || owner.Model == "" || owner.RecordID == "" {
		return owner, false, fmt.Errorf("ownerApp, ownerModel and ownerRecordId are all required together")
	}
	return owner, true, nil
}

func parseMetadata(raw string) (map[string]any, error) {
	var meta map[string]any
	if err := json.Unmarshal([]byte(raw), &meta); err != nil {
		return nil, fmt.Errorf("metadata must be a JSON object")
	}
	if len(meta) == 0 {
		return nil, nil
	}
	return meta, nil
}

func firstNonEmpty(values ...string) string {
	for _, v := range values {
		if strings.TrimSpace(v) != "" {
			return strings.TrimSpace(v)
		}
	}
	return ""
}

func writeFileHeaders(w http.ResponseWriter, r *http.Request, f *pstorage.File, cacheControl string) {
	contentType := f.MimeType
	if contentType == "" {
		contentType = "application/octet-stream"
	}
	w.Header().Set("Content-Type", contentType)
	if f.Size >= 0 {
		w.Header().Set("Content-Length", strconv.FormatInt(f.Size, 10))
	}
	if f.ETag != "" {
		etag := f.ETag
		if !strings.HasPrefix(etag, `"`) {
			etag = `"` + etag + `"`
		}
		w.Header().Set("ETag", etag)
	}
	disposition := "inline"
	if d := strings.ToLower(strings.TrimSpace(r.URL.Query().Get("download"))); d == "1" || d == "true" || d == "yes" {
		disposition = "attachment"
	}
	if f.Name != "" {
		if value := mime.FormatMediaType(disposition, map[string]string{"filename": f.Name}); value != "" {
			w.Header().Set("Content-Disposition", value)
		} else {
			w.Header().Set("Content-Disposition", disposition)
		}
	} else {
		w.Header().Set("Content-Disposition", disposition)
	}
	w.Header().Set("X-Content-Type-Options", "nosniff")
	w.Header().Set("Cache-Control", cacheControl)
}

func streamFile(w http.ResponseWriter, r *http.Request, f *pstorage.File, body io.Reader, cacheControl string) {
	writeFileHeaders(w, r, f, cacheControl)
	w.WriteHeader(http.StatusOK)
	_, _ = io.Copy(w, body)
}

func writeStorageError(w http.ResponseWriter, err error) {
	switch {
	case errors.Is(err, pstorage.ErrNotConfigured):
		writeError(w, http.StatusServiceUnavailable, "storage backend is not configured")
	case errors.Is(err, pstorage.ErrNotFound):
		writeError(w, http.StatusNotFound, "file not found")
	case errors.Is(err, pstorage.ErrTooLarge) || isMaxBytesError(err):
		writeError(w, http.StatusRequestEntityTooLarge, "file is too large")
	case errors.Is(err, pstorage.ErrAlreadyExists):
		writeError(w, http.StatusConflict, err.Error())
	default:
		writeError(w, http.StatusInternalServerError, err.Error())
	}
}

func isMaxBytesError(err error) bool {
	var maxErr *http.MaxBytesError
	if errors.As(err, &maxErr) {
		return true
	}
	return strings.Contains(strings.ToLower(err.Error()), "request body too large")
}

func writeJSON(w http.ResponseWriter, status int, payload any) {
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(status)
	_ = json.NewEncoder(w).Encode(payload)
}

func writeError(w http.ResponseWriter, status int, msg string) {
	writeJSON(w, status, map[string]any{"error": msg})
}
