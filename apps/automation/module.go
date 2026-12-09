package automation

import (
	"context"
	"strings"
	"time"

	"kaizengo/internal/domain/appspec"
	"kaizengo/internal/host/auth"
	"kaizengo/internal/host/module"
	"kaizengo/internal/platform/job"
	wf "kaizengo/internal/platform/workflow"
	"kaizengo/internal/runtime/engine"

	"github.com/graphql-go/graphql"
)

func init() {
	module.Register(engine.New(engine.Options{
		AppName: "automation",
		Version: "0.2.0",
		Setup: func(host *module.Host, _ *engine.EventsSetup) error {
			registerAPI(host)
			spec, err := appspec.LoadApp("automation")
			if err != nil {
				return err
			}
			if err := registerRunModels(host, spec); err != nil {
				return err
			}
			return registerJobModels(host, spec)
		},
	}))
}

func registerAPI(host *module.Host) {
	stepType := graphql.NewObject(graphql.ObjectConfig{
		Name: "WorkflowStep",
		Fields: graphql.Fields{
			"id":     mapField("id", graphql.NewNonNull(graphql.ID)),
			"key":    mapField("key", graphql.NewNonNull(graphql.String)),
			"type":   mapField("type", graphql.NewNonNull(graphql.String)),
			"status": mapField("status", graphql.NewNonNull(graphql.String)),
			"error":  mapField("error", graphql.String),
		},
	})
	recordLinkType := graphql.NewObject(graphql.ObjectConfig{
		Name: "WorkflowRecordLink",
		Fields: graphql.Fields{
			"app":   &graphql.Field{Type: graphql.String},
			"model": &graphql.Field{Type: graphql.String},
			"id":    &graphql.Field{Type: graphql.NewNonNull(graphql.ID)},
			"label": &graphql.Field{Type: graphql.String},
		},
	})
	runType := graphql.NewObject(graphql.ObjectConfig{
		Name: "WorkflowRun",
		Fields: graphql.Fields{
			"id":         mapField("id", graphql.NewNonNull(graphql.ID)),
			"app":        mapField("app", graphql.NewNonNull(graphql.String)),
			"workflow":         mapField("workflow", graphql.NewNonNull(graphql.String)),
			"definitionRevision": mapField("definitionRevision", graphql.Int),
			"status":             mapField("status", graphql.NewNonNull(graphql.String)),
			"error":      mapField("error", graphql.String),
			"canApprove": mapField("canApprove", graphql.Boolean),
			"steps": &graphql.Field{
				Type: graphql.NewList(graphql.NewNonNull(stepType)),
				Resolve: func(p graphql.ResolveParams) (any, error) {
					m, _ := p.Source.(map[string]any)
					return m["steps"], nil
				},
			},
			"contextLinks": &graphql.Field{
				Type: graphql.NewList(graphql.NewNonNull(recordLinkType)),
				Resolve: func(p graphql.ResolveParams) (any, error) {
					m, _ := p.Source.(map[string]any)
					return m["contextLinks"], nil
				},
			},
		},
	})
	noteType := graphql.NewObject(graphql.ObjectConfig{
		Name: "WorkflowNotification",
		Fields: graphql.Fields{
			"id":        mapField("id", graphql.NewNonNull(graphql.ID)),
			"runId":     mapField("runId", graphql.NewNonNull(graphql.ID)),
			"stepKey":   mapField("stepKey", graphql.String),
			"kind":      mapField("kind", graphql.NewNonNull(graphql.String)),
			"status":    mapField("status", graphql.NewNonNull(graphql.String)),
			"audience":  mapField("audience", graphql.String),
			"userId":    mapField("userId", graphql.String),
			"message":   mapField("message", graphql.NewNonNull(graphql.String)),
			"read":      mapField("read", graphql.NewNonNull(graphql.Boolean)),
			"createdAt": mapField("createdAt", graphql.String),
			"links": &graphql.Field{
				Type: graphql.NewList(graphql.NewNonNull(recordLinkType)),
				Resolve: func(p graphql.ResolveParams) (any, error) {
					m, _ := p.Source.(map[string]any)
					return m["links"], nil
				},
			},
		},
	})
	mailType := graphql.NewObject(graphql.ObjectConfig{
		Name: "WorkflowMail",
		Fields: graphql.Fields{
			"id":        mapField("id", graphql.NewNonNull(graphql.ID)),
			"runId":     mapField("runId", graphql.String),
			"subject":   mapField("subject", graphql.NewNonNull(graphql.String)),
			"body":      mapField("body", graphql.NewNonNull(graphql.String)),
			"read":      mapField("read", graphql.NewNonNull(graphql.Boolean)),
			"createdAt": mapField("createdAt", graphql.String),
		},
	})
	inboxType := graphql.NewObject(graphql.ObjectConfig{
		Name: "WorkflowInbox",
		Fields: graphql.Fields{
			"notifications": &graphql.Field{
				Type: graphql.NewNonNull(graphql.NewList(graphql.NewNonNull(noteType))),
				Resolve: func(p graphql.ResolveParams) (any, error) {
					m, _ := p.Source.(map[string]any)
					return m["notifications"], nil
				},
			},
			"mail": &graphql.Field{
				Type: graphql.NewNonNull(graphql.NewList(graphql.NewNonNull(mailType))),
				Resolve: func(p graphql.ResolveParams) (any, error) {
					m, _ := p.Source.(map[string]any)
					return m["mail"], nil
				},
			},
		},
	})

	// automationRuns / automationRun come from app.yaml CQRS (virtual run model).
	host.GQL.RegisterQuery("workflowNotifications", &graphql.Field{
		Type: graphql.NewNonNull(graphql.NewList(graphql.NewNonNull(noteType))),
		Resolve: func(p graphql.ResolveParams) (any, error) {
			rt, pr, err := runtimeFor(p.Context, host)
			if err != nil {
				return nil, err
			}
			notes, err := rt.Notifications(p.Context, pr.OrgID)
			if err != nil {
				return nil, err
			}
			out := make([]any, len(notes))
			for i, n := range notes {
				out[i] = noteMap(n, notificationLinks(p.Context, rt, n))
			}
			return out, nil
		},
	})
	host.GQL.RegisterMutation("workflowApprove", &graphql.Field{
		Type: graphql.NewNonNull(runType),
		Args: graphql.FieldConfigArgument{
			"runId":    &graphql.ArgumentConfig{Type: graphql.NewNonNull(graphql.ID)},
			"decision": &graphql.ArgumentConfig{Type: graphql.NewNonNull(graphql.String)},
		},
		Resolve: func(p graphql.ResolveParams) (any, error) {
			rt, pr, err := runtimeFor(p.Context, host)
			if err != nil {
				return nil, err
			}
			runID, _ := p.Args["runId"].(string)
			decision, _ := p.Args["decision"].(string)
			run, err := rt.Approve(p.Context, pr.OrgID, pr.UserID, runID, decision)
			if err != nil {
				return nil, err
			}
			_ = rt.Tick(p.Context)
			updated, steps, err := rt.Run(p.Context, run.ID)
			if err != nil {
				return nil, err
			}
			return runMap(updated, steps, rt.CanApprove(p.Context, pr.UserID, updated, steps)), nil
		},
	})
	host.GQL.RegisterQuery("workflowInbox", &graphql.Field{
		Type: graphql.NewNonNull(inboxType),
		Resolve: func(p graphql.ResolveParams) (any, error) {
			rt, pr, err := runtimeFor(p.Context, host)
			if err != nil {
				return nil, err
			}
			notes, mail, err := rt.Inbox(p.Context, pr.OrgID, pr.UserID)
			if err != nil {
				return nil, err
			}
			nlist := make([]any, len(notes))
			for i, n := range notes {
				nlist[i] = noteMap(n, notificationLinks(p.Context, rt, n))
			}
			mlist := make([]any, len(mail))
			for i, m := range mail {
				mlist[i] = mailMap(m)
			}
			return map[string]any{"notifications": nlist, "mail": mlist}, nil
		},
	})
	host.GQL.RegisterMutation("workflowMarkRead", &graphql.Field{
		Type: graphql.NewNonNull(graphql.Boolean),
		Args: graphql.FieldConfigArgument{
			"kind": &graphql.ArgumentConfig{Type: graphql.NewNonNull(graphql.String)},
			"id":   &graphql.ArgumentConfig{Type: graphql.NewNonNull(graphql.ID)},
		},
		Resolve: func(p graphql.ResolveParams) (any, error) {
			rt, pr, err := runtimeFor(p.Context, host)
			if err != nil {
				return nil, err
			}
			kind, _ := p.Args["kind"].(string)
			id, _ := p.Args["id"].(string)
			if err := rt.MarkRead(p.Context, pr.OrgID, pr.UserID, kind, id); err != nil {
				return nil, err
			}
			return true, nil
		},
	})
	jobRunType := graphql.NewObject(graphql.ObjectConfig{
		Name: "JobRun",
		Fields: graphql.Fields{
			"id":        mapField("id", graphql.NewNonNull(graphql.ID)),
			"app":       mapField("app", graphql.NewNonNull(graphql.String)),
			"job":       mapField("job", graphql.NewNonNull(graphql.String)),
			"status":    mapField("status", graphql.NewNonNull(graphql.String)),
			"error":     mapField("error", graphql.String),
			"manual":    mapField("manual", graphql.Boolean),
			"createdAt": mapField("createdAt", graphql.String),
		},
	})
	host.GQL.RegisterMutation("jobRun", &graphql.Field{
		Type:        graphql.NewNonNull(jobRunType),
		Description: "Run a job now as the signed-in user. Does not move its schedule.",
		Args: graphql.FieldConfigArgument{
			"app":  &graphql.ArgumentConfig{Type: graphql.NewNonNull(graphql.String)},
			"name": &graphql.ArgumentConfig{Type: graphql.NewNonNull(graphql.String)},
		},
		Resolve: func(p graphql.ResolveParams) (any, error) {
			return resolveJobRun(p, host, true)
		},
	})
	host.GQL.RegisterMutation("jobEnqueue", &graphql.Field{
		Type:        graphql.NewNonNull(jobRunType),
		Description: "Enqueue a background run as the signed-in user. Does not move a schedule.",
		Args: graphql.FieldConfigArgument{
			"app":  &graphql.ArgumentConfig{Type: graphql.NewNonNull(graphql.String)},
			"name": &graphql.ArgumentConfig{Type: graphql.NewNonNull(graphql.String)},
		},
		Resolve: func(p graphql.ResolveParams) (any, error) {
			return resolveJobRun(p, host, false)
		},
	})

	host.GQL.RegisterMutation("workflowMarkAllRead", &graphql.Field{
		Type: graphql.NewNonNull(graphql.Boolean),
		Args: graphql.FieldConfigArgument{
			"kind": &graphql.ArgumentConfig{Type: graphql.NewNonNull(graphql.String)},
		},
		Resolve: func(p graphql.ResolveParams) (any, error) {
			rt, pr, err := runtimeFor(p.Context, host)
			if err != nil {
				return nil, err
			}
			kind, _ := p.Args["kind"].(string)
			if err := rt.MarkAllRead(p.Context, pr.OrgID, pr.UserID, kind); err != nil {
				return nil, err
			}
			return true, nil
		},
	})
}

