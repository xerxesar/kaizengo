package ai

import (
	"context"
	"crypto/sha1"
	"crypto/sha256"
	"encoding/hex"
	"errors"
	"fmt"
	"io/fs"
	"os"
	"path/filepath"
	"sort"
	"strings"
	"sync"
	"time"

	"kaizengo/internal/domain/appspec"
	"kaizengo/internal/host/auth"
	"kaizengo/internal/host/module"
	"kaizengo/internal/platform/search"
	"kaizengo/internal/runtime/engine"
	"kaizengo/internal/runtime/shell"
)

const (
	knowledgeCollection   = "knowledge"
	knowledgeChunkChars   = 1200
	knowledgeChunkOverlap = 150
	knowledgeMaxQueryHits = 10
	knowledgeDefaultHits  = 6
	knowledgeMaxChunkOut  = 900
)

const knowledgeCorpusCacheTTL = 2 * time.Minute

var (
	knowledgeIndexMu    sync.Mutex
	knowledgeIndexedOrg = map[string]string{}
	knowledgeOrgDocIDs  = map[string]map[string]struct{}{}

	knowledgeCorpusMu    sync.Mutex
	knowledgeCorpusHost  *module.Host
	knowledgeCorpusDocs  []search.Document
	knowledgeCorpusUntil time.Time
)

type knowledgeMeta struct {
	app       string
	route     string
	updatedAt string
	source    string
	acl       string
}

// buildKnowledgeDocuments builds the curated, org-independent knowledge corpus:
// repo docs, app AI guidance/skills/workflows, and CLI manual pages.
func buildKnowledgeDocuments(host *module.Host) []search.Document {
	docs := make([]search.Document, 0, 128)
	appendDocsKnowledge(&docs)
	if host != nil {
		appendAppKnowledge(&docs, host)
	}
	appendManKnowledge(&docs)
	return docs
}

func cachedKnowledgeDocuments(host *module.Host) []search.Document {
	now := time.Now()
	knowledgeCorpusMu.Lock()
	defer knowledgeCorpusMu.Unlock()
	if knowledgeCorpusHost == host && now.Before(knowledgeCorpusUntil) && len(knowledgeCorpusDocs) > 0 {
		return knowledgeCorpusDocs
	}
	docs := buildKnowledgeDocuments(host)
	knowledgeCorpusHost = host
	knowledgeCorpusDocs = docs
	knowledgeCorpusUntil = now.Add(knowledgeCorpusCacheTTL)
	return docs
}

func appendDocsKnowledge(docs *[]search.Document) {
	root := findDocsDir()
	if root == "" {
		return
	}
	_ = filepath.WalkDir(root, func(path string, entry fs.DirEntry, err error) error {
		if err != nil || entry.IsDir() || !strings.HasSuffix(entry.Name(), ".md") {
			return nil
		}
		raw, readErr := os.ReadFile(path)
		if readErr != nil {
			return nil
		}
		text := string(raw)
		if strings.Contains(text, "<!-- legacy redirect stub -->") {
			return nil
		}
		rel, relErr := filepath.Rel(root, path)
		if relErr != nil {
			return nil
		}
		rel = filepath.ToSlash(rel)
		info, _ := entry.Info()
		updatedAt := ""
		if info != nil {
			updatedAt = info.ModTime().UTC().Format(time.RFC3339)
		}
		title := markdownTitle(text, strings.TrimSuffix(entry.Name(), ".md"))
		app := ""
		if strings.HasPrefix(rel, "apps/") {
			name := strings.TrimSuffix(strings.TrimPrefix(rel, "apps/"), ".md")
			if name != "index" && !strings.Contains(name, "/") {
				app = name
			}
		}
		meta := knowledgeMeta{
			app:       app,
			route:     docsRoute(rel),
			updatedAt: updatedAt,
			source:    "docs/" + rel,
			acl:       "authenticated",
		}
		appendKnowledgeChunks(docs, meta, title, text)
		return nil
	})
}

