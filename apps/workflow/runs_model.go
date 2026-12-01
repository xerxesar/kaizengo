package workflow

import (
	"fmt"
	"strings"
	"time"

	"kaizengo/internal/runtime/engine"
	"kaizengo/internal/host/module"
	wf "kaizengo/internal/platform/workflow"
	"kaizengo/internal/domain/appspec"

	"github.com/graphql-go/graphql"
)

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
		"id":        run.ID,
		"app":       run.App,
		"workflow":  run.Workflow,
		"status":    run.Status,
		"error":     nullIfEmpty(run.Error),
		"createdAt": run.CreatedAt.UTC().Format(time.RFC3339),
	}
}

func runDetailRecord(run wf.Run, steps []wf.Step, notes []wf.Notification, canApprove bool) engine.Record {
	rec := runListRecord(run)
	rec["stepsSummary"] = formatSteps(steps)
	rec["notificationsSummary"] = formatRunNotifications(notes, run.ID)
	rec["canApprove"] = canApprove
	rec["waitingSignal"] = waitingSignal(steps)
	return rec
}

func waitingSignal(steps []wf.Step) string {
	for _, st := range steps {
		if st.Status == wf.StepWaiting {
			if sig := st.Spec.HoldSignal(); sig != "" {
				return sig
			}
			return "resume"
		}
	}
	return "resume"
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
		"status":               graphql.NewNonNull(graphql.String),
		"error":                graphql.String,
		"createdAt":            graphql.String,
		"stepsSummary":         graphql.String,
		"notificationsSummary": graphql.String,
		"canApprove":           graphql.Boolean,
		"waitingSignal":        graphql.String,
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