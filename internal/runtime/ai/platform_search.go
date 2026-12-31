package ai

import (
	"context"
	"fmt"
	"sort"
	"strings"
	"sync"

	"kaizengo/internal/runtime/engine"
	"kaizengo/internal/runtime/shell"
)

const (
	catalogSearchMaxOps      = 80
	catalogSearchParallelism = 6
	catalogSearchPageSize    = 5
)

// catalogSearch performs a live quick-search (q=) across the caller's
// accessible list queries. It is the fallback for platform_search when the
// indexed search backend has no matches (models without search indexing, or
// an empty in-memory index after startup). Every per-model GraphQL query runs
// with the caller's context, so ACL and placement enforcement still apply.
func (s *Server) catalogSearch(ctx context.Context, query string, collections []string, limit int) ([]map[string]any, error) {
	if s.host == nil {
		return nil, fmt.Errorf("catalog search unavailable")
	}
	ops, err := engine.Catalog(ctx, s.host, "")
	if err != nil {
		return nil, err
	}
	// Warm the shared schema once before running per-model queries concurrently.
	if _, err := s.host.GQL.Schema(); err != nil {
		return nil, err
	}

	collectionFilter := map[string]bool{}
	for _, c := range collections {
		if c = strings.ToLower(strings.TrimSpace(c)); c != "" {
			collectionFilter[c] = true
		}
	}
	tokens := catalogSearchTokens(query)
	var matched, rest []catalogSearchCandidate
	for _, op := range ops {
		if op.Kind != engine.KindQuery || op.App == engine.GraphQLApp {
			continue
		}
		if !operationHasArg(op, "q") || !operationHasArg(op, "pageSize") {
			continue
		}
		if strings.HasSuffix(op.Name, "Count") || strings.HasSuffix(op.Name, "Groups") {
			continue
		}
		if len(op.ReturnFields) == 0 || hasRequiredOtherArg(op, "q", "pageSize") {
			continue
		}
		collection := catalogCollection(op)
		if len(collectionFilter) > 0 {
			if !collectionFilter[strings.ToLower(collection)] && !collectionFilter[strings.ToLower(op.App+"."+op.Name)] {
				continue
			}
		}
		haystack := strings.ToLower(op.App + "." + op.Name + " " + op.Model + " " + op.Description)
		score := 0
		for _, token := range tokens {
			if strings.Contains(haystack, token) {
				score++
			}
		}
		candidate := catalogSearchCandidate{op: op, score: score}
		if score > 0 {
			matched = append(matched, candidate)
		} else {
			rest = append(rest, candidate)
		}
	}
	sortCandidates := func(list []catalogSearchCandidate) {
		sort.SliceStable(list, func(i, j int) bool {
			if list[i].score != list[j].score {
				return list[i].score > list[j].score
			}
			if list[i].op.App != list[j].op.App {
				return list[i].op.App < list[j].op.App
			}
			return list[i].op.Name < list[j].op.Name
		})
	}
	sortCandidates(matched)
	sortCandidates(rest)

	// Prefer operations whose app/model/description matches the query; only
	// scan all remaining list queries when that yields nothing.
	passes := [][]catalogSearchCandidate{}
	if len(matched) > 0 {
		passes = append(passes, matched)
	}
	if len(rest) > 0 {
		passes = append(passes, rest)
	}
	firstErr := error(nil)
	for _, pass := range passes {
		if len(pass) > catalogSearchMaxOps {
			pass = pass[:catalogSearchMaxOps]
		}
		hits, passErr := s.runCatalogSearchPass(ctx, pass, query, tokens)
		if len(hits) > 0 {
			sort.SliceStable(hits, func(i, j int) bool {
				si, _ := hits[i]["score"].(float64)
				sj, _ := hits[j]["score"].(float64)
				if si != sj {
					return si > sj
				}
				ci, _ := hits[i]["collection"].(string)
				cj, _ := hits[j]["collection"].(string)
				if ci != cj {
					return ci < cj
				}
				ti, _ := hits[i]["title"].(string)
				tj, _ := hits[j]["title"].(string)
				return ti < tj
			})
			if limit > 0 && len(hits) > limit {
				hits = hits[:limit]
			}
			return hits, nil
		}
		if passErr != nil && firstErr == nil {
			firstErr = passErr
		}
	}
	return nil, firstErr
}

type catalogSearchCandidate struct {
	op    engine.Operation
	score int
}

func (s *Server) runCatalogSearchPass(ctx context.Context, candidates []catalogSearchCandidate, query string, tokens []string) ([]map[string]any, error) {
	if len(candidates) == 0 {
		return nil, nil
	}
	ex := shell.SchemaExecutor{Host: s.host}
	sem := make(chan struct{}, catalogSearchParallelism)
	var wg sync.WaitGroup
	var mu sync.Mutex
	var hits []map[string]any
	seen := map[string]bool{}
	var firstErr error

	for _, candidate := range candidates {
		candidate := candidate
		wg.Add(1)
		go func() {
			defer wg.Done()
			select {
			case sem <- struct{}{}:
				defer func() { <-sem }()
			case <-ctx.Done():
				return
			}
			op := candidate.op
			fields := catalogSearchFields(op)
			if len(fields) == 0 {
				return
			}
			doc := fmt.Sprintf("query($q: String!, $pageSize: Int) { %s(q: $q, pageSize: $pageSize) { %s } }",
				op.Field, strings.Join(fields, " "))
			data, err := ex.Exec(ctx, doc, map[string]any{"q": query, "pageSize": catalogSearchPageSize})
			mu.Lock()
			if err != nil {
				if firstErr == nil {
					firstErr = err
				}
				mu.Unlock()
				return
			}
			mu.Unlock()
			rows, _ := data[op.Field].([]any)
			collection := catalogCollection(op)
			for _, raw := range rows {
				record, ok := raw.(map[string]any)
				if !ok {
					continue
				}
				hit, ok := catalogRecordHit(op, collection, record, tokens)
				if !ok {
					continue
				}
				key := fmt.Sprint(hit["collection"]) + "\x00" + fmt.Sprint(hit["id"])
				mu.Lock()
				if !seen[key] {
					seen[key] = true
					hits = append(hits, hit)
				}
				mu.Unlock()
			}
		}()
	}
	wg.Wait()
	return hits, firstErr
}