func appendAppKnowledge(docs *[]search.Document, host *module.Host) {
	names := make([]string, 0, len(host.Loaded))
	for _, manifest := range host.Loaded {
		names = append(names, manifest.Name)
	}
	sort.Strings(names)
	for _, name := range names {
		app, ok := engine.AppFromHost(host, name)
		if !ok {
			continue
		}
		spec := app.Spec()
		route := appSpecRoute(spec)
		updatedAt := appSpecUpdatedAt(name)
		meta := knowledgeMeta{
			app:       spec.Name,
			route:     route,
			updatedAt: updatedAt,
			acl:       "authenticated",
		}

		title := strings.TrimSpace(spec.Title)
		if title == "" {
			title = spec.Name
		}
		meta.source = "apps/" + spec.Name + "/app.yaml"
		appendKnowledgeChunks(docs, meta, fmt.Sprintf("App %s overview", title), formatAppOverview(spec))
		if hasAppAISpecContent(spec.AI) {
			meta.source = "apps/" + spec.Name + "/app.yaml#ai"
			appendKnowledgeChunks(docs, meta, fmt.Sprintf("App %s AI guidance", title), formatAppAISpec(spec.AI))
		}
		for _, skill := range spec.AI.Skills {
			if strings.TrimSpace(skill.Name) == "" {
				continue
			}
			meta.source = "apps/" + spec.Name + "/app.yaml#ai.skills." + skill.Name
			title := fmt.Sprintf("Skill %s.%s", spec.Name, skill.Name)
			body := formatAppSkill(skill)
			appendKnowledgeChunks(docs, meta, title, body)
		}
		for _, workflow := range spec.Workflows {
			if strings.TrimSpace(workflow.Name) == "" {
				continue
			}
			meta.source = "apps/" + spec.Name + "/app.yaml#workflows." + workflow.Name
			title := fmt.Sprintf("Workflow %s.%s", spec.Name, workflow.Name)
			appendKnowledgeChunks(docs, meta, title, formatWorkflowSpec(workflow))
		}
	}
}

func appendManKnowledge(docs *[]search.Document) {
	for _, page := range shell.ManualPages() {
		meta := knowledgeMeta{
			app:    "platform",
			route:  "/guides/cli/",
			source: "man:" + page.Topic,
			acl:    "authenticated",
		}
		appendKnowledgeChunks(docs, meta, "CLI manual: "+page.Topic, page.Body)
	}
}

func appendKnowledgeChunks(docs *[]search.Document, meta knowledgeMeta, title, body string) {
	chunks := chunkKnowledgeText(body, knowledgeChunkChars, knowledgeChunkOverlap)
	if len(chunks) == 0 {
		return
	}
	for index, chunk := range chunks {
		sum := sha1.Sum([]byte(meta.source + "#" + fmt.Sprint(index)))
		docTitle := title
		if len(chunks) > 1 {
			docTitle = fmt.Sprintf("%s (%d/%d)", title, index+1, len(chunks))
		}
		fields := map[string]string{
			"app":       meta.app,
			"route":     meta.route,
			"updatedAt": meta.updatedAt,
			"source":    meta.source,
			"acl":       meta.acl,
			"chunk":     fmt.Sprintf("%d/%d", index+1, len(chunks)),
		}
		*docs = append(*docs, search.Document{
			ID:         "knowledge:" + hex.EncodeToString(sum[:]),
			Collection: knowledgeCollection,
			Title:      docTitle,
			Body:       chunk,
			Fields:     fields,
		})
	}
}

func ensureKnowledgeIndexed(ctx context.Context, host *module.Host, orgID string) error {
	if strings.TrimSpace(orgID) == "" {
		return errors.New("knowledge index requires an organization")
	}
	base := cachedKnowledgeDocuments(host)
	corpusHash := knowledgeCorpusHash(base)

	knowledgeIndexMu.Lock()
	defer knowledgeIndexMu.Unlock()
	if knowledgeIndexedOrg[orgID] == corpusHash {
		return nil
	}

	previous := knowledgeOrgDocIDs[orgID]
	current := make(map[string]struct{}, len(base))
	docsToIndex := make([]search.Document, 0, len(base))
	for _, baseDoc := range base {
		doc := baseDoc
		doc.OrgID = orgID
		current[doc.ID] = struct{}{}
		docsToIndex = append(docsToIndex, doc)
	}
	_ = search.UpsertBatch(ctx, docsToIndex)
	for id := range previous {
		if _, keep := current[id]; !keep {
			_ = search.Delete(ctx, knowledgeCollection, orgID, id)
		}
	}
	knowledgeOrgDocIDs[orgID] = current
	knowledgeIndexedOrg[orgID] = corpusHash
	return nil
}

