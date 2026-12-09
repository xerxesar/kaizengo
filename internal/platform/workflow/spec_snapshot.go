package workflow

import (
	"context"
	"encoding/json"

	"kaizengo/internal/domain/appspec"
	"kaizengo/internal/runtime/engine"
)

// cloneWorkflowSpec returns a deep copy so a run keeps its definition even if the mounted app spec changes.
func cloneWorkflowSpec(w appspec.WorkflowSpec) (appspec.WorkflowSpec, error) {
	raw, err := json.Marshal(w)
	if err != nil {
		return appspec.WorkflowSpec{}, err
	}
	var out appspec.WorkflowSpec
	if err := json.Unmarshal(raw, &out); err != nil {
		return appspec.WorkflowSpec{}, err
	}
	return out, nil
}

func (rt *Runtime) domainRevision(ctx context.Context, app string) int64 {
	if rt.host == nil {
		return 0
	}
	doms, err := engine.DomainsFromHost(rt.host)
	if err != nil {
		return 0
	}
	info, err := doms.Get(ctx, app)
	if err != nil || info == nil {
		return 0
	}
	return info.Revision
}