package forms

import (
	"fmt"
	"strings"

	"kaizengo/internal/runtime/engine"
)

// Public wizard route (see PublicViewHost in the SPA shell). The token is
// the form's capability; ?lang=fa matches the seeded Persian website form.
const publicLinkPrefix = "/app/pub/forms/PublicResponse/"

func init() {
	engine.RegisterModelHooks("forms", "question_form", engine.Hooks{
		BeforeCreate: ensureShareToken,
		Compute: map[string]func(engine.HookContext) (any, error){
			"shareLink": computeShareLink,
		},
	})
	engine.RegisterModelHooks("forms", "response", engine.Hooks{
		Compute: map[string]func(engine.HookContext) (any, error){
			"answersSummary": computeAnswersSummary,
		},
	})
}

// ensureShareToken mints the form link token at creation time. Without it
// every unshared form would store an empty token and collide on the unique
// constraint; shareQuestionForm still rotates the token on demand.
func ensureShareToken(hc engine.HookContext) error {
	if hookString(hc, "shareToken") != "" {
		return nil
	}
	token, err := newShareToken()
	if err != nil {
		return err
	}
	hc.Fields["shareToken"] = token
	return nil
}

// hookField prefers freshly submitted Fields (write path) over the stored
// Record (read path for stored computes restored from the row).
func hookField(hc engine.HookContext, key string) any {
	if v, ok := hc.Fields[key]; ok && v != nil {
		return v
	}
	return hc.Record[key]
}

func hookString(hc engine.HookContext, key string) string {
	if s, ok := hookField(hc, key).(string); ok {
		return s
	}
	return ""
}

// computeShareLink builds the customer-facing relative URL from the token.
func computeShareLink(hc engine.HookContext) (any, error) {
	token := hookString(hc, "shareToken")
	if token == "" {
		return "", nil
	}
	return publicLinkPrefix + token + "?lang=fa", nil
}

// computeAnswersSummary renders the customer's selections with option labels
// (e.g. "Site type: Corporate site · Features: CMS, Multilingual") so staff
// can review a submission from the list/form without opening raw JSON.
func computeAnswersSummary(hc engine.HookContext) (any, error) {
	if hc.Models == nil {
		return "", nil
	}

	formID := hookString(hc, "formId")
	answers := answersMap(hookField(hc, "answers"))
	if formID == "" || len(answers) == 0 {
		return "", nil
	}

	formRec, err := hc.Models.GetByID(engine.WithInternal(hc.Context), "question_form", formID)
	if err != nil {
		return "", nil
	}
	questions, err := parseDefinition(formRec["definition"])
	if err != nil {
		return "", nil
	}

	parts := []string{}
	for _, q := range questions {
		raw := answers[q.Key]
		if raw == nil {
			continue
		}

		text := ""
		switch q.Type {
		case "choice_single":
			if v, ok := choiceValueString(raw); ok {
				text = q.OptionLabels[v]
				if text == "" {
					text = v
				}
			}
		case "choice_multi":
			names := []string{}
			for _, v := range stringListOrValues(raw) {
				name := q.OptionLabels[v]
				if name == "" {
					name = v
				}
				names = append(names, name)
			}
			text = strings.Join(names, ", ")
		case "bool":
			if b, ok := raw.(bool); ok {
				text = fmt.Sprintf("%t", b)
			}
		default:
			if q.Type == "file" {
				text = strings.Join(fileNames(raw), ", ")
			} else if s, ok := raw.(string); ok {
				text = s
			}
		}

		if text != "" {
			parts = append(parts, q.Label+": "+text)
		}
	}
	return strings.Join(parts, " · "), nil
}
