package ai

import (
	"encoding/json"
	"sync"
	"time"

	"kaizengo/internal/host/auth"
)

const approvalTTL = 15 * time.Minute

type approvalRecord struct {
	toolCallID string
	toolName   string
	inputJSON  string
	userID     string
	orgID      string
	expiresAt  time.Time
}

type approvalStore struct {
	mu      sync.Mutex
	records map[string]approvalRecord
	now     func() time.Time
}

func newApprovalStore() *approvalStore {
	return &approvalStore{
		records: map[string]approvalRecord{},
		now:     time.Now,
	}
}

// issue records an approval request the server streamed to the client. Only a
// matching single-use record can later authorize execution.
func (s *approvalStore) issue(principal *auth.Principal, approvalID, toolCallID, toolName string, input map[string]any) {
	if s == nil || principal == nil || approvalID == "" {
		return
	}

	now := s.now()
	s.mu.Lock()
	defer s.mu.Unlock()

	s.pruneLocked(now)
	s.records[approvalID] = approvalRecord{
		toolCallID: toolCallID,
		toolName:   toolName,
		inputJSON:  canonicalInputJSON(input),
		userID:     principal.UserID,
		orgID:      principal.OrgID,
		expiresAt:  now.Add(approvalTTL),
	}
}

// consume validates a client approval response against the server-issued
// request for the same user, tool call, tool name, and input, then removes it
// so a replay cannot execute twice.
func (s *approvalStore) consume(principal *auth.Principal, pending pendingApproval) (approvalRecord, bool) {
	if s == nil || principal == nil || pending.approvalID == "" {
		return approvalRecord{}, false
	}

	now := s.now()
	s.mu.Lock()
	defer s.mu.Unlock()

	s.pruneLocked(now)
	record, ok := s.records[pending.approvalID]
	if !ok {
		return approvalRecord{}, false
	}
	if !record.expiresAt.After(now) ||
		record.userID != principal.UserID ||
		record.orgID != principal.OrgID ||
		record.toolCallID != pending.toolCallID ||
		record.toolName != pending.toolName ||
		record.inputJSON != canonicalInputJSON(pending.input) {
		return approvalRecord{}, false
	}

	delete(s.records, pending.approvalID)
	return record, true
}

func (s *approvalStore) pruneLocked(now time.Time) {
	for id, record := range s.records {
		if !record.expiresAt.After(now) {
			delete(s.records, id)
		}
	}
}

func canonicalInputJSON(input map[string]any) string {
	encoded, err := json.Marshal(input)
	if err != nil {
		return ""
	}
	return string(encoded)
}
