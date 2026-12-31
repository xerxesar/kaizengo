package engine

import (
	"context"
	"fmt"
	"strings"

	"kaizengo/internal/domain/acl"
	"kaizengo/internal/domain/appspec"
	"kaizengo/internal/host/module"
	sdkgql "kaizengo/internal/runtime/gql"
)

func validateLifecycleTransition(
	model appspec.ModelSpec,
	command string,
	rec Record,
	fields map[string]any,
) error {
	field, transition, ok := model.LifecycleTransitionForCommand(command)
	if !ok {
		return nil
	}

	current := strings.TrimSpace(fmt.Sprint(rec[field.Name]))
	if !transition.AllowsFrom(current) {
		message := fmt.Sprintf("command %q is not allowed when %s is %q", command, field.Name, current)
		if field.Lifecycle != nil {
			allowed := make([]string, 0, 4)
			seen := map[string]bool{}
			for _, t := range field.Lifecycle.Transitions {
				cmd := strings.TrimSpace(t.Command)
				if t.System || cmd == "" || !t.AllowsFrom(current) {
					continue
				}
				label := cmd
				if len(t.To) > 0 {
					label += " -> " + strings.Join(t.To, "|")
				}
				if !seen[label] {
					seen[label] = true
					allowed = append(allowed, label)
				}
			}
			if len(allowed) > 0 {
				message += fmt.Sprintf("; from %q use: %s", current, strings.Join(allowed, ", "))
			} else {
				message += fmt.Sprintf("; no user command starts from %q (re-read the record state before retrying)", current)
			}
		}
		return fmt.Errorf("%s", message)
	}

	target := strings.TrimSpace(fmt.Sprint(fields[field.Name]))
	if target == "" {
		return fmt.Errorf("command %q must set %s (allowed: %s)", command, field.Name, strings.Join(transition.To, ", "))
	}

	if !transition.AllowsTo(target) {
		return fmt.Errorf(
			"command %q cannot move %s from %q to %q; allowed targets: %s",
			command, field.Name, current, target, strings.Join(transition.To, ", "),
		)
	}

	return nil
}

func validateEditableIn(model appspec.ModelSpec, rec Record, fields map[string]any) error {
	lifecycle, ok := model.LifecycleField()
	if !ok {
		return nil
	}

	state := strings.TrimSpace(fmt.Sprint(rec[lifecycle.Name]))
	for _, f := range model.Fields {
		if f.Name == lifecycle.Name || len(f.EditableIn) == 0 {
			continue
		}

		if _, touched := fields[f.Name]; !touched {
			continue
		}

		if !appspec.FieldEditableIn(f, state) {
			return fmt.Errorf(
				"field %q is not editable when %s is %q; editable in: %s",
				f.Name, lifecycle.Name, state, strings.Join(f.EditableIn, ", "),
			)
		}
	}

	return nil
}

func actionCanExecute(host *module.Host, ctx context.Context, orgID, resource string) (bool, error) {
	if resource == "" {
		return true, nil
	}

	authz, err := sdkgql.LookupAuthorizer(host, acl.ServiceName)
	if err != nil {
		return true, nil
	}

	d, err := authz.Can(ctx, acl.Check{
		OrgID:    orgID,
		Resource: resource,
		Action:   acl.ActExecute,
	})
	if err != nil {
		return false, err
	}

	return d.Allowed, nil
}

func (r *ModelRegistry) loadCommandRecord(ctx context.Context, orgID, model, id string) (Record, error) {
	svc, err := r.require(model)
	if err != nil {
		return nil, err
	}

	rec, err := svc.getRaw(ctx, id)
	if err != nil {
		return nil, err
	}

	if str(rec["orgId"]) != orgID || boolVal(rec["deleted"]) {
		return nil, errNotFound
	}

	if !svc.recordInPlacement(ctx, rec) {
		return nil, errNotFound
	}

	return rec, nil
}

// SetLifecycleStatus advances a record's lifecycle field for a trusted system
// writer such as a workflow. The destination must be covered by a declared
// transition; setting the current value is a no-op.
func (r *ModelRegistry) SetLifecycleStatus(ctx context.Context, orgID, model, id, field, value string) error {
	svc, err := r.require(model)
	if err != nil {
		return err
	}

	lifecycle, ok := svc.model.LifecycleField()
	if !ok {
		rec, err := r.loadCommandRecord(ctx, orgID, model, id)
		if err != nil {
			return err
		}
		current := strings.TrimSpace(fmt.Sprint(rec[field]))
		target := strings.TrimSpace(value)
		if current == target {
			return nil
		}
		if err := checkLifecycleGuards(LifecycleTransition{
			Context: ctx, Host: svc.host, OrgID: orgID,
			App: svc.spec.Name, Model: model, RecordID: id,
			Field: field, From: current, To: target, Record: rec, System: true,
		}); err != nil {
			return err
		}
		_, err = svc.Update(WithInternal(ctx), orgID, id, map[string]any{field: target})
		return err
	}

	if lifecycle.Name != field {
		return fmt.Errorf("model %q lifecycle field is %q, not %q", model, lifecycle.Name, field)
	}

	rec, err := r.loadCommandRecord(ctx, orgID, model, id)
	if err != nil {
		return err
	}

	current := strings.TrimSpace(fmt.Sprint(rec[field]))
	target := strings.TrimSpace(value)
	if current == target {
		return nil
	}

	if !lifecycle.AllowsTransition(current, target) {
		return fmt.Errorf(
			"model %q lifecycle: cannot move %s from %q to %q",
			model, field, current, target,
		)
	}

	if err := checkLifecycleGuards(LifecycleTransition{
		Context: ctx, Host: svc.host, OrgID: orgID,
		App: svc.spec.Name, Model: model, RecordID: id,
		Field: field, From: current, To: target, Record: rec, System: true,
	}); err != nil {
		return err
	}

	_, err = svc.Update(WithInternal(ctx), orgID, id, map[string]any{field: target})
	return err
}