func knowledgeCorpusHash(docs []search.Document) string {
	h := sha256.New()
	for _, doc := range docs {
		_, _ = h.Write([]byte(doc.ID))
		_, _ = h.Write([]byte(doc.Title))
		_, _ = h.Write([]byte(doc.Body))
		keys := make([]string, 0, len(doc.Fields))
		for key := range doc.Fields {
			keys = append(keys, key)
		}
		sort.Strings(keys)
		for _, key := range keys {
			_, _ = h.Write([]byte(key))
			_, _ = h.Write([]byte(doc.Fields[key]))
		}
	}
	return hex.EncodeToString(h.Sum(nil))
}

func (s *Server) execKnowledgeSearch(ctx context.Context, input map[string]any) toolOutput {
	query := strings.TrimSpace(stringValue(input["query"]))
	if query == "" {
		return toolError("knowledge_search requires a non-empty `query`")
	}
	if s.host == nil {
		return toolError("knowledge search is unavailable")
	}
	principal, ok := auth.PrincipalFrom(ctx)
	if !ok {
		return toolError("knowledge search requires an authenticated user")
	}
	limit := intValue(input["limit"], knowledgeDefaultHits)
	if limit < 1 {
		limit = knowledgeDefaultHits
	}
	if limit > knowledgeMaxQueryHits {
		limit = knowledgeMaxQueryHits
	}

	if err := ensureKnowledgeIndexed(ctx, s.host, principal.OrgID); err != nil {
		return toolError("knowledge search failed: " + err.Error())
	}
	hits, err := search.Query(ctx, principal.OrgID, query, []string{knowledgeCollection}, limit*2)
	if err != nil {
		return toolError("knowledge search failed: " + err.Error())
	}

	accessible := accessibleAppsForContext(ctx, s.host)
	rows := make([]map[string]any, 0, limit)
	var out strings.Builder
	fmt.Fprintf(&out, "Knowledge results for %q (cite the source in your answer):\n", query)
	for _, hit := range hits {
		if len(rows) >= limit {
			break
		}
		app := hit.Fields["app"]
		if app != "" && app != "platform" && !accessible[app] {
			continue
		}
		content := strings.TrimSpace(hit.Body)
		if content == "" {
			content = strings.TrimSpace(hit.Snippet)
		}
		content = clipText(content, knowledgeMaxChunkOut)
		source := hit.Fields["source"]
		route := hit.Fields["route"]
		updatedAt := hit.Fields["updatedAt"]
		acl := hit.Fields["acl"]
		index := len(rows) + 1
		fmt.Fprintf(&out, "[%d] %s\n", index, hit.Title)
		fmt.Fprintf(&out, "    Source: %s", source)
		if route != "" {
			fmt.Fprintf(&out, " | Route: %s", route)
		}
		if app != "" {
			fmt.Fprintf(&out, " | App: %s", app)
		}
		if updatedAt != "" {
			fmt.Fprintf(&out, " | Updated: %s", updatedAt)
		}
		if acl != "" {
			fmt.Fprintf(&out, " | ACL: %s", acl)
		}
		out.WriteString("\n")
		if content != "" {
			for _, line := range strings.Split(content, "\n") {
				out.WriteString("    ")
				out.WriteString(line)
				out.WriteString("\n")
			}
		}
		rows = append(rows, map[string]any{
			"title":     hit.Title,
			"source":    source,
			"route":     route,
			"app":       app,
			"updatedAt": updatedAt,
			"acl":       acl,
			"content":   content,
			"score":     hit.Score,
		})
	}
	if len(rows) == 0 {
		out.WriteString("(no matching knowledge entries; try shorter keywords, or proceed with platform tools instead of retrying knowledge_search repeatedly)")
	}
	return toolOutput{
		OK:     true,
		Output: truncateText(strings.TrimRight(out.String(), "\n"), maxToolOutputChars),
		Data:   rows,
	}
}

func accessibleAppsForContext(ctx context.Context, host *module.Host) map[string]bool {
	out := map[string]bool{}
	data := collectRuntimeContext(ctx, host, "")
	for name := range data.apps {
		out[name] = true
	}
	return out
}

