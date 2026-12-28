package forms

import (
	"encoding/json"
	"fmt"
	"sort"
	"strconv"
	"strings"

	"kaizengo/internal/runtime/engine"
)

// --- SurveyJS definition parsing ---
//
// A form definition is one JSON document on question_form.definition:
// pages -> elements (questions) -> choices[]. Choices may carry `effects`
// (calculation add/subtract/reset) and `imageLink` for imagepicker. Answer
// sanitizing, summaries and calculations all walk this document.

// formQuestion is the flat server-side view of a SurveyJS question.
type formQuestion struct {
	Key          string
	Label        string
	Type         string // choice_single | choice_multi | text | number | file
	Required     bool
	OptionLabels map[string]string // choice value -> display text
	Choices      []formChoice
}

// formChoice carries a choice value and the calculation effects applied when
// that choice is selected (see calc.go).
type formChoice struct {
	Value   string
	Effects []choiceEffect
}

// definitionValue normalizes the stored definition (JSON text or object)
// into a plain JSON value for API responses.
func definitionValue(raw any) any {
	switch v := raw.(type) {
	case nil:
		return map[string]any{}
	case map[string]any:
		return v
	case []byte:
		var out any
		if err := json.Unmarshal(v, &out); err == nil {
			return out
		}
	case string:
		var out any
		if err := json.Unmarshal([]byte(v), &out); err == nil {
			return out
		}
	}
	return map[string]any{}
}

// localizableString reads a SurveyJS localizable string (plain string or
// {default, <locale>} object).
func localizableString(v any) string {
	switch s := v.(type) {
	case string:
		return s
	case map[string]any:
		if def, ok := s["default"].(string); ok && def != "" {
			return def
		}
		keys := make([]string, 0, len(s))
		for k := range s {
			keys = append(keys, k)
		}
		sort.Strings(keys)
		for _, k := range keys {
			if val, ok := s[k].(string); ok && val != "" {
				return val
			}
		}
	}
	return ""
}

func choiceValueString(v any) (string, bool) {
	switch c := v.(type) {
	case string:
		return c, c != ""
	case float64:
		return strconv.FormatInt(int64(c), 10), true
	case json.Number:
		return c.String(), c.String() != ""
	case bool:
		return strconv.FormatBool(c), true
	}
	return "", false
}

// questionKind maps a SurveyJS question type onto the internal answer kinds.
// Legacy/custom aliases (`single`, `multi`, ...) are normalized as well so
// forms imported or authored with short type names validate correctly.
func questionKind(surveyType, inputType string, multiSelect bool) string {
	switch strings.ToLower(strings.TrimSpace(surveyType)) {
	case "radiogroup", "dropdown", "single", "singlechoice", "single_choice", "radio":
		return "choice_single"
	case "checkbox", "ranking", "multi", "multichoice", "multi_choice", "multiple", "checkboxes":
		return "choice_multi"
	case "imagepicker":
		if multiSelect {
			return "choice_multi"
		}
		return "choice_single"
	case "boolean", "bool":
		return "bool"
	case "rating", "slider":
		return "number"
	case "file":
		return "file"
	case "text":
		if strings.ToLower(strings.TrimSpace(inputType)) == "number" {
			return "number"
		}
	}
	return "text"
}

// parseDefinition walks a SurveyJS definition (pages -> elements, recursing
// into panel elements) into flat form questions.
func parseDefinition(raw any) ([]formQuestion, error) {
	root, ok := definitionValue(raw).(map[string]any)
	if !ok {
		return nil, fmt.Errorf("form definition is not a JSON object")
	}

	out := []formQuestion{}
	var walk func(elements []any) error
	walk = func(elements []any) error {
		for _, item := range elements {
			el, ok := item.(map[string]any)
			if !ok {
				continue
			}
			if nested, ok := el["elements"].([]any); ok {
				if err := walk(nested); err != nil {
					return err
				}
			}
			name, _ := el["name"].(string)
			if strings.TrimSpace(name) == "" {
				continue
			}
			surveyType, _ := el["type"].(string)
			inputType, _ := el["inputType"].(string)
			multiSelect := recBool(engine.Record(el), "multiSelect")

			q := formQuestion{
				Key:          name,
				Label:        localizableString(el["title"]),
				Type:         questionKind(surveyType, inputType, multiSelect),
				Required:     recBool(engine.Record(el), "isRequired"),
				OptionLabels: map[string]string{},
			}
			if q.Label == "" {
				q.Label = name
			}
			if rawChoices, ok := el["choices"].([]any); ok {
				for _, rawChoice := range rawChoices {
					choice, ok := rawChoice.(map[string]any)
					if !ok {
						continue
					}
					value, ok := choiceValueString(choice["value"])
					if !ok {
						continue
					}
					label := localizableString(choice["text"])
					if label == "" {
						label = value
					}
					q.OptionLabels[value] = label

					fc := formChoice{Value: value}
					if rawEffects, ok := choice["effects"].([]any); ok {
						for _, rawEffect := range rawEffects {
							effectMap, ok := rawEffect.(map[string]any)
							if !ok {
								continue
							}
							effectRec := engine.Record(effectMap)
							calculation := strings.TrimSpace(recString(effectRec, "calculation"))
							operation := strings.ToLower(strings.TrimSpace(recString(effectRec, "operation")))
							if calculation == "" || operation == "" {
								continue
							}
							fc.Effects = append(fc.Effects, choiceEffect{
								Calculation: calculation,
								Operation:   operation,
								Value:       toFloat64(effectMap["value"]),
							})
						}
					}
					q.Choices = append(q.Choices, fc)
				}
			}
			out = append(out, q)
		}
		return nil
	}

	pages, _ := root["pages"].([]any)
	for _, rawPage := range pages {
		page, ok := rawPage.(map[string]any)
		if !ok {
			continue
		}
		elements, _ := page["elements"].([]any)
		if err := walk(elements); err != nil {
			return out, err
		}
	}
	return out, nil
}

