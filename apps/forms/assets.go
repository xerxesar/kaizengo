package forms

import (
	"bytes"
	"context"
	"encoding/base64"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"mime"
	"net/http"
	"path"
	"strconv"
	"strings"
	"unicode"

	"kaizengo/internal/host/auth"
	pstorage "kaizengo/internal/platform/storage"
	"kaizengo/internal/runtime/engine"

	"github.com/go-chi/chi/v5"
)

// Uploaded images (question media in the designer and customer file answers).
// New assets are stored through the central storage app (storage.files) and
// linked by fileId; legacy rows with base64 content remain readable as a
// fallback. Images are served through:
//   - GET /api/forms/assets/{id}                      (staff session)
//   - GET /api/forms/public/{token}/assets/{assetId}  (customer share token)
//   - POST /api/forms/assets                          (staff upload)
//   - POST /api/forms/public/{token}/upload           (customer upload)
// Only raster images are accepted; SVG is rejected to avoid script injection.

const (
	maxImageUploadBytes = 5 << 20
	maxImageUploadBody  = 8 << 20
	maxFilesPerQuestion = 20
)

var allowedImageMime = map[string]bool{
	"image/png":  true,
	"image/jpeg": true,
	"image/webp": true,
	"image/gif":  true,
}

var imageMimeExt = map[string]string{
	"image/png":  ".png",
	"image/jpeg": ".jpg",
	"image/webp": ".webp",
	"image/gif":  ".gif",
}

type imageUploadPayload struct {
	FileName string `json:"fileName"`
	MimeType string `json:"mimeType"`
	Data     string `json:"data"`
	FormID   string `json:"formId"`
}

type assetDTO struct {
	ID       string `json:"id"`
	URL      string `json:"url"`
	FileName string `json:"fileName"`
	MimeType string `json:"mimeType"`
	Size     int    `json:"size"`
}

func sanitizeUploadName(name, mimeType string) string {
	base := path.Base(strings.ReplaceAll(name, "\\", "/"))
	var b strings.Builder
	for _, r := range base {
		if unicode.IsControl(r) || r == '"' {
			continue
		}
		b.WriteRune(r)
	}
	clean := strings.TrimSpace(b.String())
	if clean == "" || clean == "." || clean == ".." || clean == "/" {
		clean = "image" + imageMimeExt[mimeType]
	}
	runes := []rune(clean)
	if len(runes) > 120 {
		clean = string(runes[len(runes)-120:])
	}
	return clean
}

func decodeImageUpload(w http.ResponseWriter, r *http.Request) (imageUploadPayload, string, []byte, error) {
	var payload imageUploadPayload
	r.Body = http.MaxBytesReader(w, r.Body, maxImageUploadBody)
	defer r.Body.Close()
	if err := json.NewDecoder(r.Body).Decode(&payload); err != nil {
		return payload, "", nil, fmt.Errorf("invalid upload body: %w", err)
	}
	data := strings.TrimSpace(payload.Data)
	if data == "" {
		return payload, "", nil, fmt.Errorf("missing file data")
	}
	if strings.HasPrefix(data, "data:") {
		if comma := strings.Index(data, ","); comma >= 0 {
			data = data[comma+1:]
		}
	}
	raw, err := base64.StdEncoding.DecodeString(data)
	if err != nil {
		return payload, "", nil, fmt.Errorf("invalid file data")
	}
	if len(raw) == 0 {
		return payload, "", nil, fmt.Errorf("empty file")
	}
	if len(raw) > maxImageUploadBytes {
		return payload, "", nil, fmt.Errorf("image is too large (max 5 MB)")
	}

	declared := strings.ToLower(strings.TrimSpace(payload.MimeType))
	detected := strings.ToLower(http.DetectContentType(raw))
	mimeType := ""
	if allowedImageMime[detected] {
		mimeType = detected
	} else if declared == "image/webp" && len(raw) >= 12 && string(raw[0:4]) == "RIFF" && string(raw[8:12]) == "WEBP" {
		mimeType = "image/webp"
	}
	if mimeType == "" {
		return payload, "", nil, fmt.Errorf("unsupported image type (use PNG, JPEG, WebP or GIF)")
	}

	payload.FileName = sanitizeUploadName(payload.FileName, mimeType)
	return payload, mimeType, raw, nil
}