func operationHasArg(op engine.Operation, name string) bool {
	for _, arg := range op.Args {
		if arg.Name == name {
			return true
		}
	}
	return false
}

func hasRequiredOtherArg(op engine.Operation, skip ...string) bool {
	for _, arg := range op.Args {
		if !arg.Required {
			continue
		}
		ignored := false
		for _, name := range skip {
			if arg.Name == name {
				ignored = true
				break
			}
		}
		if !ignored {
			return true
		}
	}
	return false
}

func catalogCollection(op engine.Operation) string {
	if strings.TrimSpace(op.Model) != "" {
		return op.App + "." + op.Model
	}
	return op.App + "." + op.Name
}

var catalogSearchPreferredFields = []string{
	"id", "name", "title", "code", "label", "email", "subject", "number", "message", "description", "notes",
}

func catalogSearchFields(op engine.Operation) []string {
	available := map[string]bool{}
	for _, field := range op.ReturnFields {
		available[field] = true
	}
	fields := make([]string, 0, 8)
	seen := map[string]bool{}
	add := func(name string) {
		if len(fields) >= 8 || seen[name] || !available[name] {
			return
		}
		seen[name] = true
		fields = append(fields, name)
	}
	for _, name := range catalogSearchPreferredFields {
		add(name)
	}
	for _, name := range op.ReturnFields {
		if len(fields) >= 8 {
			break
		}
		if isAuditOrRelationList(name) {
			continue
		}
		add(name)
	}
	if len(fields) == 0 && len(op.ReturnFields) > 0 {
		fields = append(fields, op.ReturnFields[0])
	}
	return fields
}

func isAuditOrRelationList(name string) bool {
	switch name {
	case "orgId", "authorId", "createdAt", "updatedAt", "deleted", "organization", "modifiedAt":
		return true
	}
	return strings.HasSuffix(name, "Ids")
}

func catalogRecordHit(op engine.Operation, collection string, record map[string]any, tokens []string) (map[string]any, bool) {
	id := strings.TrimSpace(fmt.Sprint(record["id"]))
	if id == "" || id == "<nil>" {
		return nil, false
	}
	title := ""
	snippetParts := make([]string, 0, 4)
	titleKeys := map[string]bool{
		"name": true, "title": true, "code": true, "label": true, "email": true,
		"subject": true, "number": true, "message": true, "description": true, "notes": true,
	}
	for _, key := range append([]string(nil), catalogSearchPreferredFields...) {
		if key == "id" {
			continue
		}
		value, ok := record[key]
		if !ok || value == nil {
			continue
		}
		text := strings.TrimSpace(fmt.Sprint(value))
		if text == "" || text == "<nil>" {
			continue
		}
		if title == "" && titleKeys[key] {
			title = text
			continue
		}
		if len(snippetParts) < 4 {
			snippetParts = append(snippetParts, key+"="+text)
		}
	}
	if title == "" {
		for _, key := range sortedRecordKeys(record) {
			if key == "id" || isAuditOrRelationList(key) {
				continue
			}
			if text := strings.TrimSpace(fmt.Sprint(record[key])); text != "" && text != "<nil>" {
				title = text
				break
			}
		}
	}
	if title == "" {
		title = id
	}
	snippet := strings.Join(snippetParts, " · ")
	combined := strings.ToLower(title + " " + snippet)
	score := 0.0
	if len(tokens) > 0 {
		matched := 0
		for _, token := range tokens {
			if strings.Contains(combined, token) {
				matched++
			}
		}
		score = float64(matched) / float64(len(tokens))
	}
	if strings.Contains(combined, strings.ToLower(op.Model)) && op.Model != "" {
		score += 0.05
	}
	return map[string]any{
		"id":         id,
		"collection": collection,
		"title":      clipText(title, 120),
		"snippet":    clipText(snippet, 240),
		"score":      score,
	}, true
}

func sortedRecordKeys(record map[string]any) []string {
	keys := make([]string, 0, len(record))
	for key := range record {
		keys = append(keys, key)
	}
	sort.Strings(keys)
	return keys
}

func catalogSearchTokens(query string) []string {
	parts := strings.FieldsFunc(strings.ToLower(query), func(r rune) bool {
		return !(r >= 'a' && r <= 'z') && !(r >= '0' && r <= '9') && r != '_'
	})
	seen := map[string]bool{}
	out := make([]string, 0, len(parts))
	for _, part := range parts {
		if len(part) < 2 || seen[part] {
			continue
		}
		seen[part] = true
		out = append(out, part)
	}
	if len(out) == 0 && strings.TrimSpace(query) != "" {
		out = append(out, strings.ToLower(strings.TrimSpace(query)))
	}
	return out
}
