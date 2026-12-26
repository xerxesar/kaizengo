package engine

import (
	"context"
	"sync"

	"kaizengo/internal/host/module"
)

// LifecycleTransition describes one validated lifecycle status change.
// System is true for trusted runtime writers such as workflows.
type LifecycleTransition struct {
	Context  context.Context
	Host     *module.Host
	OrgID    string
	App      string
	Model    string
	RecordID string
	Field    string
	From     string
	To       string
	Record   Record
	System   bool
}

// LifecycleGuard can reject a lifecycle transition before the record is written.
type LifecycleGuard func(LifecycleTransition) error

var (
	lifecycleGuardMu sync.RWMutex
	lifecycleGuards  []LifecycleGuard
)

// OnLifecycleTransition registers a guard for every lifecycle status change.
// Guards run for command patch transitions and trusted SetLifecycleStatus writes.
func OnLifecycleTransition(fn LifecycleGuard) {
	if fn == nil {
		return
	}
	lifecycleGuardMu.Lock()
	lifecycleGuards = append(lifecycleGuards, fn)
	lifecycleGuardMu.Unlock()
}

func checkLifecycleGuards(ev LifecycleTransition) error {
	lifecycleGuardMu.RLock()
	guards := append([]LifecycleGuard(nil), lifecycleGuards...)
	lifecycleGuardMu.RUnlock()
	for _, guard := range guards {
		if err := guard(ev); err != nil {
			return err
		}
	}
	return nil
}
