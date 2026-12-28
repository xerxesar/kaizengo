package forms

import (
	"crypto/rand"
	"encoding/hex"
	"fmt"
	"time"

	"kaizengo/internal/runtime/engine"
)

const defaultShareExpiryDays = 30

// newShareToken returns a 256-bit random token used as the form's public
// link capability (stored on the question_form row; rotating it in
// shareQuestionForm immediately invalidates the previous link). Every
// visitor opening the link submits their own response against the form.
func newShareToken() (string, error) {
	buf := make([]byte, 32)
	if _, err := rand.Read(buf); err != nil {
		return "", fmt.Errorf("generate share token: %w", err)
	}
	return hex.EncodeToString(buf), nil
}

// shareQuestionForm (staff command) mints or rotates the public link token
// for a question form and sets its expiry. Existing responses are untouched.
func shareQuestionForm(c engine.HandlerCtx, args map[string]any) (any, error) {
	id, _ := args["id"].(string)
	if id == "" {
		return nil, fmt.Errorf("shareQuestionForm: id is required")
	}

	if _, err := c.Models.Get(c.Context, c.OrgID, "question_form", id); err != nil {
		return nil, err
	}

	token, err := newShareToken()
	if err != nil {
		return nil, err
	}

	fields := map[string]any{
		"shareToken":     token,
		"shareExpiresAt": time.Now().UTC().Add(defaultShareExpiryDays * 24 * time.Hour).Format(time.RFC3339),
	}
	if _, err := c.Models.Update(engine.WithInternalWrite(c.Context), c.OrgID, "question_form", id, fields); err != nil {
		return nil, err
	}
	return c.Models.Get(c.Context, c.OrgID, "question_form", id)
}