func findDocsDir() string {
	dir, err := os.Getwd()
	if err != nil {
		return ""
	}
	for i := 0; i < 8; i++ {
		candidate := filepath.Join(dir, "docs")
		if info, statErr := os.Stat(candidate); statErr == nil && info.IsDir() {
			return candidate
		}
		parent := filepath.Dir(dir)
		if parent == dir {
			break
		}
		dir = parent
	}
	return ""
}

func markdownTitle(content, fallback string) string {
	for _, line := range strings.Split(content, "\n") {
		line = strings.TrimSpace(line)
		if strings.HasPrefix(line, "# ") {
			return strings.TrimSpace(strings.TrimPrefix(line, "# "))
		}
	}
	return fallback
}

func docsRoute(rel string) string {
	route := strings.TrimSuffix(filepath.ToSlash(rel), ".md")
	if route == "index" {
		return "/"
	}
	if strings.HasSuffix(route, "/index") {
		route = strings.TrimSuffix(route, "/index")
	}
	return "/" + route + "/"
}

func appSpecRoute(spec appspec.AppSpec) string {
	route := strings.TrimSpace(spec.Nav.Route)
	if route == "" {
		route = spec.Name
	}
	return "/app/" + strings.Trim(route, "/")
}

func appSpecUpdatedAt(app string) string {
	info, err := os.Stat(filepath.Join("apps", app, "app.yaml"))
	if err != nil {
		return ""
	}
	return info.ModTime().UTC().Format(time.RFC3339)
}

func formatAppOverview(spec appspec.AppSpec) string {
	var b strings.Builder
	if text := strings.TrimSpace(spec.Title); text != "" {
		fmt.Fprintf(&b, "Title: %s\n", text)
	}
	if text := strings.TrimSpace(spec.Summary); text != "" {
		fmt.Fprintf(&b, "Summary: %s\n", text)
	}
	fmt.Fprintf(&b, "Route: %s\n", appSpecRoute(spec))

	if len(spec.Models) > 0 {
		b.WriteString("Models:\n")
		for _, model := range spec.Models {
			fields := make([]string, 0, 8)
			for _, field := range model.Fields {
				if len(fields) >= 8 || strings.TrimSpace(field.Name) == "" {
					break
				}
				fields = append(fields, field.Name)
			}
			line := "- " + model.Name
			if len(fields) > 0 {
				line += " (" + strings.Join(fields, ", ") + ")"
			}
			b.WriteString(line)
			b.WriteString("\n")
		}
	}
	queries := make([]string, 0, len(spec.Queries))
	for _, query := range spec.Queries {
		if strings.TrimSpace(query.Name) != "" {
			queries = append(queries, spec.Name+"."+query.Name)
		}
	}
	if len(queries) > 0 {
		fmt.Fprintf(&b, "Queries: %s\n", strings.Join(queries, ", "))
	}
	commands := make([]string, 0, len(spec.Commands))
	for _, command := range spec.Commands {
		if strings.TrimSpace(command.Name) != "" {
			commands = append(commands, spec.Name+"."+command.Name)
		}
	}
	if len(commands) > 0 {
		fmt.Fprintf(&b, "Commands: %s\n", strings.Join(commands, ", "))
	}
	return strings.TrimSpace(b.String())
}

func hasAppAISpecContent(spec appspec.AISpec) bool {
	return strings.TrimSpace(spec.Instructions) != "" ||
		len(spec.Guardrails) > 0 ||
		len(spec.Glossary) > 0 ||
		len(spec.Examples) > 0
}

func formatAppAISpec(spec appspec.AISpec) string {
	var b strings.Builder
	if text := strings.TrimSpace(spec.Instructions); text != "" {
		b.WriteString("Instructions:\n")
		b.WriteString(text)
		b.WriteString("\n")
	}
	if len(spec.Guardrails) > 0 {
		b.WriteString("Guardrails:\n")
		for _, item := range spec.Guardrails {
			b.WriteString("- ")
			b.WriteString(item)
			b.WriteString("\n")
		}
	}
	if len(spec.Glossary) > 0 {
		b.WriteString("Glossary:\n")
		keys := make([]string, 0, len(spec.Glossary))
		for key := range spec.Glossary {
			keys = append(keys, key)
		}
		sort.Strings(keys)
		for _, key := range keys {
			fmt.Fprintf(&b, "- %s: %s\n", key, spec.Glossary[key])
		}
	}
	if len(spec.Examples) > 0 {
		b.WriteString("Examples:\n")
		for _, item := range spec.Examples {
			b.WriteString("- ")
			b.WriteString(item)
			b.WriteString("\n")
		}
	}
	return strings.TrimSpace(b.String())
}

