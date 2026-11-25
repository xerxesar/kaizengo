package workflow

import (
	"context"
	"fmt"
	"sort"
	"sync"
	"time"

	"github.com/google/uuid"
)

// MemoryStore is the in-process run log used by tests and as the Store contract reference.
type MemoryStore struct {
	mu    sync.Mutex
	runs  map[string]*Run
	steps map[string]*Step
	notes []Notification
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
		if run == nil || run.Status != RunRunning {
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
	for _, other := range s.steps {
		if other.RunID == st.RunID && other.Position < st.Position && other.Status != StepSucceeded {
			return false
		}
	}
	return true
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
	if runStatus == RunFailed {
		run.Error = errText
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
