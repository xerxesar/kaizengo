package core

import (
	"fmt"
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
				out[i] = noteRecord(n)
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
				return noteRecord(n), nil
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

func noteRecord(n wf.Notification) engine.Record {
	return engine.Record{
		"id": n.ID, "message": n.Message, "kind": n.Kind, "audience": n.Audience,
		"stepKey": n.StepKey, "runId": n.RunID, "read": n.Read,
		"createdAt": n.CreatedAt.UTC().Format(time.RFC3339),
	}
}

func mailRecord(m wf.Mail) engine.Record {
	return engine.Record{
		"id": m.ID, "subject": m.Subject, "body": m.Body, "runId": m.RunID, "read": m.Read,
		"createdAt": m.CreatedAt.UTC().Format(time.RFC3339),
	}
}

func inboxNoteFields() map[string]graphql.Output {
	return map[string]graphql.Output{
		"id": graphql.NewNonNull(graphql.ID), "message": graphql.String, "kind": graphql.String,
		"audience": graphql.String, "stepKey": graphql.String, "runId": graphql.String,
		"createdAt": graphql.String, "read": graphql.Boolean,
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
