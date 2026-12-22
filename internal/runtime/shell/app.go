package shell

import "fmt"

// cmdApp is app management (backed by the appman app's GraphQL operations).
// It must keep working when some other app is broken: appman's list reports
// each app's loadError instead of failing the whole platform.
func cmdApp(s *session, args []string) (string, any, error) {
	verb := "list"
	if len(args) > 0 {
		verb = args[0]
		args = args[1:]
	}
	switch verb {
	case "list":
		op, err := s.resolve("appman.apps")
		if err != nil {
			// Fall back to the raw field name used by the web UI.
			op, err = s.resolve("appmanApps")
			if err != nil {
				return "", nil, err
			}
		}
		inv := &invocation{values: map[string]any{}, fields: []string{"name", "status", "loaded", "installed", "installedVersion", "version", "upgrade", "loadError"}}
		doc, vars := inv.document(op)
		data, err := s.ex.Exec(s.ctx, doc, vars)
		if err != nil {
			return "", nil, err
		}
		v := data[op.Field]
		return formatValue(v, inv.columns(op)), v, nil
	case "install", "upgrade":
		if len(args) == 0 {
			return "", nil, fmt.Errorf("usage: app %s <name> [key=value …]", verb)
		}
		opName := "installApp"
		if verb == "upgrade" {
			opName = "upgradeApp"
		}
		op, err := s.resolve("appman." + opName)
		if err != nil {
			return "", nil, err
		}
		inv, err := parseInvocation(op, append([]string{"name=" + args[0]}, args[1:]...))
		if err != nil {
			return "", nil, err
		}
		doc, vars := inv.document(op)
		data, err := s.ex.Exec(s.ctx, doc, vars)
		if err != nil {
			return "", nil, err
		}
		v := data[op.Field]
		return formatValue(v, inv.columns(op)), v, nil
	default:
		return "", nil, fmt.Errorf("usage: app [list|install <name>|upgrade <name>] (got %q)", verb)
	}
}