// sanitizeAnswers keeps only known questions, normalizes values per type,
// and reports unknown choice values. Unknown keys are dropped.
func sanitizeAnswers(questions []formQuestion, in map[string]any) (map[string]any, []string) {
	out := map[string]any{}
	var errs []string

	for _, q := range questions {
		raw, present := in[q.Key]
		if !present || raw == nil {
			continue
		}

		switch q.Type {
		case "choice_single":
			v, ok := raw.(string)
			if !ok {
				// SurveyJS may store numeric choice values as numbers.
				s, isValue := choiceValueString(raw)
				if !isValue {
					errs = append(errs, fmt.Sprintf("%s: expected a single choice", q.Key))
					continue
				}
				v = s
			}
			if v == "" {
				continue
			}
			if _, known := q.OptionLabels[v]; !known {
				errs = append(errs, fmt.Sprintf("%s: unknown option %q", q.Key, v))
				continue
			}
			out[q.Key] = v
		case "choice_multi":
			seen := map[string]bool{}
			values := []string{}
			for _, rawValue := range stringListOrValues(raw) {
				if seen[rawValue] {
					continue
				}
				seen[rawValue] = true
				if _, known := q.OptionLabels[rawValue]; !known {
					errs = append(errs, fmt.Sprintf("%s: unknown option %q", q.Key, rawValue))
					continue
				}
				values = append(values, rawValue)
			}
			if len(values) > 0 {
				out[q.Key] = values
			}
		case "number":
			out[q.Key] = toInt64(raw)
		case "bool":
			if b, ok := raw.(bool); ok {
				out[q.Key] = b
			} else {
				errs = append(errs, fmt.Sprintf("%s: expected true/false", q.Key))
			}
		case "file":
			items := []any{}
			for _, item := range fileItems(raw) {
				content := recString(engine.Record(item), "content")
				if content == "" {
					continue
				}
				name := recString(engine.Record(item), "name")
				if len(name) > 255 {
					name = name[:255]
				}
				items = append(items, map[string]any{
					"name":    name,
					"type":    recString(engine.Record(item), "type"),
					"content": content,
				})
			}
			if len(items) > 0 {
				out[q.Key] = items
			}
		default: // text-like (SurveyJS text/comment)
			if s, ok := raw.(string); ok {
				if s = strings.TrimSpace(s); s != "" {
					out[q.Key] = s
				}
			} else {
				errs = append(errs, fmt.Sprintf("%s: expected text", q.Key))
			}
		}
	}
	return out, errs
}

// stringListOrValues is stringList plus numeric choice values.
func stringListOrValues(v any) []string {
	switch a := v.(type) {
	case []any:
		out := []string{}
		for _, item := range a {
			if s, ok := choiceValueString(item); ok {
				out = append(out, s)
			}
		}
		return out
	}
	return stringList(v)
}

// fileItems normalizes a file-question answer into metadata maps
// ({name, type, content}). Accepts SurveyJS value objects, plain URL strings,
// single objects and arrays.
func fileItems(raw any) []map[string]any {
	out := []map[string]any{}
	add := func(v any) {
		switch item := v.(type) {
		case map[string]any:
			content := strings.TrimSpace(recString(engine.Record(item), "content"))
			if content == "" {
				return
			}
			out = append(out, map[string]any{
				"name":    strings.TrimSpace(recString(engine.Record(item), "name")),
				"type":    strings.TrimSpace(recString(engine.Record(item), "type")),
				"content": content,
			})
		case string:
			content := strings.TrimSpace(item)
			if content != "" {
				out = append(out, map[string]any{"name": "", "type": "", "content": content})
			}
		}
	}
	switch v := raw.(type) {
	case nil:
	case []any:
		for _, item := range v {
			add(item)
		}
	case []map[string]any:
		for _, item := range v {
			add(item)
		}
	case []string:
		for _, item := range v {
			add(item)
		}
	default:
		add(v)
	}
	return out
}

func fileContents(raw any) []string {
	out := []string{}
	for _, item := range fileItems(raw) {
		if content := recString(engine.Record(item), "content"); content != "" {
			out = append(out, content)
		}
	}
	return out
}

func fileNames(raw any) []string {
	out := []string{}
	for _, item := range fileItems(raw) {
		name := recString(engine.Record(item), "name")
		if name == "" {
			content := recString(engine.Record(item), "content")
			if idx := strings.LastIndex(content, "/"); idx >= 0 {
				name = content[idx+1:]
			} else {
				name = content
			}
		}
		if name != "" {
			out = append(out, name)
		}
	}
	return out
}

// missingRequired lists required questions without a (non-empty) answer.
func missingRequired(questions []formQuestion, answers map[string]any) []string {
	var out []string
	for _, q := range questions {
		if !q.Required {
			continue
		}
		switch v := answers[q.Key].(type) {
		case nil:
			out = append(out, q.Key)
		case string:
			if strings.TrimSpace(v) == "" {
				out = append(out, q.Key)
			}
		case []string:
			if len(v) == 0 {
				out = append(out, q.Key)
			}
		case []any:
			if len(v) == 0 {
				out = append(out, q.Key)
			}
		case []map[string]any:
			if len(v) == 0 {
				out = append(out, q.Key)
			}
		}
	}
	return out
}