func createFormAsset(
	ctx context.Context,
	models *engine.ModelRegistry,
	store pstorage.Service,
	orgID, authorID, formID, fileName, mimeType string,
	raw []byte,
) (engine.Record, error) {
	fields := map[string]any{
		"fileName": fileName,
		"mimeType": mimeType,
		"size":     int64(len(raw)),
	}
	if formID != "" {
		fields["formId"] = formID
	}
	rec, err := models.Create(engine.WithInternal(ctx), orgID, authorID, "form_asset", fields)
	if err != nil {
		return nil, err
	}
	id := recString(rec, "id")
	if store != nil {
		file, putErr := store.Put(ctx, pstorage.PutOptions{
			OrgID:       orgID,
			AuthorID:    authorID,
			App:         "forms",
			Name:        fileName,
			ContentType: mimeType,
			Visibility:  pstorage.VisibilityPrivate,
			Owner: &pstorage.OwnerRef{
				App:      "forms",
				Model:    "form_asset",
				RecordID: id,
			},
		}, bytes.NewReader(raw))
		switch {
		case putErr == nil:
			updated, err := models.Update(engine.WithInternal(ctx), orgID, "form_asset", id, map[string]any{
				"fileId": file.ID,
			})
			if err != nil {
				_ = store.Delete(ctx, orgID, file.ID)
				return nil, err
			}
			return updated, nil
		case !errors.Is(putErr, pstorage.ErrNotConfigured):
			_ = models.Delete(engine.WithInternal(ctx), orgID, "form_asset", id)
			return nil, putErr
		}
	}
	// Fallback for deployments without a configured S3 backend (and legacy data).
	return models.Update(engine.WithInternal(ctx), orgID, "form_asset", id, map[string]any{
		"content": base64.StdEncoding.EncodeToString(raw),
	})
}

func assetDTOFromRecord(rec engine.Record, urlPrefix string) assetDTO {
	id := recString(rec, "id")
	return assetDTO{
		ID:       id,
		URL:      urlPrefix + id,
		FileName: recString(rec, "fileName"),
		MimeType: recString(rec, "mimeType"),
		Size:     int(recInt64(rec, "size")),
	}
}

// rewritePublicAssetURLs turns staff-uploaded media URLs
// (/api/forms/assets/<id>) into token-scoped public URLs so customers without
// a staff session can load question/choice images embedded in the definition.
func rewritePublicAssetURLs(v any, token string) any {
	prefix := "/api/forms/public/" + token + "/assets/"
	switch x := v.(type) {
	case string:
		return strings.ReplaceAll(x, "/api/forms/assets/", prefix)
	case map[string]any:
		out := make(map[string]any, len(x))
		for k, val := range x {
			out[k] = rewritePublicAssetURLs(val, token)
		}
		return out
	case []any:
		out := make([]any, len(x))
		for i, val := range x {
			out[i] = rewritePublicAssetURLs(val, token)
		}
		return out
	}
	return v
}

func writeAssetHeaders(w http.ResponseWriter, rec engine.Record, size int64) {
	disposition := mime.FormatMediaType("inline", map[string]string{"filename": recString(rec, "fileName")})
	if disposition == "" {
		disposition = "inline"
	}
	w.Header().Set("Content-Type", recString(rec, "mimeType"))
	w.Header().Set("Content-Length", strconv.FormatInt(size, 10))
	w.Header().Set("Content-Disposition", disposition)
	w.Header().Set("X-Content-Type-Options", "nosniff")
	w.Header().Set("Cache-Control", "private, max-age=86400")
}

func serveFormAsset(w http.ResponseWriter, r *http.Request, store pstorage.Service, rec engine.Record) {
	if store != nil {
		if fileID := strings.TrimSpace(recString(rec, "fileId")); fileID != "" {
			file, body, err := store.Open(r.Context(), recString(rec, "orgId"), fileID)
			if err == nil {
				defer body.Close()
				writeAssetHeaders(w, rec, file.Size)
				w.WriteHeader(http.StatusOK)
				_, _ = io.Copy(w, body)
				return
			}
			if !errors.Is(err, pstorage.ErrNotConfigured) && !errors.Is(err, pstorage.ErrNotFound) {
				writeError(w, http.StatusInternalServerError, "could not load asset: "+err.Error())
				return
			}
		}
	}
	raw, err := base64.StdEncoding.DecodeString(recString(rec, "content"))
	if err != nil {
		writeError(w, http.StatusInternalServerError, "stored asset is corrupt")
		return
	}
	writeAssetHeaders(w, rec, int64(len(raw)))
	w.WriteHeader(http.StatusOK)
	_, _ = w.Write(raw)
}

// staffAssetHandlers serve designer media uploads for signed-in staff.
type staffAssetHandlers struct {
	models *engine.ModelRegistry
	store  pstorage.Service
}

