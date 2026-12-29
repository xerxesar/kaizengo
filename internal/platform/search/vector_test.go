package search

import (
	"context"
	"testing"
)

func TestMemoryBackendQueryVectorAndMetadata(t *testing.T) {
	prev := backend
	t.Cleanup(func() {
		mu.Lock()
		backend = prev
		mu.Unlock()
		mwMu.Lock()
		queryMiddlewares = nil
		mwMu.Unlock()
	})
	mu.Lock()
	backend = newMemoryBackend()
	mu.Unlock()
	mwMu.Lock()
	queryMiddlewares = nil
	mwMu.Unlock()

	ctx := context.Background()
	docs := []Document{
		{
			ID: "a", Collection: "knowledge", OrgID: "org1", Title: "Alpha", Body: "alpha document",
			Fields:    map[string]string{"source": "docs/a.md", "route": "/a/"},
			Embedding: []float32{1, 0},
		},
		{
			ID: "b", Collection: "knowledge", OrgID: "org1", Title: "Beta", Body: "beta document",
			Fields:    map[string]string{"source": "docs/b.md", "route": "/b/"},
			Embedding: []float32{0, 1},
		},
		{
			ID: "other", Collection: "knowledge", OrgID: "org2", Title: "Other org", Body: "alpha",
			Embedding: []float32{1, 0},
		},
	}
	for _, doc := range docs {
		if err := Upsert(ctx, doc); err != nil {
			t.Fatal(err)
		}
	}

	hits, err := QueryVector(ctx, "org1", []float32{1, 0}, []string{"knowledge"}, 5)
	if err != nil {
		t.Fatal(err)
	}
	if len(hits) == 0 || hits[0].ID != "a" {
		t.Fatalf("vector hits = %#v, want first doc a", hits)
	}
	if hits[0].Body != "alpha document" || hits[0].Fields["source"] != "docs/a.md" {
		t.Fatalf("hit metadata = %#v", hits[0])
	}
	for _, hit := range hits {
		if hit.ID == "other" || hit.ID == "b" {
			t.Fatalf("unexpected hit %#v", hit)
		}
	}

	lexical, err := Query(ctx, "org1", "alpha", []string{"knowledge"}, 5)
	if err != nil {
		t.Fatal(err)
	}
	if len(lexical) != 1 || lexical[0].ID != "a" || lexical[0].Body != "alpha document" {
		t.Fatalf("lexical hits = %#v", lexical)
	}
	if lexical[0].Fields["route"] != "/a/" {
		t.Fatalf("lexical hit fields = %#v", lexical[0].Fields)
	}

	empty, err := QueryVector(ctx, "org1", nil, []string{"knowledge"}, 5)
	if err != nil || len(empty) != 0 {
		t.Fatalf("empty vector query = %#v, err=%v", empty, err)
	}
}

func TestMemoryBackendTokenizedQueryMatchesNaturalLanguage(t *testing.T) {
	prev := backend
	t.Cleanup(func() {
		mu.Lock()
		backend = prev
		mu.Unlock()
		mwMu.Lock()
		queryMiddlewares = nil
		mwMu.Unlock()
	})
	mu.Lock()
	backend = newMemoryBackend()
	mu.Unlock()
	mwMu.Lock()
	queryMiddlewares = nil
	mwMu.Unlock()

	ctx := context.Background()
	_ = Upsert(ctx, Document{
		ID: "mines", Collection: "knowledge", OrgID: "org1",
		Title:  "Mines app overview",
		Body:   "Add example data to the mines app with boreholes, logs, and samples.",
		Fields: map[string]string{"source": "apps/mines/app.yaml"},
	})
	_ = Upsert(ctx, Document{
		ID: "other", Collection: "knowledge", OrgID: "org1",
		Title: "Website hosting", Body: "Configure static site hosting.",
	})

	hits, err := Query(ctx, "org1", "add example data to mines app", []string{"knowledge"}, 5)
	if err != nil {
		t.Fatal(err)
	}
	if len(hits) != 1 || hits[0].ID != "mines" {
		t.Fatalf("natural-language query hits = %#v", hits)
	}
	if hits[0].Fields["source"] != "apps/mines/app.yaml" {
		t.Fatalf("hit metadata = %#v", hits[0].Fields)
	}
}
