package appspec

import (
	"fmt"
	"strings"
)

// LifecycleSpec declares the allowed state transitions of one enum field.
// User transitions reference a partial-patch command; system transitions are
// written by trusted runtime paths such as workflows.
type LifecycleSpec struct {
	Transitions []TransitionSpec `yaml:"transitions,omitempty"`
}

// TransitionSpec is one allowed state change on a lifecycle field.
type TransitionSpec struct {
	ID      string   `yaml:"id,omitempty"`
	From    []string `yaml:"from"`
	To      []string `yaml:"to"`
	Command string   `yaml:"command,omitempty"`
	System  bool     `yaml:"system,omitempty"`
}

// Key returns the stable transition identifier (id, or command when id is omitted).
func (t TransitionSpec) Key() string {
	if id := strings.TrimSpace(t.ID); id != "" {
		return id
	}
	return strings.TrimSpace(t.Command)
}

// AllowsFrom reports whether the transition may start in state.
func (t TransitionSpec) AllowsFrom(state string) bool {
	return stringInSlice(t.From, state)
}

// AllowsTo reports whether the transition may end in state.
func (t TransitionSpec) AllowsTo(state string) bool {
	return stringInSlice(t.To, state)
}

// LifecycleField returns the model field declaring a lifecycle, if any.
func (m ModelSpec) LifecycleField() (FieldSpec, bool) {
	for _, f := range m.Fields {
		if f.Lifecycle != nil {
			return f, true
		}
	}
	return FieldSpec{}, false
}

// IsLifecycle reports whether the field drives a lifecycle state machine.
func (f FieldSpec) IsLifecycle() bool {
	return f.Lifecycle != nil
}

// TransitionForCommand returns the user transition bound to a patch command.
func (f FieldSpec) TransitionForCommand(command string) (TransitionSpec, bool) {
	if f.Lifecycle == nil {
		return TransitionSpec{}, false
	}
	want := strings.TrimSpace(command)

	for _, t := range f.Lifecycle.Transitions {
		if t.System {
			continue
		}

		if strings.TrimSpace(t.Command) == want && want != "" {
			return t, true
		}
	}

	return TransitionSpec{}, false
}

// AllowsTransition reports whether any declared transition moves from one state to another.
func (f FieldSpec) AllowsTransition(from, to string) bool {
	if f.Lifecycle == nil {
		return false
	}

	for _, t := range f.Lifecycle.Transitions {
		if t.AllowsFrom(from) && t.AllowsTo(to) {
			return true
		}
	}

	return false
}

// AllowsDestination reports whether any declared transition targets state.
func (f FieldSpec) AllowsDestination(state string) bool {
	if f.Lifecycle == nil {
		return false
	}

	for _, t := range f.Lifecycle.Transitions {
		if t.AllowsTo(state) {
			return true
		}
	}

	return false
}

// FieldEditableIn reports whether a field's editableIn list allows state.
// An empty editableIn list means the field has no state-based lock.
func FieldEditableIn(f FieldSpec, state string) bool {
	if len(f.EditableIn) == 0 {
		return true
	}

	return stringInSlice(f.EditableIn, state)
}

// LifecycleTransitionForModel returns the lifecycle field and the transition
// bound to command on model.
func (m ModelSpec) LifecycleTransitionForCommand(command string) (FieldSpec, TransitionSpec, bool) {
	f, ok := m.LifecycleField()
	if !ok {
		return FieldSpec{}, TransitionSpec{}, false
	}

	t, ok := f.TransitionForCommand(command)
	return f, t, ok
}

func stringInSlice(values []string, want string) bool {
	for _, value := range values {
		if strings.TrimSpace(value) == want {
			return true
		}
	}

	return false
}