func formatAppSkill(skill appspec.AISkillSpec) string {
	var b strings.Builder
	if text := strings.TrimSpace(skill.Description); text != "" {
		b.WriteString("Description: ")
		b.WriteString(text)
		b.WriteString("\n")
	}
	if text := strings.TrimSpace(skill.When); text != "" {
		b.WriteString("When: ")
		b.WriteString(text)
		b.WriteString("\n")
	}
	if text := strings.TrimSpace(skill.Instructions); text != "" {
		b.WriteString("\n")
		b.WriteString(text)
	}
	return strings.TrimSpace(b.String())
}

func formatWorkflowSpec(workflow appspec.WorkflowSpec) string {
	var b strings.Builder
	if cmd := strings.TrimSpace(workflow.Trigger.Command); cmd != "" {
		fmt.Fprintf(&b, "Trigger: after command %s\n", cmd)
	}
	if schedule := strings.TrimSpace(workflow.Trigger.Schedule); schedule != "" {
		fmt.Fprintf(&b, "Trigger: schedule %s\n", schedule)
	}
	if len(workflow.Steps) > 0 {
		b.WriteString("Steps:\n")
		for _, step := range workflow.Steps {
			line := "- " + step.ID
			if step.Title != "" {
				line += " — " + step.Title
			}
			line += " [" + step.Kind() + "]"
			if step.Command != "" {
				line += " command=" + step.Command
			}
			if step.Query != "" {
				line += " query=" + step.Query
			}
			if step.Message != "" {
				line += " message=" + clipText(step.Message, 120)
			}
			if step.To != "" {
				line += " to=" + step.To
			}
			b.WriteString(line)
			b.WriteString("\n")
		}
	}
	return strings.TrimSpace(b.String())
}

// chunkKnowledgeText splits prose into overlapping chunks, preferring
// paragraph boundaries and keeping chunks under maxChars.
func chunkKnowledgeText(text string, maxChars, overlap int) []string {
	text = strings.TrimSpace(text)
	if text == "" {
		return nil
	}
	if maxChars <= 0 {
		maxChars = knowledgeChunkChars
	}
	if overlap < 0 {
		overlap = 0
	}

	units := make([]string, 0, 8)
	for _, paragraph := range strings.Split(text, "\n\n") {
		paragraph = strings.TrimSpace(paragraph)
		if paragraph == "" {
			continue
		}
		units = append(units, splitRunes(paragraph, maxChars)...)
	}

	chunks := make([]string, 0, 4)
	var current strings.Builder
	flush := func() string {
		chunk := strings.TrimSpace(current.String())
		current.Reset()
		if chunk != "" {
			chunks = append(chunks, chunk)
		}
		return chunk
	}

	for _, unit := range units {
		if current.Len() > 0 && runeLen(current.String())+2+runeLen(unit) > maxChars {
			previous := flush()
			if overlap > 0 {
				tail := tailRunes(previous, overlap)
				if tail != "" && runeLen(tail)+2+runeLen(unit) <= maxChars {
					current.WriteString(tail)
					current.WriteString("\n\n")
				}
			}
		} else if current.Len() > 0 {
			current.WriteString("\n\n")
		}
		current.WriteString(unit)
	}
	flush()
	return chunks
}

func runeLen(text string) int {
	return len([]rune(text))
}

func tailRunes(text string, count int) string {
	runes := []rune(strings.TrimSpace(text))
	if len(runes) <= count {
		return string(runes)
	}
	return string(runes[len(runes)-count:])
}

func splitRunes(text string, maxChars int) []string {
	runes := []rune(text)
	if len(runes) <= maxChars {
		return []string{text}
	}
	out := make([]string, 0, len(runes)/maxChars+1)
	for start := 0; start < len(runes); start += maxChars {
		end := start + maxChars
		if end > len(runes) {
			end = len(runes)
		}
		out = append(out, string(runes[start:end]))
	}
	return out
}