func resolveJobRun(p graphql.ResolveParams, host *module.Host, manual bool) (any, error) {
	pr, err := auth.MustPrincipal(p.Context)
	if err != nil {
		return nil, err
	}
	rt, err := job.FromHost(host)
	if err != nil {
		return nil, err
	}
	appName, _ := p.Args["app"].(string)
	name, _ := p.Args["name"].(string)
	var run job.Run
	if manual {
		run, err = rt.RunNow(p.Context, pr.OrgID, pr.UserID, appName, name)
	} else {
		run, err = rt.Enqueue(p.Context, pr.OrgID, pr.UserID, appName, name)
	}
	if err != nil {
		return nil, err
	}
	return map[string]any{
		"id": run.ID, "app": run.App, "job": run.Job, "status": run.Status,
		"error": run.Error, "manual": run.Manual,
		"createdAt": run.CreatedAt.UTC().Format(time.RFC3339),
	}, nil
}

func runtimeFor(ctx context.Context, host *module.Host) (*wf.Runtime, *auth.Principal, error) {
	pr, err := auth.MustPrincipal(ctx)
	if err != nil {
		return nil, nil, err
	}
	rt, err := wf.FromHost(host)
	if err != nil {
		return nil, nil, err
	}
	return rt, pr, nil
}

