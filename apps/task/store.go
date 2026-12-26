package task

import (
	"context"
	"fmt"
	"sort"
	"sync"

	"kaizengo/internal/host/module"
	"kaizengo/internal/runtime/engine"

	"github.com/google/uuid"
)

// Store persists task definitions, triggers, and requests.
// The production adapter uses the task app's model registry; tests use MemoryStore.
type Store interface {
	List(ctx context.Context, orgID, model string) ([]engine.Record, error)
	ListAll(ctx context.Context, model string) ([]engine.Record, error)
	Get(ctx context.Context, orgID, model, id string) (engine.Record, error)
	Create(ctx context.Context, orgID, authorID, model string, fields map[string]any) (engine.Record, error)
	Update(ctx context.Context, orgID, model, id string, fields map[string]any) (engine.Record, error)
	Delete(ctx context.Context, orgID, model, id string) error
}

type skipTaskHooksKey struct{}

func skipTaskHooks(ctx context.Context) context.Context {
	return context.WithValue(ctx, skipTaskHooksKey{}, true)
}

type modelStore struct {
	host *module.Host
}

func (s modelStore) models() (*engine.ModelRegistry, error) {
	return engine.ModelsFromHost(s.host, "task")
}

func (s modelStore) List(ctx context.Context, orgID, model string) ([]engine.Record, error) {
	reg, err := s.models()
	if err != nil {
		return nil, err
	}
	return reg.List(engine.WithInternal(ctx), orgID, model)
}

func (s modelStore) ListAll(ctx context.Context, model string) ([]engine.Record, error) {
	reg, err := s.models()
	if err != nil {
		return nil, err
	}
	return reg.ListAll(engine.WithInternal(ctx), model)
}

func (s modelStore) Get(ctx context.Context, orgID, model, id string) (engine.Record, error) {
	reg, err := s.models()
	if err != nil {
		return nil, err
	}
	return reg.Get(engine.WithInternal(ctx), orgID, model, id)
}

func (s modelStore) Create(ctx context.Context, orgID, authorID, model string, fields map[string]any) (engine.Record, error) {
	reg, err := s.models()
	if err != nil {
		return nil, err
	}
	return reg.Create(engine.WithInternal(skipTaskHooks(ctx)), orgID, authorID, model, fields)
}

func (s modelStore) Update(ctx context.Context, orgID, model, id string, fields map[string]any) (engine.Record, error) {
	reg, err := s.models()
	if err != nil {
		return nil, err
	}
	return reg.Update(engine.WithInternal(skipTaskHooks(ctx)), orgID, model, id, fields)
}

func (s modelStore) Delete(ctx context.Context, orgID, model, id string) error {
	reg, err := s.models()
	if err != nil {
		return err
	}
	return reg.Delete(engine.WithInternal(skipTaskHooks(ctx)), orgID, model, id)
}

// MemoryStore is an in-process Store for tests and embedding.
type MemoryStore struct {
	mu     sync.Mutex
	models map[string]map[string]engine.Record
}

func NewMemoryStore() *MemoryStore {
	return &MemoryStore{models: map[string]map[string]engine.Record{}}
}

func cloneRecord(in engine.Record) engine.Record {
	out := engine.Record{}
	for k, v := range in {
		out[k] = v
	}
	return out
}

func (s *MemoryStore) List(_ context.Context, orgID, model string) ([]engine.Record, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	var out []engine.Record
	for _, rec := range s.models[model] {
		if orgID == "" || fmt.Sprint(rec["orgId"]) == orgID {
			out = append(out, cloneRecord(rec))
		}
	}
	sort.Slice(out, func(i, j int) bool {
		return fmt.Sprint(out[i]["createdAt"]) < fmt.Sprint(out[j]["createdAt"])
	})
	return out, nil
}

func (s *MemoryStore) ListAll(_ context.Context, model string) ([]engine.Record, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	var out []engine.Record
	for _, rec := range s.models[model] {
		out = append(out, cloneRecord(rec))
	}
	sort.Slice(out, func(i, j int) bool {
		return fmt.Sprint(out[i]["createdAt"]) < fmt.Sprint(out[j]["createdAt"])
	})
	return out, nil
}

func (s *MemoryStore) Get(_ context.Context, orgID, model, id string) (engine.Record, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	rec := s.models[model][id]
	if rec == nil || (orgID != "" && fmt.Sprint(rec["orgId"]) != orgID) {
		return nil, fmt.Errorf("%s/%s not found", model, id)
	}
	return cloneRecord(rec), nil
}

func (s *MemoryStore) Create(_ context.Context, orgID, authorID, model string, fields map[string]any) (engine.Record, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.models == nil {
		s.models = map[string]map[string]engine.Record{}
	}
	if s.models[model] == nil {
		s.models[model] = map[string]engine.Record{}
	}
	rec := engine.Record{}
	for k, v := range fields {
		rec[k] = v
	}
	if fmt.Sprint(rec["id"]) == "" || rec["id"] == nil {
		rec["id"] = uuid.NewString()
	}
	id := fmt.Sprint(rec["id"])
	rec["orgId"] = orgID
	rec["authorId"] = authorID
	if rec["createdAt"] == nil {
		rec["createdAt"] = ""
	}
	s.models[model][id] = cloneRecord(rec)
	return cloneRecord(rec), nil
}

func (s *MemoryStore) Update(_ context.Context, orgID, model, id string, fields map[string]any) (engine.Record, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	rec := s.models[model][id]
	if rec == nil || (orgID != "" && fmt.Sprint(rec["orgId"]) != orgID) {
		return nil, fmt.Errorf("%s/%s not found", model, id)
	}
	for k, v := range fields {
		rec[k] = v
	}
	return cloneRecord(rec), nil
}

func (s *MemoryStore) Delete(_ context.Context, orgID, model, id string) error {
	s.mu.Lock()
	defer s.mu.Unlock()
	rec := s.models[model][id]
	if rec == nil || (orgID != "" && fmt.Sprint(rec["orgId"]) != orgID) {
		return fmt.Errorf("%s/%s not found", model, id)
	}
	delete(s.models[model], id)
	return nil
}