func (h *staffAssetHandlers) upload(w http.ResponseWriter, r *http.Request) {
	principal, ok := auth.PrincipalFrom(r.Context())
	if !ok || principal == nil {
		writeError(w, http.StatusUnauthorized, "authentication required")
		return
	}
	payload, mimeType, raw, err := decodeImageUpload(w, r)
	if err != nil {
		writeError(w, http.StatusBadRequest, err.Error())
		return
	}
	formID := strings.TrimSpace(payload.FormID)
	if formID != "" {
		if _, err := h.models.Get(engine.WithInternal(r.Context()), principal.OrgID, "question_form", formID); err != nil {
			formID = ""
		}
	}
	rec, err := createFormAsset(r.Context(), h.models, h.store, principal.OrgID, principal.UserID, formID, payload.FileName, mimeType, raw)
	if err != nil {
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	writeJSON(w, http.StatusOK, assetDTOFromRecord(rec, "/api/forms/assets/"))
}

func (h *staffAssetHandlers) serve(w http.ResponseWriter, r *http.Request) {
	principal, ok := auth.PrincipalFrom(r.Context())
	if !ok || principal == nil {
		writeError(w, http.StatusUnauthorized, "authentication required")
		return
	}
	rec, err := h.models.GetByID(engine.WithInternal(r.Context()), "form_asset", chi.URLParam(r, "id"))
	if err != nil || recString(rec, "orgId") != principal.OrgID {
		writeError(w, http.StatusNotFound, "asset not found")
		return
	}
	serveFormAsset(w, r, h.store, rec)
}

// uploadAsset stores an image uploaded by a customer on a public form link.
func (h *publicHandlers) uploadAsset(w http.ResponseWriter, r *http.Request) {
	token := chi.URLParam(r, "token")
	formRec, _, err := h.loadForm(r.Context(), token)
	if err != nil {
		writeError(w, http.StatusNotFound, "form link not found")
		return
	}
	if formExpired(formRec) {
		writeError(w, http.StatusGone, "this form link has expired")
		return
	}
	payload, mimeType, raw, err := decodeImageUpload(w, r)
	if err != nil {
		writeError(w, http.StatusBadRequest, err.Error())
		return
	}
	rec, err := createFormAsset(r.Context(), h.models, h.store, recString(formRec, "orgId"), "", recString(formRec, "id"), payload.FileName, mimeType, raw)
	if err != nil {
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	writeJSON(w, http.StatusOK, assetDTOFromRecord(rec, "/api/forms/public/"+token+"/assets/"))
}

// serveAsset streams an uploaded image to a customer holding the form token.
func (h *publicHandlers) serveAsset(w http.ResponseWriter, r *http.Request) {
	formRec, _, err := h.loadForm(r.Context(), chi.URLParam(r, "token"))
	if err != nil {
		writeError(w, http.StatusNotFound, "asset not found")
		return
	}
	rec, err := h.models.GetByID(engine.WithInternal(r.Context()), "form_asset", chi.URLParam(r, "assetId"))
	if err != nil || recString(rec, "orgId") != recString(formRec, "orgId") {
		writeError(w, http.StatusNotFound, "asset not found")
		return
	}
	if fid := recString(rec, "formId"); fid != "" && fid != recString(formRec, "id") {
		writeError(w, http.StatusNotFound, "asset not found")
		return
	}
	serveFormAsset(w, r, h.store, rec)
}

// validateFileAnswers rejects file-question answers that do not point at
// uploads made through this form's public upload endpoint.
func (h *publicHandlers) validateFileAnswers(
	ctx context.Context,
	questions []formQuestion,
	clean map[string]any,
	token, orgID, formID string,
) []string {
	var errs []string
	prefix := "/api/forms/public/" + token + "/assets/"
	for _, q := range questions {
		if q.Type != "file" {
			continue
		}
		items := fileItems(clean[q.Key])
		if len(items) > maxFilesPerQuestion {
			errs = append(errs, fmt.Sprintf("%s: too many files (max %d)", q.Key, maxFilesPerQuestion))
			continue
		}
		for _, item := range items {
			content := recString(engine.Record(item), "content")
			if !strings.HasPrefix(content, prefix) {
				errs = append(errs, fmt.Sprintf("%s: invalid uploaded file", q.Key))
				continue
			}
			assetID := strings.TrimPrefix(content, prefix)
			if assetID == "" || strings.Contains(assetID, "/") {
				errs = append(errs, fmt.Sprintf("%s: invalid uploaded file", q.Key))
				continue
			}
			rec, err := h.models.GetByID(engine.WithInternal(ctx), "form_asset", assetID)
			if err != nil || recString(rec, "orgId") != orgID || recString(rec, "formId") != formID {
				errs = append(errs, fmt.Sprintf("%s: uploaded file not found", q.Key))
			}
		}
	}
	return errs
}
