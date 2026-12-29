package forms

import (
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"strings"
	"time"

	pstorage "kaizengo/internal/platform/storage"
	"kaizengo/internal/runtime/engine"

	"github.com/go-chi/chi/v5"
)

// publicHandlers serves the customer wizard API. These routes are registered
// outside the session-protected /graphql group (see module.go Mount): the
// question form's share token is the only credential. Every visitor opening
// the form link gets their own response row (created on first save, resumed
// afterwards via the returned responseId); all reads/writes are scoped to
// the form's org.
type publicHandlers struct {
	models *engine.ModelRegistry
	store  pstorage.Service
}

func writeJSON(w http.ResponseWriter, status int, payload any) {
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(status)
	_ = json.NewEncoder(w).Encode(payload)
}

func writeError(w http.ResponseWriter, status int, msg string) {
	writeJSON(w, status, map[string]any{"error": msg})
}

// loadForm resolves a question form by share token and parses its definition.
func (h *publicHandlers) loadForm(ctx context.Context, token string) (engine.Record, []formQuestion, error) {
	if h.models == nil {
		return nil, nil, fmt.Errorf("forms models unavailable")
	}
	if strings.TrimSpace(token) == "" {
		return nil, nil, fmt.Errorf("missing token")
	}

	ic := engine.WithInternal(ctx)
	formRec, err := h.models.FindBy(ic, "question_form", "shareToken", token)
	if err != nil {
		return nil, nil, err
	}
	questions, err := parseDefinition(formRec["definition"])
	if err != nil {
		return nil, nil, err
	}
	return formRec, questions, nil
}

// loadResponseForForm resumes an existing response when it belongs to this
// form. A stale or foreign responseId simply starts a fresh response.
func (h *publicHandlers) loadResponseForForm(ctx context.Context, formRec engine.Record, responseID string) (engine.Record, bool) {
	if strings.TrimSpace(responseID) == "" {
		return nil, false
	}
	resp, err := h.models.GetByID(engine.WithInternal(ctx), "response", responseID)
	if err != nil {
		return nil, false
	}
	if recString(resp, "formId") != recString(formRec, "id") {
		return nil, false
	}
	return resp, true
}

func formExpired(formRec engine.Record) bool {
	exp, ok := recTime(formRec, "shareExpiresAt")
	if !ok {
		return false
	}
	return time.Now().UTC().After(exp)
}

// responseWritable rejects edits to finalized responses.
func responseWritable(resp engine.Record) (int, string) {
	status := recString(resp, "status")
	if status == "approved" || status == "rejected" {
		return http.StatusConflict, "response is " + status + " and read-only"
	}
	return 0, ""
}

func responseDTO(resp engine.Record, questions []formQuestion, calcs []calculationSpec) map[string]any {
	answers := answersMap(resp["answers"])
	total, values, _ := evaluateFormCalculations(questions, calcs, answers)
	out := map[string]any{
		"id":              recString(resp, "id"),
		"title":           recString(resp, "title"),
		"status":          recString(resp, "status"),
		"total":           total,
		"calculations":    values,
		"answers":         answers,
		"customerCompany": recString(resp, "customerCompany"),
		"customerName":    recString(resp, "customerName"),
		"customerPhone":   recString(resp, "customerPhone"),
		"customerEmail":   recString(resp, "customerEmail"),
		"customerNote":    recString(resp, "customerNote"),
	}
	if at, ok := recTime(resp, "approvedAt"); ok {
		out["approvedAt"] = at.Format(time.RFC3339)
	}
	return out
}

func (h *publicHandlers) get(w http.ResponseWriter, r *http.Request) {
	token := chi.URLParam(r, "token")
	formRec, questions, err := h.loadForm(r.Context(), token)
	if err != nil {
		writeError(w, http.StatusNotFound, "form link not found")
		return
	}
	calcs := parseCalculations(formRec["definition"])

	var response any
	if resp, ok := h.loadResponseForForm(r.Context(), formRec, r.URL.Query().Get("responseId")); ok {
		response = responseDTO(resp, questions, calcs)
	}

	writeJSON(w, http.StatusOK, map[string]any{
		"form": map[string]any{
			"id":          recString(formRec, "id"),
			"title":       recString(formRec, "title"),
			"description": recString(formRec, "description"),
			"currency":    recString(formRec, "currency"),
			"definition":  rewritePublicAssetURLs(definitionValue(formRec["definition"]), token),
		},
		"response": response,
		"expired":  formExpired(formRec),
	})
}

