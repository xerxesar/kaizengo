package automation

import (
	"fmt"
	"strings"
	"time"

	"kaizengo/internal/domain/appspec"
	"kaizengo/internal/host/module"
	"kaizengo/internal/platform/job"
	"kaizengo/internal/runtime/engine"

	"github.com/graphql-go/graphql"
)

func init() {
	engine.RegisterCommandHandler("automation", "dismissJobRun", handleDismissJobRun)
}

func handleDismissJobRun(ctx engine.HandlerCtx, args map[string]any) (any, error) {
	id := strings.TrimSpace(fmt.Sprint(args["id"]))
	if id == "" || id == "<nil>" {
		return nil, fmt.Errorf("id is required")
	}
	rt, err := job.FromHost(ctx.Host)
	if err != nil {
		return nil, err
	}
	run, err := rt.DismissRun(ctx.Context, ctx.OrgID, id)
	if err != nil {
		return nil, err
	}
	return jobRunRecord(run), nil
}

func registerJobModels(host *module.Host, spec appspec.AppSpec) error {
	return engine.RegisterModel(host, spec, engine.RegisteredModel{
		Name:       "job_run",
		ObjectType: jobRunRecordType(),
		List: func(rc engine.RequestContext) ([]any, error) {
			rt, err := job.FromHost(host)
			if err != nil {
				return nil, err
			}
			runs, err := rt.Runs(rc.Context, rc.OrgID)
			if err != nil {
				return nil, err
			}
			out := make([]any, len(runs))
			for i, run := range runs {
				out[i] = jobRunRecord(run)
			}
			return out, nil
		},
		Get: func(rc engine.RequestContext, id string) (any, error) {
			rt, err := job.FromHost(host)
			if err != nil {
				return nil, err
			}
			run, err := rt.Run(rc.Context, id)
			if err != nil {
				return nil, err
			}
			if rc.OrgID != "" && run.OrgID != rc.OrgID {
				return nil, fmt.Errorf("record not found: job_run/%s", id)
			}
			return jobRunRecord(run), nil
		},
	})
}

func jobRunRecord(run job.Run) engine.Record {
	var scheduled any
	if !run.ScheduledFor.IsZero() {
		scheduled = run.ScheduledFor.UTC().Format(time.RFC3339)
	}
	return engine.Record{
		"id":           run.ID,
		"app":          run.App,
		"job":          run.Job,
		"status":       run.Status,
		"error":        nullIfEmpty(run.Error),
		"scheduledFor": scheduled,
		"manual":       run.Manual,
		"createdAt":    run.CreatedAt.UTC().Format(time.RFC3339),
	}
}

func jobRunRecordType() *graphql.Object {
	return recordObject("WorkflowJobRunRecord", map[string]graphql.Output{
		"id":           graphql.NewNonNull(graphql.ID),
		"app":          graphql.NewNonNull(graphql.String),
		"job":          graphql.NewNonNull(graphql.String),
		"status":       graphql.NewNonNull(graphql.String),
		"error":        graphql.String,
		"scheduledFor": graphql.String,
		"manual":       graphql.Boolean,
		"createdAt":    graphql.String,
	})
}
