package workflow

import (
	"fmt"
	"strings"

	"kaizengo/internal/domain/appspec"
)

// RecordLink points at one business row (inbox / notification deep links).
type RecordLink struct {
	App, Model, ID, Label string
}

// RunContext holds durable pointers for a run: starting subjects (batch-capable) and
// other records produced or updated while the run advances.
func RunContext(subjects []RecordLink, records map[string]RecordLink) map[string]any {
	rec := map[string]any{}
	for k, v := range records {
		rec[k] = v.Map()
	}
	out := map[string]any{"records": rec}
	if len(subjects) > 0 {
		subs := make([]any, len(subjects))
		for i, s := range subjects {
			subs[i] = s.Map()
		}
		out["subjects"] = subs
	}
	return out
}

func (r RecordLink) Map() map[string]string {
	if strings.TrimSpace(r.ID) == "" {
		return nil
	}
	m := map[string]string{"id": strings.TrimSpace(r.ID)}
	if a := strings.TrimSpace(r.App); a != "" {
		m["app"] = a
	}
	if mod := strings.TrimSpace(r.Model); mod != "" {
		m["model"] = mod
	}
	if lab := CleanLinkLabel(r.Label); lab != "" {
		m["label"] = lab
	}
	return m
}

func recordLinkFromMap(v any) (RecordLink, bool) {
	m, ok := v.(map[string]any)
	if !ok {
		return RecordLink{}, false
	}
	id := strings.TrimSpace(fmt.Sprint(m["id"]))
	if id == "" || id == "<nil>" {
		return RecordLink{}, false
	}
	return RecordLink{
		App:   strings.TrimSpace(fmt.Sprint(m["app"])),
		Model: strings.TrimSpace(fmt.Sprint(m["model"])),
		ID:    id,
		Label: CleanLinkLabel(fmt.Sprint(m["label"])),
	}, true
}

// initialRunContext seeds subjects from the trigger payload and workflow record spec.
func initialRunContext(app string, rec appspec.WorkflowRecordSpec, input map[string]any) map[string]any {
	model := strings.TrimSpace(rec.Model)
	var subjects []RecordLink
	if raw, ok := input["ids"]; ok {
		fallback := LabelFromFields(input)
		for _, item := range flattenIDs(raw) {
			if model == "" {
				subjects = append(subjects, RecordLink{App: app, ID: item, Label: fallback})
			} else {
				subjects = append(subjects, RecordLink{App: app, Model: model, ID: item, Label: fallback})
			}
		}
	}
	if len(subjects) == 0 {
		if id := strings.TrimSpace(fmt.Sprint(input["id"])); id != "" && id != "<nil>" {
			fallback := LabelFromFields(input)
			if model == "" {
				subjects = append(subjects, RecordLink{App: app, ID: id, Label: fallback})
			} else {
				subjects = append(subjects, RecordLink{App: app, Model: model, ID: id, Label: fallback})
			}
		}
	}
	records := map[string]RecordLink{}
	if model != "" {
		for _, s := range subjects {
			key := app + "." + model
			records[key] = s
		}
	}
	return RunContext(subjects, records)
}

func flattenIDs(raw any) []string {
	switch v := raw.(type) {
	case []any:
		var out []string
		for _, item := range v {
			out = append(out, flattenIDs(item)...)
		}
		return out
	case []string:
		var out []string
		for _, id := range v {
			if s := strings.TrimSpace(id); s != "" {
				out = append(out, s)
			}
		}
		return out
	default:
		if s := strings.TrimSpace(fmt.Sprint(v)); s != "" && s != "<nil>" {
			return []string{s}
		}
	}
	return nil
}

func primaryRecordID(ctx map[string]any, input map[string]any) string {
	for _, link := range contextSubjects(ctx) {
		if link.ID != "" {
			return link.ID
		}
	}
	if id := strings.TrimSpace(fmt.Sprint(input["id"])); id != "" && id != "<nil>" {
		return id
	}
	return ""
}

func contextSubjects(ctx map[string]any) []RecordLink {
	if ctx == nil {
		return nil
	}
	raw, ok := ctx["subjects"].([]any)
	if !ok {
		return nil
	}
	var out []RecordLink
	for _, item := range raw {
		if link, ok := recordLinkFromMap(item); ok {
			out = append(out, link)
		}
	}
	return out
}

// ContextLinks returns deduplicated business-record pointers stored on a run.
func ContextLinks(ctx map[string]any) []RecordLink {
	return contextLinks(ctx)
}

// LinksForRun returns context links, falling back to the workflow record spec and run input.
func LinksForRun(run Run) []RecordLink {
	links := ContextLinks(run.Context)
	if len(links) == 0 {
		model := strings.TrimSpace(run.Definition.Record.Model)
		id := primaryRecordID(run.Context, run.Input)
		if model != "" && id != "" {
			links = []RecordLink{{App: run.App, Model: model, ID: id}}
		}
	}
	if len(links) == 0 {
		return nil
	}
	out := make([]RecordLink, len(links))
	recordModel := strings.TrimSpace(run.Definition.Record.Model)
	fallback := LabelFromFields(run.Input)
	for i, link := range links {
		out[i] = link
		if out[i].App == "" {
			out[i].App = run.App
		}
		if out[i].Model == "" && recordModel != "" {
			out[i].Model = recordModel
		}
		out[i].Label = CleanLinkLabel(out[i].Label)
		if out[i].Label == "" {
			out[i].Label = fallback
		}
		if out[i].Label == "" {
			out[i].Label = out[i].ID
		}
	}
	return out
}

func contextLinks(ctx map[string]any) []RecordLink {
	if ctx == nil {
		return nil
	}
	seen := map[string]struct{}{}
	var out []RecordLink
	add := func(link RecordLink) {
		if link.ID == "" {
			return
		}
		key := link.App + "." + link.Model + ":" + link.ID
		if _, ok := seen[key]; ok {
			return
		}
		seen[key] = struct{}{}
		out = append(out, link)
	}
	for _, s := range contextSubjects(ctx) {
		add(s)
	}
	rec, _ := ctx["records"].(map[string]any)
	for _, v := range rec {
		if link, ok := recordLinkFromMap(v); ok {
			add(link)
		}
	}
	return out
}

func mergeContextRecords(ctx map[string]any, key string, link RecordLink) map[string]any {
	if ctx == nil {
		ctx = map[string]any{}
	}
	if link.ID == "" {
		return ctx
	}
	rec, _ := ctx["records"].(map[string]any)
	if rec == nil {
		rec = map[string]any{}
		ctx["records"] = rec
	}
	rec[key] = link.Map()
	return ctx
}

func overlayMatchesSubjects(ctx map[string]any, input map[string]any, overlay map[string]any) bool {
	want := strings.TrimSpace(fmt.Sprint(overlay["id"]))
	if want == "" {
		for _, key := range []string{"requestId"} {
			want = strings.TrimSpace(fmt.Sprint(overlay[key]))
			if want != "" {
				break
			}
		}
	}
	if want == "" {
		return true
	}
	for _, s := range contextSubjects(ctx) {
		if s.ID == want {
			return true
		}
	}
	primary := strings.TrimSpace(fmt.Sprint(input["id"]))
	return primary == "" || primary == want
}