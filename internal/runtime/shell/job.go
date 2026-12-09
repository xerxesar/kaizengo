package shell

import "fmt"

func cmdJob(s *session, args []string) (string, any, error) {
	if len(args) == 0 {
		return "", nil, fmt.Errorf("usage: job runs | show <id> | run <app.name>")
	}
	switch args[0] {
	case "runs":
		data, err := s.ex.Exec(s.ctx, `query { automationJobRuns { id app job status error manual } }`, nil)
		if err != nil {
			return "", nil, err
		}
		return formatValue(data["automationJobRuns"], nil), data["automationJobRuns"], nil
	case "show":
		if len(args) < 2 {
			return "", nil, fmt.Errorf("usage: job show <id>")
		}
		data, err := s.ex.Exec(s.ctx, `query ($id: ID!) {
			automationJobRun(id: $id) { id app job status error manual scheduledFor createdAt }
		}`, map[string]any{"id": args[1]})
		if err != nil {
			return "", nil, err
		}
		return formatValue(data["automationJobRun"], nil), data["automationJobRun"], nil
	case "run":
		if len(args) < 2 {
			return "", nil, fmt.Errorf("usage: job run <app.name>")
		}
		app, name, ok := splitAppName(args[1])
		if !ok {
			return "", nil, fmt.Errorf("usage: job run <app.name>")
		}
		data, err := s.ex.Exec(s.ctx, `mutation ($app: String!, $name: String!) {
			jobRun(app: $app, name: $name) { id app job status error manual }
		}`, map[string]any{"app": app, "name": name})
		if err != nil {
			return "", nil, err
		}
		return formatValue(data["jobRun"], nil), data["jobRun"], nil
	default:
		return "", nil, fmt.Errorf("unknown job command %q", args[0])
	}
}

func splitAppName(ref string) (string, string, bool) {
	for i := 0; i < len(ref); i++ {
		if ref[i] == '.' && i > 0 && i < len(ref)-1 {
			return ref[:i], ref[i+1:], true
		}
	}
	return "", "", false
}
