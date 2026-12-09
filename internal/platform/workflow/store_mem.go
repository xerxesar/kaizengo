package workflow

import (
	"context"
	"fmt"
	"sort"
	"sync"
	"time"

	"kaizengo/internal/domain/appspec"

	"github.com/google/uuid"
)

// MemoryStore is the in-process run log used by tests and as the Store contract reference.
type MemoryStore struct {
	mu    sync.Mutex
	runs  map[string]*Run
	steps map[string]*Step
	notes []Notification
	mail  []Mail
}

func NewMemoryStore() *MemoryStore {
	return &MemoryStore{runs: map[string]*Run{}, steps: map[string]*Step{}}
}

func (s *MemoryStore) CreateRun(_ context.Context, run Run, steps []Step) error {
	s.mu.Lock()
	defer s.mu.Unlock()
	if run.ID == "" {
		run.ID = uuid.NewString()
	}
	if run.CreatedAt.IsZero() {
		run.CreatedAt = time.Now()
	}
	if def, err := cloneWorkflowSpec(run.Definition); err == nil {
		run.Definition = def
	}
	cp := run
	s.runs[run.ID] = &cp
	for i := range steps {
		st := steps[i]
		if st.ID == "" {
			st.ID = uuid.NewString()
		}
		st.RunID = run.ID
		s.steps[st.ID] = &st
	}
	return nil
}

func (s *MemoryStore) Claim(_ context.Context, _ string) (*Step, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	var best *Step
	for _, st := range s.steps {
		if st.Status != StepPending {
			continue
		}
		run := s.runs[st.RunID]
		if run == nil || (run.Status != RunRunning && run.Status != RunWaiting) {
			continue
		}
		if !s.ready(st) {
			continue
		}
		if best == nil || st.Position < best.Position {
			best = st
		}
	}
	if best == nil {
		return nil, nil
	}
	best.Status = StepLeased
	cp := *best
	return &cp, nil
}

func (s *MemoryStore) ready(st *Step) bool {
	run := s.runs[st.RunID]
	if run == nil {
		return false
	}
	byKey := map[string]*Step{}
	for _, other := range s.steps {
		if other.RunID == st.RunID {
			byKey[other.Key] = other
		}
	}
	flow := appspec.ResolvedFlow(run.Definition)
	return stepReady(st.Key, st.Spec, flow, byKey)
}

func (s *MemoryStore) GetRun(_ context.Context, id string) (Run, []Step, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	run := s.runs[id]
	if run == nil {
		return Run{}, nil, fmt.Errorf("workflow run %s not found", id)
	}
	return *run, s.stepsOf(id), nil
}

func (s *MemoryStore) ListRuns(_ context.Context, orgID string) ([]Run, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	var out []Run
	for _, run := range s.runs {
		if orgID == "" || run.OrgID == orgID {
			out = append(out, *run)
		}
	}
	sort.Slice(out, func(i, j int) bool { return out[i].CreatedAt.After(out[j].CreatedAt) })
	return out, nil
}

func (s *MemoryStore) ListNotifications(_ context.Context, orgID string) ([]Notification, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	var out []Notification
	for _, n := range s.notes {
		if orgID == "" || n.OrgID == orgID {
			out = append(out, n)
		}
	}
	return out, nil
}

func (s *MemoryStore) ListForUser(_ context.Context, orgID, userID string) ([]Notification, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	var out []Notification
	for i := len(s.notes) - 1; i >= 0; i-- {
		n := s.notes[i]
		if n.UserID == userID && (orgID == "" || n.OrgID == orgID) {
			out = append(out, n)
		}
	}
	return out, nil
}

func (s *MemoryStore) ListMail(_ context.Context, orgID, userID string) ([]Mail, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	var out []Mail
	for i := len(s.mail) - 1; i >= 0; i-- {
		m := s.mail[i]
		if m.UserID == userID && (orgID == "" || m.OrgID == orgID) {
			out = append(out, m)
		}
	}
	return out, nil
}

func (s *MemoryStore) SaveMail(_ context.Context, m Mail) error {
	s.mu.Lock()
	defer s.mu.Unlock()
	if m.ID == "" {
		m.ID = uuid.NewString()
	}
	if m.CreatedAt.IsZero() {
		m.CreatedAt = time.Now()
	}
	s.mail = append(s.mail, m)
	return nil
}

