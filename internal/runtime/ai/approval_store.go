package ai

import (
	"encoding/json"
	"sync"
	"time"

	"kaizengo/internal/host/auth"
)

const approvalTTL = 15 * time.Minute

type approvalStatus int

const (
	approvalStatusPending approvalStatus = iota
	approvalStatusRunning
	approvalStatusDone
)

// approvalClaim is the outcome of resolving a client approval response.
type approvalClaim int

const (
	approvalClaimRejected approvalClaim = iota
	approvalClaimNew
	approvalClaimReplay
	approvalClaimRunning
)

type approvalRecord struct {
	toolCallID string
	toolName   string
	inputJSON  string
	userID     string
	orgID      string
	expiresAt  time.Time
	status     approvalStatus
	output     toolOutput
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

// claim validates a client approval response and reserves its execution. A
// completed approval is replayed from the stored result instead of running the
// side effect again (for example when the client retries after a dropped SSE
// connection). A running approval cannot be claimed twice concurrently.
func (s *approvalStore) claim(principal *auth.Principal, pending pendingApproval) (approvalRecord, approvalClaim) {
	if s == nil || principal == nil || pending.approvalID == "" {
		return approvalRecord{}, approvalClaimRejected
	}

	now := s.now()
	s.mu.Lock()
	defer s.mu.Unlock()

	s.pruneLocked(now)
	record, ok := s.records[pending.approvalID]
	if !ok {
		return approvalRecord{}, approvalClaimRejected
	}
	if !record.expiresAt.After(now) ||
		record.userID != principal.UserID ||
		record.orgID != principal.OrgID ||
		record.toolCallID != pending.toolCallID ||
		record.toolName != pending.toolName ||
		record.inputJSON != canonicalInputJSON(pending.input) {
		return approvalRecord{}, approvalClaimRejected
	}

	switch record.status {
	case approvalStatusDone:
		return record, approvalClaimReplay
	case approvalStatusRunning:
		return record, approvalClaimRunning
	default:
		record.status = approvalStatusRunning
		s.records[pending.approvalID] = record
		return record, approvalClaimNew
	}
}

// complete stores the executed tool result so an idempotent retry of the same
// approved call can replay it without repeating side effects.
func (s *approvalStore) complete(approvalID string, output toolOutput) {
	if s == nil || approvalID == "" {
		return
	}

	s.mu.Lock()
	defer s.mu.Unlock()
	record, ok := s.records[approvalID]
	if !ok {
		return
	}
	record.status = approvalStatusDone
	record.output = output
	s.records[approvalID] = record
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
