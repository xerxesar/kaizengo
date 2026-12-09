package home

import (
	"context"
	"encoding/json"
	"fmt"
	"strings"
	"time"

	"kaizengo/internal/runtime/engine"
	"kaizengo/internal/host/module"
	wf "kaizengo/internal/platform/workflow"
	"kaizengo/internal/domain/appspec"

	"github.com/graphql-go/graphql"
)

func registerInboxModels(host *module.Host, spec appspec.AppSpec) error {
	if err := engine.RegisterModel(host, spec, engine.RegisteredModel{
		Name:       "notification",
		ObjectType: inboxObject("CoreNotification", inboxNoteFields()),
		List: func(rc engine.RequestContext) ([]any, error) {
			notes, _, err := inboxRows(host, rc)
			if err != nil {
				return nil, err
			}
			out := make([]any, len(notes))
			for i, n := range notes {
				out[i] = noteRecord(host, rc, n)
			}
			return out, nil
		},
		Get: func(rc engine.RequestContext, id string) (any, error) {
			notes, _, err := inboxRows(host, rc)
			if err != nil {
				return nil, err
			}
			for _, n := range notes {
				if n.ID != id {
					continue
				}
				if !n.Read {
					if err := markInbox(host, rc, "notification", id); err != nil {
						return nil, err
					}
					n.Read = true
				}
				return noteRecord(host, rc, n), nil
			}
			return nil, fmt.Errorf("notification %s not found", id)
		},
	}); err != nil {
		return err
	}
	return engine.RegisterModel(host, spec, engine.RegisteredModel{
		Name:       "mail",
		ObjectType: inboxObject("CoreMail", inboxMailFields()),
		List: func(rc engine.RequestContext) ([]any, error) {
			_, mail, err := inboxRows(host, rc)
			if err != nil {
				return nil, err
			}
			out := make([]any, len(mail))
			for i, m := range mail {
				out[i] = mailRecord(m)
			}
			return out, nil
		},
		Get: func(rc engine.RequestContext, id string) (any, error) {
			_, mail, err := inboxRows(host, rc)
			if err != nil {
				return nil, err
			}
			for _, m := range mail {
				if m.ID != id {
					continue
				}
				if !m.Read {
					if err := markInbox(host, rc, "mail", id); err != nil {
						return nil, err
					}
					m.Read = true
				}
				return mailRecord(m), nil
			}
			return nil, fmt.Errorf("mail %s not found", id)
		},
	})
}

func inboxRows(host *module.Host, rc engine.RequestContext) ([]wf.Notification, []wf.Mail, error) {
	rt, err := wf.FromHost(host)
	if err != nil {
		return nil, nil, err
	}
	return rt.Inbox(rc.Context, rc.OrgID, rc.UserID)
}

func markInbox(host *module.Host, rc engine.RequestContext, kind, id string) error {
	rt, err := wf.FromHost(host)
	if err != nil {
		return err
	}
	return rt.MarkRead(rc.Context, rc.OrgID, rc.UserID, kind, id)
}

func noteRecord(host *module.Host, rc engine.RequestContext, n wf.Notification) engine.Record {
	status := n.Status
	if status == "" {
		status = wf.NoteStatusFor(n.Kind, "")
	}
	links := n.Links
	if len(links) > 0 {
		links = enrichWorkflowLinks(rc.Context, host, rc.OrgID, links)
	} else {
		links = linksFromRun(host, rc, n.RunID)
	}
	rec := engine.Record{
		"id": n.ID, "message": n.Message, "status": status, "kind": n.Kind, "audience": n.Audience,
		"stepKey": n.StepKey, "runId": n.RunID, "read": n.Read,
		"createdAt": n.CreatedAt.UTC().Format(time.RFC3339),
		"links": formatRecordLinks(links),
	}
	if len(links) > 0 {
		link := links[0]
		rec["contextApp"] = nullIfEmpty(link.App)
		rec["contextModel"] = nullIfEmpty(link.Model)
		rec["contextRecordId"] = nullIfEmpty(link.ID)
	}
	return rec
}

