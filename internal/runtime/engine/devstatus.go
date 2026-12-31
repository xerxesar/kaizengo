package engine

import (
	"context"

	"kaizengo/internal/host/module"
)

// DomainWarning summarizes a compiled app's dynamic-domain state for dev tooling.
type DomainWarning struct {
	App           string `json:"app"`
	Error         string `json:"error,omitempty"`
	RebaseStatus  string `json:"rebaseStatus,omitempty"`
	ConflictCount int    `json:"conflictCount,omitempty"`
}

// DomainWarnings lists compiled apps whose stored tip is invalid or blocked on rebase.
func DomainWarnings(ctx context.Context, host *module.Host) []DomainWarning {
	doms, err := DomainsFromHost(host)
	if err != nil || doms == nil {
		return nil
	}
	list, err := doms.List(ctx)
	if err != nil {
		return nil
	}
	var out []DomainWarning
	for _, d := range list {
		if d.Kind != DomainCompiled {
			continue
		}
		msg := d.Error
		rebase := d.RebaseStatus
		conflicts := len(d.Conflicts)
		if msg == "" && rebase == "" && conflicts == 0 {
			continue
		}
		out = append(out, DomainWarning{
			App:           d.App,
			Error:         msg,
			RebaseStatus:  rebase,
			ConflictCount: conflicts,
		})
	}
	return out
}