type answersPayload struct {
	Answers    map[string]any `json:"answers"`
	ResponseID string         `json:"responseId"`
}

func (h *publicHandlers) decodeAnswers(w http.ResponseWriter, r *http.Request) (answersPayload, error) {
	defer r.Body.Close()
	r.Body = http.MaxBytesReader(w, r.Body, 1<<20)
	var payload answersPayload
	if err := json.NewDecoder(r.Body).Decode(&payload); err != nil {
		return payload, fmt.Errorf("invalid JSON body: %w", err)
	}
	if payload.Answers == nil {
		payload.Answers = map[string]any{}
	}
	return payload, nil
}

// derivedTitle labels a public response from the form and any customer
// identity answers, e.g. "Website proposal — Acme".
func derivedTitle(formRec engine.Record, clean map[string]any) string {
	title := recString(formRec, "title")
	for _, key := range []string{"customerCompany", "customerName"} {
		if s, ok := clean[key].(string); ok && s != "" {
			return title + " — " + s
		}
	}
	return title
}

// saveAnswers stores draft selections: it resumes the visitor's response
// when responseId matches this form, otherwise it creates the response.
// The total is always recomputed server-side (client totals are untrusted).
func (h *publicHandlers) saveAnswers(w http.ResponseWriter, r *http.Request) {
	formRec, questions, err := h.loadForm(r.Context(), chi.URLParam(r, "token"))
	if err != nil {
		writeError(w, http.StatusNotFound, "form link not found")
		return
	}
	if formExpired(formRec) {
		writeError(w, http.StatusGone, "this form link has expired")
		return
	}

	payload, err := h.decodeAnswers(w, r)
	if err != nil {
		writeError(w, http.StatusBadRequest, err.Error())
		return
	}

	clean, errs := sanitizeAnswers(questions, payload.Answers)
	if len(errs) > 0 {
		writeJSON(w, http.StatusUnprocessableEntity, map[string]any{"error": strings.Join(errs, "; "), "errors": errs})
		return
	}
	if fileErrs := h.validateFileAnswers(r.Context(), questions, clean, chi.URLParam(r, "token"), recString(formRec, "orgId"), recString(formRec, "id")); len(fileErrs) > 0 {
		writeJSON(w, http.StatusUnprocessableEntity, map[string]any{"error": strings.Join(fileErrs, "; "), "errors": fileErrs})
		return
	}

	calcs := parseCalculations(formRec["definition"])
	total, values, calcErrs := evaluateFormCalculations(questions, calcs, clean)
	ctx := engine.WithInternal(r.Context())

	resp, existing := h.loadResponseForForm(ctx, formRec, payload.ResponseID)
	if existing {
		if code, msg := responseWritable(resp); code != 0 {
			writeError(w, code, msg)
			return
		}
		status := recString(resp, "status")
		if status == "draft" || status == "sent" {
			status = "answered"
		}
		if _, err := h.models.Update(ctx, recString(formRec, "orgId"), "response", recString(resp, "id"), map[string]any{
			"answers":      clean,
			"total":        total,
			"calculations": values,
			"status":       status,
			"title":        derivedTitle(formRec, clean),
		}); err != nil {
			writeError(w, http.StatusInternalServerError, err.Error())
			return
		}
		writeJSON(w, http.StatusOK, calculationResponse(map[string]any{
			"ok": true, "total": total, "status": status, "responseId": recString(resp, "id"),
		}, values, calcErrs))
		return
	}

	created, err := h.models.Create(ctx, recString(formRec, "orgId"), "", "response", map[string]any{
		"formId":       recString(formRec, "id"),
		"title":        derivedTitle(formRec, clean),
		"status":       "answered",
		"answers":      clean,
		"total":        total,
		"calculations": values,
	})
	if err != nil {
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	writeJSON(w, http.StatusOK, calculationResponse(map[string]any{
		"ok": true, "total": total, "status": "answered", "responseId": recString(created, "id"),
	}, values, calcErrs))
}

func calculationResponse(payload map[string]any, values map[string]float64, errs []string) map[string]any {
	payload["calculations"] = values
	if len(errs) > 0 {
		payload["calculationErrors"] = errs
	}
	return payload
}

// approve freezes the visitor's response: required questions are validated
// server-side, the total is recomputed, customer columns are copied from the
// matching text questions (customerCompany/customerName/customerPhone/
// customerEmail/customerNote), and further edits are rejected.
func (h *publicHandlers) approve(w http.ResponseWriter, r *http.Request) {
	formRec, questions, err := h.loadForm(r.Context(), chi.URLParam(r, "token"))
	if err != nil {
		writeError(w, http.StatusNotFound, "form link not found")
		return
	}
	if formExpired(formRec) {
		writeError(w, http.StatusGone, "this form link has expired")
		return
	}

	payload, err := h.decodeAnswers(w, r)
	if err != nil {
		writeError(w, http.StatusBadRequest, err.Error())
		return
	}

	clean, errs := sanitizeAnswers(questions, payload.Answers)
	if len(errs) > 0 {
		writeJSON(w, http.StatusUnprocessableEntity, map[string]any{"error": strings.Join(errs, "; "), "errors": errs})
		return
	}
	if fileErrs := h.validateFileAnswers(r.Context(), questions, clean, chi.URLParam(r, "token"), recString(formRec, "orgId"), recString(formRec, "id")); len(fileErrs) > 0 {
		writeJSON(w, http.StatusUnprocessableEntity, map[string]any{"error": strings.Join(fileErrs, "; "), "errors": fileErrs})
		return
	}
	if missing := missingRequired(questions, clean); len(missing) > 0 {
		writeJSON(w, http.StatusUnprocessableEntity, map[string]any{
			"error":   "missing required questions: " + strings.Join(missing, ", "),
			"errors":  missing,
			"missing": missing,
		})
		return
	}

	ctx := engine.WithInternal(r.Context())
	resp, existing := h.loadResponseForForm(ctx, formRec, payload.ResponseID)
	if existing {
		if code, msg := responseWritable(resp); code != 0 {
			writeError(w, code, msg)
			return
		}
	}

	calcs := parseCalculations(formRec["definition"])
	total, values, calcErrs := evaluateFormCalculations(questions, calcs, clean)
	approvedAt := time.Now().UTC()
	update := map[string]any{
		"answers":      clean,
		"total":        total,
		"calculations": values,
		"status":       "approved",
		"approvedAt":   approvedAt.Format(time.RFC3339),
		"title":        derivedTitle(formRec, clean),
	}
	for _, key := range []string{"customerCompany", "customerName", "customerPhone", "customerEmail", "customerNote"} {
		if s, ok := clean[key].(string); ok && s != "" {
			update[key] = s
		}
	}

	responseID := ""
	if existing {
		responseID = recString(resp, "id")
		if _, err := h.models.Update(ctx, recString(formRec, "orgId"), "response", responseID, update); err != nil {
			writeError(w, http.StatusInternalServerError, err.Error())
			return
		}
	} else {
		update["formId"] = recString(formRec, "id")
		created, err := h.models.Create(ctx, recString(formRec, "orgId"), "", "response", update)
		if err != nil {
			writeError(w, http.StatusInternalServerError, err.Error())
			return
		}
		responseID = recString(created, "id")
	}

	writeJSON(w, http.StatusOK, calculationResponse(map[string]any{
		"ok":         true,
		"total":      total,
		"status":     "approved",
		"approvedAt": approvedAt.Format(time.RFC3339),
		"responseId": responseID,
	}, values, calcErrs))
}