func (s *MemoryStore) MarkRead(_ context.Context, orgID, userID, kind, id string) error {
	s.mu.Lock()
	defer s.mu.Unlock()
	switch kind {
	case "mail":
		for i := range s.mail {
			if s.mail[i].ID == id && s.mail[i].UserID == userID && (orgID == "" || s.mail[i].OrgID == orgID) {
				s.mail[i].Read = true
			}
		}
	default:
		for i := range s.notes {
			if s.notes[i].ID == id && s.notes[i].UserID == userID && (orgID == "" || s.notes[i].OrgID == orgID) {
				s.notes[i].Read = true
			}
		}
	}
	return nil
}

func (s *MemoryStore) MarkAllRead(_ context.Context, orgID, userID, kind string) error {
	s.mu.Lock()
	defer s.mu.Unlock()
	switch kind {
	case "mail":
		for i := range s.mail {
			if s.mail[i].UserID == userID && (orgID == "" || s.mail[i].OrgID == orgID) {
				s.mail[i].Read = true
			}
		}
	default:
		for i := range s.notes {
			if s.notes[i].UserID == userID && (orgID == "" || s.notes[i].OrgID == orgID) {
				s.notes[i].Read = true
			}
		}
	}
	return nil
}

func (s *MemoryStore) MergeRunContext(_ context.Context, runID string, overlay map[string]any) error {
	s.mu.Lock()
	defer s.mu.Unlock()
	run := s.runs[runID]
	if run == nil {
		return fmt.Errorf("workflow run %s not found", runID)
	}
	if run.Context == nil {
		run.Context = map[string]any{}
	}
	for k, v := range overlay {
		run.Context[k] = v
	}
	return nil
}

func (s *MemoryStore) MergeRunInput(_ context.Context, runID string, overlay map[string]any) error {
	s.mu.Lock()
	defer s.mu.Unlock()
	run := s.runs[runID]
	if run == nil {
		return fmt.Errorf("workflow run %s not found", runID)
	}
	if run.Input == nil {
		run.Input = map[string]any{}
	}
	for k, v := range overlay {
		run.Input[k] = v
	}
	return nil
}

func (s *MemoryStore) FinishStep(_ context.Context, runID, stepID, stepStatus, runStatus, errText string, output map[string]any) error {
	s.mu.Lock()
	defer s.mu.Unlock()
	st := s.steps[stepID]
	run := s.runs[runID]
	if st == nil || run == nil {
		return fmt.Errorf("workflow step %s not found", stepID)
	}
	st.Status = stepStatus
	st.Error = errText
	st.Output = output
	run.Status = runStatus
	if runStatus == RunFailed || runStatus == RunDismissed {
		run.Error = errText
	}
	return nil
}

func (s *MemoryStore) UpdateStepOutput(_ context.Context, runID, stepID string, output map[string]any) error {
	s.mu.Lock()
	defer s.mu.Unlock()
	st := s.steps[stepID]
	if st == nil || st.RunID != runID {
		return fmt.Errorf("workflow step %s not found", stepID)
	}
	st.Output = output
	s.steps[stepID] = st
	return nil
}

func (s *MemoryStore) CancelActiveSteps(_ context.Context, runID, runStatus, errText string) error {
	s.mu.Lock()
	defer s.mu.Unlock()
	run := s.runs[runID]
	if run == nil {
		return fmt.Errorf("workflow run %s not found", runID)
	}
	for id, st := range s.steps {
		if st.RunID != runID {
			continue
		}
		switch st.Status {
		case StepPending, StepLeased, StepWaiting:
			st.Status = StepSkipped
			st.Error = errText
			s.steps[id] = st
		}
	}
	run.Status = runStatus
	if runStatus == RunFailed || runStatus == RunDismissed {
		run.Error = errText
	}
	return nil
}

func (s *MemoryStore) MarkRunInboxRead(_ context.Context, orgID, runID string) error {
	s.mu.Lock()
	defer s.mu.Unlock()
	for i := range s.notes {
		if s.notes[i].RunID == runID && (orgID == "" || s.notes[i].OrgID == orgID) {
			s.notes[i].Read = true
		}
	}
	for i := range s.mail {
		if s.mail[i].RunID == runID && (orgID == "" || s.mail[i].OrgID == orgID) {
			s.mail[i].Read = true
		}
	}
	return nil
}

func (s *MemoryStore) Notify(_ context.Context, n Notification) error {
	s.mu.Lock()
	defer s.mu.Unlock()
	if n.ID == "" {
		n.ID = uuid.NewString()
	}
	if n.CreatedAt.IsZero() {
		n.CreatedAt = time.Now()
	}
	s.notes = append(s.notes, n)
	return nil
}

func (s *MemoryStore) stepsOf(runID string) []Step {
	var out []Step
	for _, st := range s.steps {
		if st.RunID == runID {
			out = append(out, *st)
		}
	}
	sort.Slice(out, func(i, j int) bool { return out[i].Position < out[j].Position })
	return out
}
