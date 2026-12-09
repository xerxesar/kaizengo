package shell

import (
	"fmt"
	"strings"
)

func cmdWorkflow(s *session, args []string) (string, any, error) {
	if len(args) == 0 {
		return "", nil, fmt.Errorf("usage: workflow runs | show <id> | notifications | approve <runId> <approved|rejected> | dismiss <runId>")
	}
	switch args[0] {
	case "runs":
		data, err := s.ex.Exec(s.ctx, `query { automationRuns { id app workflow status error } }`, nil)
		if err != nil {
			return "", nil, err
		}
		return formatValue(data["automationRuns"], nil), data["automationRuns"], nil
	case "show":
		if len(args) < 2 {
			return "", nil, fmt.Errorf("usage: workflow show <id>")
		}
		data, err := s.ex.Exec(s.ctx, `query ($id: ID!) {
			automationRun(id: $id) { id app workflow status error stepsSummary waitingSignal canApprove }
		}`, map[string]any{"id": args[1]})
		if err != nil {
			return "", nil, err
		}
		return formatValue(data["automationRun"], nil), data["automationRun"], nil
	case "notifications":
		data, err := s.ex.Exec(s.ctx, `query { workflowNotifications { id runId stepKey kind audience message } }`, nil)
		if err != nil {
			return "", nil, err
		}
		return formatValue(data["workflowNotifications"], nil), data["workflowNotifications"], nil
	case "dismiss":
		if len(args) < 2 {
			return "", nil, fmt.Errorf("usage: workflow dismiss <runId>")
		}
		data, err := s.ex.Exec(s.ctx, `mutation ($id: ID!) {
			automationDismissRun(id: $id) { id status error }
		}`, map[string]any{"id": args[1]})
		if err != nil {
			return "", nil, err
		}
		return formatValue(data["automationDismissRun"], nil), data["automationDismissRun"], nil
	case "approve":
		if len(args) < 3 {
			return "", nil, fmt.Errorf("usage: workflow approve <runId> <approved|rejected>")
		}
		decision := strings.ToLower(args[2])
		data, err := s.ex.Exec(s.ctx, `mutation ($runId: ID!, $decision: String!) {
			workflowApprove(runId: $runId, decision: $decision) { id status error }
		}`, map[string]any{"runId": args[1], "decision": decision})
		if err != nil {
			return "", nil, err
		}
		return formatValue(data["workflowApprove"], nil), data["workflowApprove"], nil
	default:
		return "", nil, fmt.Errorf("unknown workflow command %q", args[0])
	}
}