func runMap(run wf.Run, steps []wf.Step, canApprove bool) map[string]any {
	var list []any
	for _, st := range steps {
		list = append(list, map[string]any{
			"id": st.ID, "key": st.Key, "type": st.Spec.Kind(), "status": st.Status, "error": st.Error,
		})
	}
	var links []any
	for _, link := range wf.LinksForRun(run) {
		links = append(links, map[string]any{
			"app": link.App, "model": link.Model, "id": link.ID, "label": link.DisplayLabel(),
		})
	}
	return map[string]any{
		"id": run.ID, "app": run.App, "workflow": run.Workflow,
		"definitionRevision": run.DefinitionRevision,
		"status": run.Status, "error": run.Error, "canApprove": canApprove, "steps": list,
		"contextLinks": links,
	}
}

func notificationLinks(ctx context.Context, rt *wf.Runtime, n wf.Notification) []wf.RecordLink {
	if len(n.Links) > 0 {
		out := make([]wf.RecordLink, len(n.Links))
		for i, link := range n.Links {
			out[i] = link
			out[i].Label = wf.CleanLinkLabel(link.Label)
		}
		return out
	}
	runID := strings.TrimSpace(n.RunID)
	if runID == "" {
		return nil
	}
	run, _, err := rt.Run(ctx, runID)
	if err != nil {
		return nil
	}
	return wf.LinksForRun(run)
}

