package automation

import (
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

func init() {
	engine.RegisterCommandHandler("automation", "dismissRun", handleDismissRun)
}

func handleDismissRun(ctx engine.HandlerCtx, args map[string]any) (any, error) {
	id := strings.TrimSpace(fmt.Sprint(args["id"]))
	if id == "" || id == "<nil>" {
		return nil, fmt.Errorf("id is required")
	}
	rt, err := wf.FromHost(ctx.Host)
	if err != nil {
		return nil, err
	}
	if _, err := rt.Dismiss(ctx.Context, ctx.OrgID, id); err != nil {
		return nil, err
	}
	run, steps, err := rt.Run(ctx.Context, id)
	if err != nil {
		return nil, err
	}
	notes, err := rt.Notifications(ctx.Context, ctx.OrgID)
	if err != nil {
		return nil, err
	}
	return runDetailRecord(run, steps, notes, false), nil
}

func registerRunModels(host *module.Host, spec appspec.AppSpec) error {
	return engine.RegisterModel(host, spec, engine.RegisteredModel{
		Name:       "run",
		ObjectType: runRecordType(),
		List: func(rc engine.RequestContext) ([]any, error) {
			rt, err := wf.FromHost(host)
			if err != nil {
				return nil, err
			}
			runs, err := rt.Runs(rc.Context, rc.OrgID)
			if err != nil {
				return nil, err
			}
			out := make([]any, len(runs))
			for i, run := range runs {
				out[i] = runListRecord(run)
			}
			return out, nil
		},
		Get: func(rc engine.RequestContext, id string) (any, error) {
			rt, err := wf.FromHost(host)
			if err != nil {
				return nil, err
			}
			run, steps, err := rt.Run(rc.Context, id)
			if err != nil {
				return nil, err
			}
			if rc.OrgID != "" && run.OrgID != rc.OrgID {
				return nil, fmt.Errorf("record not found: run/%s", id)
			}
			notes, err := rt.Notifications(rc.Context, rc.OrgID)
			if err != nil {
				return nil, err
			}
			canApprove := rt.CanApprove(rc.Context, rc.UserID, run, steps)
			return runDetailRecord(run, steps, notes, canApprove), nil
		},
	})
}

func runListRecord(run wf.Run) engine.Record {
	return engine.Record{
		"id":                 run.ID,
		"app":                run.App,
		"workflow":           run.Workflow,
		"definitionRevision": run.DefinitionRevision,
		"status":             run.Status,
		"error":              nullIfEmpty(run.Error),
		"createdAt":          run.CreatedAt.UTC().Format(time.RFC3339),
		"contextLinks":       formatContextLinks(wf.LinksForRun(run)),
	}
}

func runDetailRecord(run wf.Run, steps []wf.Step, notes []wf.Notification, canApprove bool) engine.Record {
	rec := runListRecord(run)
	rec["stepsSummary"] = formatSteps(steps)
	rec["notificationsSummary"] = formatRunNotifications(notes, run.ID)
	rec["contextLinks"] = formatContextLinks(wf.LinksForRun(run))
	rec["canApprove"] = canApprove
	rec["waitingSignal"] = waitingSignal(steps)
	return rec
}

func formatContextLinks(links []wf.RecordLink) string {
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

func waitingSignal([]wf.Step) string {
	return ""
}

func formatSteps(steps []wf.Step) string {
	var b strings.Builder
	for i, st := range steps {
		if i > 0 {
			b.WriteByte('\n')
		}
		fmt.Fprintf(&b, "%s (%s): %s", st.Key, st.Spec.Kind(), st.Status)
		if strings.TrimSpace(st.Error) != "" {
			fmt.Fprintf(&b, " — %s", st.Error)
		}
	}
	return strings.TrimSpace(b.String())
}

func formatRunNotifications(notes []wf.Notification, runID string) string {
	var lines []string
	for _, n := range notes {
		if n.RunID != runID {
			continue
		}
		head := n.Kind
		if strings.TrimSpace(n.StepKey) != "" {
			head += " · " + n.StepKey
		}
		lines = append(lines, fmt.Sprintf("%s: %s", head, n.Message))
	}
	return strings.Join(lines, "\n")
}

func nullIfEmpty(s string) any {
	if strings.TrimSpace(s) == "" {
		return nil
	}
	return s
}

func runRecordType() *graphql.Object {
	return recordObject("WorkflowRunRecord", map[string]graphql.Output{
		"id":                   graphql.NewNonNull(graphql.ID),
		"app":                  graphql.NewNonNull(graphql.String),
		"workflow":             graphql.NewNonNull(graphql.String),
		"definitionRevision":   graphql.Int,
		"status":               graphql.NewNonNull(graphql.String),
		"error":                graphql.String,
		"createdAt":            graphql.String,
		"stepsSummary":         graphql.String,
		"notificationsSummary": graphql.String,
		"canApprove":           graphql.Boolean,
		"waitingSignal":        graphql.String,
		"contextLinks":         graphql.String,
	})
}

func recordObject(name string, fields map[string]graphql.Output) *graphql.Object {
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
					return nil, fmt.Errorf("unexpected record source %T", p.Source)
				}
			},
		}
	}
	return graphql.NewObject(graphql.ObjectConfig{Name: name, Fields: gqlFields})
}