func validateModelLifecycle(m ModelSpec) error {
	var lifecycle *FieldSpec
	for i := range m.Fields {
		f := &m.Fields[i]
		if f.Lifecycle == nil {
			continue
		}

		if lifecycle != nil {
			return fmt.Errorf("model %q declares lifecycle on both %q and %q", m.Name, lifecycle.Name, f.Name)
		}

		lifecycle = f
	}

	if lifecycle == nil {
		for _, f := range m.Fields {
			if len(f.EditableIn) > 0 {
				return fmt.Errorf("model %q field %q: editableIn requires a lifecycle field", m.Name, f.Name)
			}
		}

		return nil
	}

	if !lifecycle.IsEnum() || len(lifecycle.Values) == 0 {
		return fmt.Errorf("model %q field %q: lifecycle requires an enum with values", m.Name, lifecycle.Name)
	}

	if !lifecycle.Readonly {
		return fmt.Errorf("model %q field %q: lifecycle field must be readonly", m.Name, lifecycle.Name)
	}

	values := fieldValueSet(lifecycle.Values)
	ids := map[string]struct{}{}
	commands := map[string]struct{}{}

	for i, t := range lifecycle.Lifecycle.Transitions {
		loc := fmt.Sprintf("model %q field %q transition[%d]", m.Name, lifecycle.Name, i)
		key := t.Key()
		if key == "" {
			return fmt.Errorf("%s: id or command is required", loc)
		}

		if t.ID != "" && !fieldNameRe.MatchString(t.ID) {
			return fmt.Errorf("%s: invalid id %q", loc, t.ID)
		}

		if _, ok := ids[key]; ok {
			return fmt.Errorf("%s: duplicate id %q", loc, key)
		}

		ids[key] = struct{}{}

		if len(t.From) == 0 || len(t.To) == 0 {
			return fmt.Errorf("%s: from and to are required", loc)
		}

		if err := validateTransitionStates(loc, "from", t.From, values); err != nil {
			return err
		}

		if err := validateTransitionStates(loc, "to", t.To, values); err != nil {
			return err
		}

		command := strings.TrimSpace(t.Command)
		if t.System {
			if command != "" {
				return fmt.Errorf("%s: system transition must not declare command", loc)
			}

			continue
		}

		if command == "" {
			return fmt.Errorf("%s: command is required", loc)
		}

		if _, ok := commands[command]; ok {
			return fmt.Errorf("%s: duplicate command %q", loc, command)
		}

		commands[command] = struct{}{}
	}

	for _, f := range m.Fields {
		if len(f.EditableIn) == 0 {
			continue
		}

		if f.Name == lifecycle.Name {
			return fmt.Errorf("model %q field %q: lifecycle field is changed by transitions, not editableIn", m.Name, f.Name)
		}

		if f.Computed() {
			return fmt.Errorf("model %q field %q: computed field cannot declare editableIn", m.Name, f.Name)
		}

		for _, state := range f.EditableIn {
			if _, ok := values[state]; !ok {
				return fmt.Errorf("model %q field %q: editableIn has unknown state %q", m.Name, f.Name, state)
			}
		}
	}

	return nil
}

func validateTransitionStates(loc, side string, states []string, values map[string]struct{}) error {
	for _, state := range states {
		state = strings.TrimSpace(state)
		if state == "" {
			return fmt.Errorf("%s: %s contains an empty state", loc, side)
		}

		if _, ok := values[state]; !ok {
			return fmt.Errorf("%s: %s has unknown state %q", loc, side, state)
		}
	}

	return nil
}

func validateLifecycleCommands(s AppSpec, models map[string]ModelSpec) error {
	modelSet := make(map[string]struct{}, len(models))
	for name := range models {
		modelSet[name] = struct{}{}
	}

	commands := make(map[string]CommandSpec, len(s.Commands))
	for _, c := range s.Commands {
		commands[c.Name] = c
	}

	for _, m := range s.Models {
		field, ok := m.LifecycleField()
		if !ok {
			continue
		}

		for _, t := range field.Lifecycle.Transitions {
			if t.System {
				continue
			}

			if err := validateTransitionCommand(m, field, t, commands, modelSet); err != nil {
				return err
			}
		}
	}

	return nil
}