func noteMap(n wf.Notification, links []wf.RecordLink) map[string]any {
	status := n.Status
	if status == "" {
		status = wf.NoteStatusFor(n.Kind, "")
	}
	var gqlLinks []any
	for _, link := range links {
		gqlLinks = append(gqlLinks, map[string]any{
			"app": link.App, "model": link.Model, "id": link.ID, "label": link.DisplayLabel(),
		})
	}
	return map[string]any{
		"id": n.ID, "runId": n.RunID, "stepKey": n.StepKey, "userId": n.UserID,
		"kind": n.Kind, "status": status, "audience": n.Audience, "message": n.Message,
		"links": gqlLinks, "read": n.Read, "createdAt": n.CreatedAt.Format("2006-01-02T15:04:05Z07:00"),
	}
}

func mailMap(m wf.Mail) map[string]any {
	return map[string]any{
		"id": m.ID, "runId": m.RunID, "subject": m.Subject, "body": m.Body,
		"read": m.Read, "createdAt": m.CreatedAt.Format("2006-01-02T15:04:05Z07:00"),
	}
}

func mapField(name string, t graphql.Output) *graphql.Field {
	return &graphql.Field{
		Type: t,
		Resolve: func(p graphql.ResolveParams) (any, error) {
			m, _ := p.Source.(map[string]any)
			return m[name], nil
		},
	}
}
