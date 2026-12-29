package ai

import (
	"context"
	"strings"
	"testing"
	"time"

	"kaizengo/internal/host/auth"
	"kaizengo/internal/host/module"
	"kaizengo/internal/platform/search"

	"github.com/go-chi/chi/v5"
)

func resetKnowledgeTestState(t *testing.T) {
	t.Helper()
	prev := search.BackendName()
	_ = prev
	search.Register(search.NewMemoryBackend())
	knowledgeIndexMu.Lock()
	knowledgeIndexedOrg = map[string]string{}
	knowledgeOrgDocIDs = map[string]map[string]struct{}{}
	knowledgeIndexMu.Unlock()
	knowledgeCorpusMu.Lock()
	knowledgeCorpusHost = nil
	knowledgeCorpusDocs = nil
	knowledgeCorpusUntil = time.Time{}
	knowledgeCorpusMu.Unlock()
	t.Cleanup(func() {
		search.Register(search.NewMemoryBackend())
		knowledgeIndexMu.Lock()
		knowledgeIndexedOrg = map[string]string{}
		knowledgeOrgDocIDs = map[string]map[string]struct{}{}
		knowledgeIndexMu.Unlock()
		knowledgeCorpusMu.Lock()
		knowledgeCorpusHost = nil
		knowledgeCorpusDocs = nil
		knowledgeCorpusUntil = time.Time{}
		knowledgeCorpusMu.Unlock()
	})
}

func TestChunkKnowledgeText(t *testing.T) {
	long := strings.Repeat("paragraph one. ", 40) + "\n\n" + strings.Repeat("paragraph two. ", 40)
	chunks := chunkKnowledgeText(long, 300, 40)
	if len(chunks) < 2 {
		t.Fatalf("chunks = %d, want multiple", len(chunks))
	}
	for _, chunk := range chunks {
		if runeLen(chunk) > 340 {
			t.Fatalf("chunk too long (%d): %q", runeLen(chunk), chunk)
		}
	}
	if !strings.Contains(strings.Join(chunks, "\n"), "paragraph one.") ||
		!strings.Contains(strings.Join(chunks, "\n"), "paragraph two.") {
		t.Fatalf("chunks lost content: %#v", chunks)
	}
	if chunks := chunkKnowledgeText("   ", 100, 10); len(chunks) != 0 {
		t.Fatalf("blank input should return no chunks: %#v", chunks)
	}
}

func TestBuildKnowledgeDocumentsIncludesMetadataAndSources(t *testing.T) {
	docs := buildKnowledgeDocuments(nil)
	if len(docs) == 0 {
		t.Fatal("expected curated knowledge documents")
	}

	var docPage, manPage bool
	for _, doc := range docs {
		if doc.Collection != knowledgeCollection || doc.ID == "" || doc.Body == "" {
			t.Fatalf("invalid knowledge doc: %#v", doc)
		}
		if doc.Fields["acl"] == "" || doc.Fields["source"] == "" {
			t.Fatalf("missing metadata: %#v", doc.Fields)
		}
		if doc.Fields["source"] == "docs/apps/ai.md" {
			docPage = true
			if doc.Fields["app"] != "ai" || doc.Fields["route"] != "/apps/ai/" || doc.Fields["updatedAt"] == "" {
				t.Fatalf("docs metadata = %#v", doc.Fields)
			}
		}
		if strings.HasPrefix(doc.Fields["source"], "man:") {
			manPage = true
		}
	}
	if !docPage {
		t.Fatalf("docs/apps/ai.md was not indexed; sample sources: %#v", docs[0].Fields)
	}
	if !manPage {
		t.Fatal("CLI manual pages were not indexed")
	}
}

func TestExecKnowledgeSearchReturnsCitedChunksAndEnforcesAppAccess(t *testing.T) {
	resetKnowledgeTestState(t)
	srv := &Server{host: module.NewHost(chi.NewRouter(), nil)}
	ctx := auth.WithPrincipal(context.Background(), &auth.Principal{UserID: "u1", OrgID: "org1"})

	out := srv.execTool(ctx, toolKnowledgeSearch, map[string]any{"query": "KaizenGo", "limit": 3})
	if !out.OK {
		t.Fatalf("knowledge_search failed: %#v", out)
	}
	rows, _ := out.Data.([]map[string]any)
	if len(rows) == 0 {
		t.Fatalf("expected knowledge hits, output: %s", out.Output)
	}
	if !strings.Contains(out.Output, "Source:") || !strings.Contains(out.Output, "Route:") {
		t.Fatalf("output missing citation metadata:\n%s", out.Output)
	}
	first := rows[0]
	for _, key := range []string{"source", "route", "updatedAt", "acl", "content"} {
		if first[key] == nil || first[key] == "" {
			t.Fatalf("row missing %q: %#v", key, first)
		}
	}

	// A document tagged with an inaccessible app must be filtered out of results.
	if err := search.Upsert(ctx, search.Document{
		ID: "knowledge:acl-probe", Collection: knowledgeCollection, OrgID: "org1",
		Title: "Secret app guidance", Body: "unique_acl_probe_token",
		Fields: map[string]string{
			"app": "secret", "source": "apps/secret/app.yaml#ai", "route": "/app/secret/",
			"updatedAt": "2026-01-01T00:00:00Z", "acl": "authenticated",
		},
	}); err != nil {
		t.Fatal(err)
	}
	filtered := srv.execTool(ctx, toolKnowledgeSearch, map[string]any{"query": "unique_acl_probe_token"})
	filteredRows, _ := filtered.Data.([]map[string]any)
	if len(filteredRows) != 0 {
		t.Fatalf("inaccessible app knowledge leaked: %#v", filteredRows)
	}

	if empty := srv.execTool(ctx, toolKnowledgeSearch, map[string]any{"query": " "}); empty.OK {
		t.Fatalf("empty query should fail: %#v", empty)
	}
}