func linksFromRun(host *module.Host, rc engine.RequestContext, runID string) []wf.RecordLink {
	runID = strings.TrimSpace(runID)
	if runID == "" {
		return nil
	}
	rt, err := wf.FromHost(host)
	if err != nil {
		return nil
	}
	run, _, err := rt.Run(rc.Context, runID)
	if err != nil {
		return nil
	}
	return enrichWorkflowLinks(rc.Context, host, rc.OrgID, wf.LinksForRun(run))
}

func enrichWorkflowLinks(ctx context.Context, host *module.Host, orgID string, links []wf.RecordLink) []wf.RecordLink {
	if host == nil || len(links) == 0 {
		return links
	}
	out := make([]wf.RecordLink, len(links))
	for i, link := range links {
		out[i] = link
		out[i].Label = wf.CleanLinkLabel(link.Label)
		if out[i].Label != "" {
			continue
		}
		app := strings.TrimSpace(link.App)
		model := strings.TrimSpace(link.Model)
		id := strings.TrimSpace(link.ID)
		if app == "" || model == "" || id == "" {
			out[i].Label = link.DisplayLabel()
			continue
		}
		reg, err := engine.ModelsFromHost(host, app)
		if err != nil {
			out[i].Label = link.DisplayLabel()
			continue
		}
		rec, err := reg.Get(ctx, orgID, model, id)
		if err != nil {
			out[i].Label = link.DisplayLabel()
			continue
		}
		out[i].Label = engine.RecordDisplayLabel(rec)
		if out[i].Label == "" {
			out[i].Label = link.DisplayLabel()
		}
	}
	return out
}

func nullIfEmpty(s string) any {
	if strings.TrimSpace(s) == "" {
		return nil
	}
	return strings.TrimSpace(s)
}

func formatRecordLinks(links []wf.RecordLink) string {
	if len(links) == 0 {
		return ""
	}
	var out []map[string]string
	for _, link := range links {
		m := link.Map()
		if m != nil {
			out = append(out, m)
		}
	}
	if len(out) == 0 {
		return ""
	}
	raw, err := json.Marshal(out)
	if err != nil {
		return ""
	}
	return string(raw)
}

func mailRecord(m wf.Mail) engine.Record {
	return engine.Record{
		"id": m.ID, "subject": m.Subject, "body": m.Body, "runId": m.RunID, "read": m.Read,
		"createdAt": m.CreatedAt.UTC().Format(time.RFC3339),
	}
}

func inboxNoteFields() map[string]graphql.Output {
	return map[string]graphql.Output{
		"id": graphql.NewNonNull(graphql.ID), "message": graphql.String, "status": graphql.String,
		"kind": graphql.String,
		"audience": graphql.String, "stepKey": graphql.String, "runId": graphql.String,
		"createdAt": graphql.String, "read": graphql.Boolean,
		"links": graphql.String, "contextApp": graphql.String, "contextModel": graphql.String,
		"contextRecordId": graphql.String,
	}
}

func inboxMailFields() map[string]graphql.Output {
	return map[string]graphql.Output{
		"id": graphql.NewNonNull(graphql.ID), "subject": graphql.String, "body": graphql.String,
		"runId": graphql.String, "createdAt": graphql.String, "read": graphql.Boolean,
	}
}

func inboxObject(name string, fields map[string]graphql.Output) *graphql.Object {
	gqlFields := graphql.Fields{}
	for key, typ := range fields {
		fieldKey := key
		gqlFields[fieldKey] = &graphql.Field{
			Type: typ,
			Resolve: func(p graphql.ResolveParams) (any, error) {
				switch src := p.Source.(type) {
				case engine.Record:
					return src[fieldKey], nil
				case map[string]any:
					return src[fieldKey], nil
				default:
					return nil, fmt.Errorf("unexpected inbox source %T", p.Source)
				}
			},
		}
	}
	return graphql.NewObject(graphql.ObjectConfig{Name: name, Fields: gqlFields})
}
