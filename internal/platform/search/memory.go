package search

import (
	"context"
	"math"
	"sort"
	"strings"
	"sync"
	"unicode"
)

var memorySearchStopwords = map[string]bool{
	"a": true, "an": true, "and": true, "are": true, "as": true, "at": true,
	"be": true, "by": true, "can": true, "do": true, "for": true, "from": true,
	"how": true, "i": true, "in": true, "into": true, "is": true, "it": true,
	"me": true, "my": true, "of": true, "on": true, "or": true, "please": true,
	"the": true, "this": true, "to": true, "use": true, "we": true, "what": true,
	"when": true, "where": true, "which": true, "with": true, "you": true, "your": true,
}

type memKey struct {
	collection string
	orgID      string
	id         string
}

type memoryBackend struct {
	mu   sync.RWMutex
	docs map[memKey]Document
}

func newMemoryBackend() *memoryBackend {
	return &memoryBackend{docs: map[memKey]Document{}}
}

// NewMemoryBackend returns an in-memory search backend (for tests and Typesense fallback).
func NewMemoryBackend() Backend {
	return newMemoryBackend()
}

func (m *memoryBackend) Query(_ context.Context, orgID, q string, collections []string, limit int) ([]Hit, error) {
	phrase := strings.ToLower(strings.TrimSpace(q))
	if phrase == "" {
		return []Hit{}, nil
	}
	tokens := memoryQueryTokens(phrase)
	if len(tokens) == 0 {
		tokens = []string{phrase}
	}
	allowed := map[string]struct{}{}
	for _, c := range collections {
		c = strings.TrimSpace(c)
		if c != "" {
			allowed[c] = struct{}{}
		}
	}
	m.mu.RLock()
	defer m.mu.RUnlock()
	out := make([]Hit, 0)
	for k, doc := range m.docs {
		if doc.OrgID != orgID {
			continue
		}
		if len(allowed) > 0 {
			if _, ok := allowed[k.collection]; !ok {
				continue
			}
		}
		var b strings.Builder
		b.WriteString(strings.ToLower(doc.Title))
		b.WriteString(" ")
		b.WriteString(strings.ToLower(doc.Body))
		for _, v := range doc.Fields {
			b.WriteString(" ")
			b.WriteString(strings.ToLower(v))
		}
		text := b.String()
		titleText := strings.ToLower(doc.Title)
		matched := 0
		titleMatched := 0
		for _, token := range tokens {
			if strings.Contains(text, token) {
				matched++
			}
			if strings.Contains(titleText, token) {
				titleMatched++
			}
		}
		if matched == 0 {
			continue
		}
		score := float64(matched) / float64(len(tokens))
		score += 0.35 * float64(titleMatched)
		if strings.Contains(text, phrase) {
			score += 0.5
		}
		snippet := doc.Title
		if doc.Body != "" {
			snippet = doc.Title + " — " + truncate(doc.Body, 120)
		}
		out = append(out, Hit{
			ID:         doc.ID,
			Collection: doc.Collection,
			Title:      doc.Title,
			Snippet:    snippet,
			Score:      score,
			Body:       doc.Body,
			Fields:     cloneFields(doc.Fields),
		})
	}
	sort.Slice(out, func(i, j int) bool {
		if out[i].Score != out[j].Score {
			return out[i].Score > out[j].Score
		}
		return out[i].Title < out[j].Title
	})
	if len(out) > limit {
		out = out[:limit]
	}
	return out, nil
}

func memoryQueryTokens(q string) []string {
	parts := strings.FieldsFunc(strings.ToLower(q), func(r rune) bool {
		return !unicode.IsLetter(r) && !unicode.IsNumber(r) && r != '_'
	})
	seen := map[string]struct{}{}
	out := make([]string, 0, len(parts))
	for _, part := range parts {
		if len([]rune(part)) < 2 || memorySearchStopwords[part] {
			continue
		}
		if _, ok := seen[part]; ok {
			continue
		}
		seen[part] = struct{}{}
		out = append(out, part)
	}
	return out
}

func (m *memoryBackend) QueryVector(_ context.Context, orgID string, embedding []float32, collections []string, limit int) ([]Hit, error) {
	if len(embedding) == 0 {
		return []Hit{}, nil
	}
	allowed := map[string]struct{}{}
	for _, c := range collections {
		c = strings.TrimSpace(c)
		if c != "" {
			allowed[c] = struct{}{}
		}
	}
	m.mu.RLock()
	defer m.mu.RUnlock()
	out := make([]Hit, 0)
	for key, doc := range m.docs {
		if doc.OrgID != orgID || len(doc.Embedding) != len(embedding) {
			continue
		}
		if len(allowed) > 0 {
			if _, ok := allowed[key.collection]; !ok {
				continue
			}
		}
		score := cosineSimilarity(embedding, doc.Embedding)
		if score <= 0 {
			continue
		}
		snippet := doc.Title
		if doc.Body != "" {
			snippet = doc.Title + " — " + truncate(doc.Body, 120)
		}
		out = append(out, Hit{
			ID:         doc.ID,
			Collection: doc.Collection,
			Title:      doc.Title,
			Snippet:    snippet,
			Score:      score,
			Body:       doc.Body,
			Fields:     cloneFields(doc.Fields),
		})
	}
	sort.Slice(out, func(i, j int) bool { return out[i].Score > out[j].Score })
	if len(out) > limit {
		out = out[:limit]
	}
	return out, nil
}

func cosineSimilarity(a, b []float32) float64 {
	var dot, normA, normB float64
	for i := range a {
		av := float64(a[i])
		bv := float64(b[i])
		dot += av * bv
		normA += av * av
		normB += bv * bv
	}
	if normA == 0 || normB == 0 {
		return 0
	}
	return dot / (math.Sqrt(normA) * math.Sqrt(normB))
}

func cloneFields(fields map[string]string) map[string]string {
	if len(fields) == 0 {
		return nil
	}
	out := make(map[string]string, len(fields))
	for k, v := range fields {
		out[k] = v
	}
	return out
}

func (m *memoryBackend) Upsert(_ context.Context, doc Document) error {
	if doc.ID == "" || doc.Collection == "" || doc.OrgID == "" {
		return nil
	}
	m.mu.Lock()
	defer m.mu.Unlock()
	m.docs[memKey{doc.Collection, doc.OrgID, doc.ID}] = doc
	return nil
}

func (m *memoryBackend) Delete(_ context.Context, collection, orgID, id string) error {
	m.mu.Lock()
	defer m.mu.Unlock()
	delete(m.docs, memKey{collection, orgID, id})
	return nil
}

func (m *memoryBackend) CollectionCounts() map[string]int {
	m.mu.RLock()
	defer m.mu.RUnlock()
	out := map[string]int{}
	for k := range m.docs {
		out[k.collection]++
	}
	return out
}

func truncate(s string, n int) string {
	s = strings.TrimSpace(s)
	if len(s) <= n {
		return s
	}
	return s[:n] + "…"
}