func validateTransitionCommand(
	m ModelSpec,
	field FieldSpec,
	t TransitionSpec,
	commands map[string]CommandSpec,
	modelSet map[string]struct{},
) error {
	loc := fmt.Sprintf("model %q field %q transition %q", m.Name, field.Name, t.Key())
	commandName := strings.TrimSpace(t.Command)
	command, ok := commands[commandName]
	if !ok {
		return fmt.Errorf("%s: unknown command %q", loc, commandName)
	}

	patchModel, ok := command.PatchModel(modelSet)
	if !ok || patchModel != m.Name {
		return fmt.Errorf("%s: command %q must be a partial patch for model %q", loc, commandName, m.Name)
	}

	var statusArg *FieldSpec
	for i := range command.Args {
		if command.Args[i].Name == field.Name {
			statusArg = &command.Args[i]
			break
		}
	}

	if statusArg == nil {
		return fmt.Errorf("%s: command %q must declare arg %q", loc, commandName, field.Name)
	}

	if len(statusArg.Values) == 0 {
		return nil
	}

	allowed := fieldValueSet(statusArg.Values)
	for _, target := range t.To {
		if _, ok := allowed[target]; !ok {
			return fmt.Errorf("%s: target %q is not allowed by command %q arg %q", loc, target, commandName, field.Name)
		}
	}

	return nil
}

func validateWorkflowLifecycle(s AppSpec, w WorkflowSpec) error {
	modelName := strings.TrimSpace(w.Record.Model)
	if modelName == "" {
		return nil
	}

	var model *ModelSpec
	for i := range s.Models {
		if s.Models[i].Name == modelName {
			model = &s.Models[i]
			break
		}
	}

	if model == nil {
		return nil
	}

	fieldName := strings.TrimSpace(w.Record.StatusField)
	if fieldName == "" {
		return nil
	}

	var field *FieldSpec
	for i := range model.Fields {
		if model.Fields[i].Name == fieldName {
			field = &model.Fields[i]
			break
		}
	}

	if field == nil {
		return fmt.Errorf("workflow %q record.statusField: unknown field %q on model %q", w.Name, fieldName, model.Name)
	}

	if !field.IsEnum() || len(field.Values) == 0 {
		return fmt.Errorf("workflow %q record.statusField %q on model %q must be an enum", w.Name, fieldName, model.Name)
	}

	check := func(loc, value string) error {
		value = strings.TrimSpace(value)
		if value == "" {
			return nil
		}

		if !fieldEnumContains(field.Values, value) {
			return fmt.Errorf("%s: status %q is not a value of model %q field %q", loc, value, model.Name, fieldName)
		}

		if field.Lifecycle != nil && !field.AllowsDestination(value) {
			return fmt.Errorf("%s: status %q is not a lifecycle transition target on model %q", loc, value, model.Name)
		}

		return nil
	}

	record := w.Record
	checks := []struct {
		loc   string
		value string
	}{
		{fmt.Sprintf("workflow %q record.start", w.Name), record.Start},
		{fmt.Sprintf("workflow %q record.done", w.Name), record.Done},
		{fmt.Sprintf("workflow %q record.fail", w.Name), record.Fail},
		{fmt.Sprintf("workflow %q record.reject", w.Name), record.Reject},
	}

	for _, step := range w.Steps {
		checks = append(checks, struct {
			loc   string
			value string
		}{
			fmt.Sprintf("workflow %q step %q status", w.Name, step.ID), step.Status,
		})
	}

	for _, c := range checks {
		if err := check(c.loc, c.value); err != nil {
			return err
		}
	}

	return nil
}

func fieldValueSet(values []string) map[string]struct{} {
	out := make(map[string]struct{}, len(values))
	for _, value := range values {
		out[strings.TrimSpace(value)] = struct{}{}
	}

	return out
}
