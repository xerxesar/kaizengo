package search

import (
	"context"
	"fmt"
	"sort"
	"sync"
)

// Document is a normalized search document.
type Document struct {
	ID         string
	Collection string
	OrgID      string
	Title      string
	Body       string
	Fields     map[string]string
	// Embedding is an optional vector representation. Backends may index it
	// when vector support is configured; lexical search ignores it.
	Embedding []float32
}

// Hit is a search result row.
type Hit struct {
	ID         string
	Collection string
	Title      string
	Snippet    string
	Score      float64
	Body       string
	Fields     map[string]string
}

// Backend indexes and queries documents (Typesense, memory, noop, …).
type Backend interface {
	Query(ctx context.Context, orgID, q string, collections []string, limit int) ([]Hit, error)
	Upsert(ctx context.Context, doc Document) error
	Delete(ctx context.Context, collection, orgID, id string) error
}

var (
	mu      sync.RWMutex
	backend Backend = &noopBackend{}
)

// Register replaces the active search backend (e.g. Typesense driver at startup).
func Register(b Backend) {
	if b == nil {
		panic("platform/search: nil backend")
	}
	mu.Lock()
	defer mu.Unlock()
	backend = b
}

// BackendName returns a short id for the active backend (for diagnostics).
func BackendName() string {
	mu.RLock()
	defer mu.RUnlock()
	if n, ok := backend.(interface{ Name() string }); ok {
		return n.Name()
	}
	switch backend.(type) {
	case *memoryBackend:
		return "memory"
	case *noopBackend:
		return "noop"
	default:
		return fmt.Sprintf("%T", backend)
	}
}

// Query searches indexed documents for an org.
// Registered QueryMiddleware runs first (e.g. Typesense), then the active backend.
func Query(ctx context.Context, orgID, q string, collections []string, limit int) ([]Hit, error) {
	mu.RLock()
	b := backend
	mu.RUnlock()
	if limit <= 0 {
		limit = 20
	}
	chain := buildQueryChain(b.Query)
	hits, err := chain(ctx, orgID, q, collections, limit)
	if err != nil {
		return nil, err
	}
	if hits == nil {
		return []Hit{}, nil
	}
	sort.Slice(hits, func(i, j int) bool {
		if hits[i].Score != hits[j].Score {
			return hits[i].Score > hits[j].Score
		}
		return hits[i].Title < hits[j].Title
	})
	return hits, nil
}

// VectorBackend is an optional capability for backends that can compare
// document embeddings. QueryVector falls back to a backend that supports it.
type VectorBackend interface {
	QueryVector(ctx context.Context, orgID string, embedding []float32, collections []string, limit int) ([]Hit, error)
}

// QueryVector searches documents by embedding similarity. Backends without
// vector support return no hits. Use lexical Query when no embedding is set.
func QueryVector(ctx context.Context, orgID string, embedding []float32, collections []string, limit int) ([]Hit, error) {
	if len(embedding) == 0 {
		return []Hit{}, nil
	}
	if limit <= 0 {
		limit = 20
	}
	mu.RLock()
	b := backend
	mu.RUnlock()
	vb, ok := b.(VectorBackend)
	if !ok {
		return []Hit{}, nil
	}
	hits, err := vb.QueryVector(ctx, orgID, embedding, collections, limit)
	if err != nil {
		return nil, err
	}
	if hits == nil {
		return []Hit{}, nil
	}
	sort.Slice(hits, func(i, j int) bool {
		if hits[i].Score != hits[j].Score {
			return hits[i].Score > hits[j].Score
		}
		return hits[i].Title < hits[j].Title
	})
	return hits, nil
}

// Upsert indexes or updates a document.
func Upsert(ctx context.Context, doc Document) error {
	mu.RLock()
	b := backend
	mu.RUnlock()
	return b.Upsert(ctx, doc)
}

// BatchBackend is an optional capability for backends that can index many
// documents in fewer round-trips.
type BatchBackend interface {
	UpsertBatch(ctx context.Context, docs []Document) error
}

// UpsertBatch indexes or updates multiple documents, using the backend's batch
// path when available and falling back to per-document upserts.
func UpsertBatch(ctx context.Context, docs []Document) error {
	if len(docs) == 0 {
		return nil
	}
	mu.RLock()
	b := backend
	mu.RUnlock()
	if bb, ok := b.(BatchBackend); ok {
		return bb.UpsertBatch(ctx, docs)
	}
	for _, doc := range docs {
		if err := b.Upsert(ctx, doc); err != nil {
			return err
		}
	}
	return nil
}

// Delete removes a document from an index.
func Delete(ctx context.Context, collection, orgID, id string) error {
	mu.RLock()
	b := backend
	mu.RUnlock()
	return b.Delete(ctx, collection, orgID, id)
}
