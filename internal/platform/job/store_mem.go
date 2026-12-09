package job

import (
	"context"
	"fmt"
	"sync"
	"time"

	"github.com/google/uuid"
)

// MemoryStore is the in-memory job log used by tests.
type MemoryStore struct {
	mu        sync.Mutex
	schedules []Schedule
	runs      []Run
}

func NewMemory() *MemoryStore {
	return &MemoryStore{}
}

func schedKey(app, name, org, workflowRun, step string) string {
	return app + "\x00" + name + "\x00" + org + "\x00" + workflowRun + "\x00" + step
}

func (s *MemoryStore) UpsertSchedule(_ context.Context, row Schedule) error {
	s.mu.Lock()
	defer s.mu.Unlock()
	key := schedKey(row.App, row.Job, row.OrgID, row.WorkflowRunID, row.StepKey)
	for i := range s.schedules {
		if schedKey(s.schedules[i].App, s.schedules[i].Job, s.schedules[i].OrgID, s.schedules[i].WorkflowRunID, s.schedules[i].StepKey) == key {
			s.schedules[i] = row
			return nil
		}
	}
	s.schedules = append(s.schedules, row)
	return nil
}

func (s *MemoryStore) GetSchedule(_ context.Context, app, name, orgID, workflowRunID, stepKey string) (Schedule, bool, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	key := schedKey(app, name, orgID, workflowRunID, stepKey)
	for _, row := range s.schedules {
		if schedKey(row.App, row.Job, row.OrgID, row.WorkflowRunID, row.StepKey) == key {
			return row, true, nil
		}
	}
	return Schedule{}, false, nil
}

func (s *MemoryStore) ListStepSchedules(_ context.Context) ([]Schedule, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	var out []Schedule
	for _, row := range s.schedules {
		if row.WorkflowRunID != "" {
			out = append(out, row)
		}
	}
	return out, nil
}

func (s *MemoryStore) DeleteSchedule(_ context.Context, app, name, orgID, workflowRunID, stepKey string) error {
	s.mu.Lock()
	defer s.mu.Unlock()
	key := schedKey(app, name, orgID, workflowRunID, stepKey)
	kept := make([]Schedule, 0, len(s.schedules))
	for _, row := range s.schedules {
		if schedKey(row.App, row.Job, row.OrgID, row.WorkflowRunID, row.StepKey) == key {
			continue
		}
		kept = append(kept, row)
	}
	s.schedules = kept
	return nil
}

func (s *MemoryStore) DeleteStep(_ context.Context, workflowRunID, stepKey string) error {
	s.mu.Lock()
	defer s.mu.Unlock()
	kept := make([]Schedule, 0, len(s.schedules))
	for _, row := range s.schedules {
		if row.WorkflowRunID == workflowRunID && row.StepKey == stepKey {
			continue
		}
		kept = append(kept, row)
	}
	s.schedules = kept
	return nil
}

func (s *MemoryStore) DismissWorkflowRuns(_ context.Context, workflowRunID, errText string) error {
	s.mu.Lock()
	defer s.mu.Unlock()
	now := time.Now()
	for i := range s.runs {
		if s.runs[i].WorkflowRunID != workflowRunID || s.runs[i].Status != RunRunning {
			continue
		}
		s.runs[i].Status = RunDismissed
		s.runs[i].Error = errText
		s.runs[i].FinishedAt = now
	}
	return nil
}

func (s *MemoryStore) DeleteWorkflowRun(_ context.Context, workflowRunID string) error {
	s.mu.Lock()
	defer s.mu.Unlock()
	kept := make([]Schedule, 0, len(s.schedules))
	for _, row := range s.schedules {
		if row.WorkflowRunID == workflowRunID {
			continue
		}
		kept = append(kept, row)
	}
	s.schedules = kept
	return nil
}

func (s *MemoryStore) CreateRun(_ context.Context, run Run) error {
	s.mu.Lock()
	defer s.mu.Unlock()
	if run.ID == "" {
		run.ID = uuid.NewString()
	}
	if run.CreatedAt.IsZero() {
		run.CreatedAt = time.Now()
	}
	s.runs = append(s.runs, run)
	return nil
}

func (s *MemoryStore) FinishRun(_ context.Context, id, status, errText string) error {
	s.mu.Lock()
	defer s.mu.Unlock()
	for i := range s.runs {
		if s.runs[i].ID != id {
			continue
		}
		s.runs[i].Status = status
		s.runs[i].Error = errText
		s.runs[i].FinishedAt = time.Now()
		return nil
	}
	return fmt.Errorf("job run %s not found", id)
}

func (s *MemoryStore) GetRun(_ context.Context, id string) (Run, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	for _, run := range s.runs {
		if run.ID == id {
			return run, nil
		}
	}
	return Run{}, fmt.Errorf("job run %s not found", id)
}

func (s *MemoryStore) ListRuns(_ context.Context, orgID string) ([]Run, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	var out []Run
	for i := len(s.runs) - 1; i >= 0; i-- {
		if orgID == "" || s.runs[i].OrgID == orgID {
			out = append(out, s.runs[i])
		}
	}
	return out, nil
}
