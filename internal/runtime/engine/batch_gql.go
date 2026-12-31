package engine

import (
	"context"
	"encoding/json"
	"fmt"
	"strconv"
	"strings"

	"kaizengo/internal/domain/appspec"
	"kaizengo/internal/host/module"
	"kaizengo/internal/platform/postgres"
	sdkgql "kaizengo/internal/runtime/gql"
	"kaizengo/internal/runtime/progress"

	"github.com/graphql-go/graphql"
)

type batchChangeRequest struct {
	key   string
	field string
	args  any
}

type batchChangeDone struct {
	app  string
	op   *opEntry
	args map[string]any
	out  any
}

// RegisterBatchAPI adds the generic atomic batch mutation. Every registered
// CQRS command (and generic model CRUD mutation) is callable inside one
// Postgres transaction via its GraphQL field name.
func RegisterBatchAPI(host *module.Host) {
	changeInput := graphql.NewInputObject(graphql.InputObjectConfig{
		Name: "PlatformSaveChange",
		Fields: graphql.InputObjectConfigFieldMap{
			"key":   &graphql.InputObjectFieldConfig{Type: graphql.String},
			"field": &graphql.InputObjectFieldConfig{Type: graphql.NewNonNull(graphql.String)},
			"args":  &graphql.InputObjectFieldConfig{Type: graphql.String},
		},
	})
	host.GQL.RegisterMutation("platformSaveBatch", &graphql.Field{
		Type: graphql.NewNonNull(graphql.String),
		Description: "Run a list of command mutations inside one Postgres transaction; " +
			"args is JSON and may reference earlier results with {\"$ref\":\"key.id\"}.",
		Args: graphql.FieldConfigArgument{
			"changes": &graphql.ArgumentConfig{
				Type: graphql.NewNonNull(graphql.NewList(graphql.NewNonNull(changeInput))),
			},
		},
		Resolve: func(p graphql.ResolveParams) (any, error) {
			pr, err := sdkgql.RequirePrincipal(p)
			if err != nil {
				return nil, err
			}
			raw, _ := p.Args["changes"].([]any)
			return saveBatch(p.Context, host, pr.OrgID, pr.UserID, raw)
		},
	})
}

func saveBatch(
	ctx context.Context,
	host *module.Host,
	orgID string,
	userID string,
	raw []any,
) (string, error) {
	requests, err := parseBatchChanges(raw)
	if err != nil {
		return "", err
	}
	if len(requests) == 0 {
		return "{}", nil
	}

	ops := make([]*opEntry, len(requests))
	for i, req := range requests {
		op, err := batchCommandOp(host, req.field)
		if err != nil {
			return "", fmt.Errorf("change %d (%s): %w", i+1, req.field, err)
		}
		if err := authorizeOp(ctx, op, Call{OrgID: orgID, UserID: userID}); err != nil {
			return "", fmt.Errorf("change %d (%s): %w", i+1, req.field, err)
		}
		ops[i] = op
	}

	total := len(requests)
	progress.Report(ctx, progress.Event{Phase: progress.PhaseBatchStart, Total: total})

	db, err := postgres.FromHost(host)
	if err != nil {
		return "", err
	}
	if db.Pool() == nil {
		return "", fmt.Errorf("batch save: postgres pool unavailable")
	}
	tx, err := db.Pool().Begin(ctx)
	if err != nil {
		return "", fmt.Errorf("batch save: begin transaction: %w", err)
	}
	committed := false
	defer func() {
		if !committed {
			_ = tx.Rollback(context.Background())
		}
	}()

	txCtx := WithTx(ctx, tx)
	results := make(map[string]any, len(requests))
	done := make([]batchChangeDone, 0, len(requests))
	for i, req := range requests {
		if err := ctx.Err(); err != nil {
			progress.Report(ctx, progress.Event{
				Phase: progress.PhaseBatchFailed, Index: i + 1, Completed: i, Total: total,
				Field: req.field, Key: req.key, Error: err.Error(),
			})
			return "", fmt.Errorf("batch save cancelled before change %d: %w", i+1, err)
		}
		progress.Report(ctx, progress.Event{
			Phase: progress.PhaseBatchChange, Index: i + 1, Completed: i, Total: total,
			Field: req.field, Key: req.key,
		})
		op := ops[i]
		fail := func(err error) (string, error) {
			progress.Report(ctx, progress.Event{
				Phase: progress.PhaseBatchFailed, Index: i + 1, Completed: i, Total: total,
				Field: req.field, Key: req.key, Error: err.Error(),
			})
			return "", fmt.Errorf("change %d (%s) failed; batch rolled back with no changes applied: %w", i+1, req.field, err)
		}
		resolved, err := resolveBatchValue(req.args, results)
		if err != nil {
			return fail(err)
		}
		args, err := batchArgsMap(resolved)
		if err != nil {
			return fail(err)
		}
		args = normalizeBatchArgs(host, op, args)
		out, err := op.fn(WithActor(txCtx, userID), orgID, userID, args)
		if err != nil {
			return fail(err)
		}
		key := strings.TrimSpace(req.key)
		if key == "" {
			key = strconv.Itoa(i)
		}
		results[key] = out
		done = append(done, batchChangeDone{app: op.app, op: op, args: args, out: out})
		progress.Report(ctx, progress.Event{
			Phase: progress.PhaseBatchChangeDone, Index: i + 1, Completed: i + 1, Total: total,
			Field: req.field, Key: req.key,
		})
	}
	progress.Report(ctx, progress.Event{Phase: progress.PhaseBatchCommit, Completed: total, Total: total})
	if err := tx.Commit(ctx); err != nil {
		progress.Report(ctx, progress.Event{
			Phase: progress.PhaseBatchFailed, Completed: total, Total: total, Error: err.Error(),
		})
		return "", fmt.Errorf("batch save: commit: %w", err)
	}
	committed = true
	progress.Report(ctx, progress.Event{Phase: progress.PhaseBatchDone, Completed: total, Total: total})

	for _, item := range done {
		notifyOpDone(ctx, host, item.app, item.op, Call{OrgID: orgID, UserID: userID}, item.args, item.out)
	}
	data, err := json.Marshal(results)
	if err != nil {
		return "", fmt.Errorf("batch save: encode results: %w", err)
	}
	return string(data), nil
}

func parseBatchChanges(raw []any) ([]batchChangeRequest, error) {
	out := make([]batchChangeRequest, 0, len(raw))
	for i, item := range raw {
		entry, ok := item.(map[string]any)
		if !ok {
			return nil, fmt.Errorf("change %d: invalid input", i+1)
		}
		field, _ := entry["field"].(string)
		field = strings.TrimSpace(field)
		if field == "" {
			return nil, fmt.Errorf("change %d: field is required", i+1)
		}
		key, _ := entry["key"].(string)
		args, err := parseBatchArgs(entry["args"])
		if err != nil {
			return nil, fmt.Errorf("change %d (%s): %w", i+1, field, err)
		}
		out = append(out, batchChangeRequest{key: key, field: field, args: args})
	}
	return out, nil
}

func parseBatchArgs(raw any) (any, error) {
	switch value := raw.(type) {
	case nil:
		return map[string]any{}, nil
	case string:
		text := strings.TrimSpace(value)
		if text == "" {
			return map[string]any{}, nil
		}
		var parsed any
		if err := json.Unmarshal([]byte(text), &parsed); err != nil {
			return nil, fmt.Errorf("invalid args JSON: %w", err)
		}
		return parsed, nil
	case map[string]any:
		return value, nil
	default:
		return nil, fmt.Errorf("args must be a JSON object string")
	}
}

func batchCommandOp(host *module.Host, field string) (*opEntry, error) {
	if strings.Contains(field, ".") {
		app, name, err := splitRef(field)
		if err != nil {
			return nil, err
		}
		opMu.RLock()
		op := opTable[opKey(host, app, name)]
		opMu.RUnlock()
		if op == nil || op.kind != KindCommand {
			return nil, fmt.Errorf("unknown command %q", field)
		}
		return op, nil
	}
	opMu.RLock()
	op := gqlOpAliases[gqlAliasKey(host, field)]
	opMu.RUnlock()
	if op == nil || op.kind != KindCommand {
		return nil, fmt.Errorf("unknown command %q", field)
	}
	return op, nil
}

func batchArgsMap(value any) (map[string]any, error) {
	if value == nil {
		return map[string]any{}, nil
	}
	if args, ok := value.(map[string]any); ok {
		return args, nil
	}
	return nil, fmt.Errorf("args must resolve to a JSON object")
}

func resolveBatchValue(value any, results map[string]any) (any, error) {
	switch typed := value.(type) {
	case map[string]any:
		if ref, ok := typed["$ref"].(string); ok && len(typed) == 1 {
			return lookupBatchRef(ref, results)
		}
		out := make(map[string]any, len(typed))
		for key, item := range typed {
			resolved, err := resolveBatchValue(item, results)
			if err != nil {
				return nil, err
			}
			out[key] = resolved
		}
		return out, nil
	case []any:
		out := make([]any, len(typed))
		for i, item := range typed {
			resolved, err := resolveBatchValue(item, results)
			if err != nil {
				return nil, err
			}
			out[i] = resolved
		}
		return out, nil
	default:
		return value, nil
	}
}

func lookupBatchRef(ref string, results map[string]any) (any, error) {
	parts := strings.Split(strings.TrimSpace(ref), ".")
	if len(parts) == 0 || parts[0] == "" {
		return nil, fmt.Errorf("invalid $ref %q", ref)
	}
	current, ok := results[parts[0]]
	if !ok {
		return nil, fmt.Errorf("$ref %q: missing result %q", ref, parts[0])
	}
	for _, part := range parts[1:] {
		switch value := current.(type) {
		case Record:
			next, exists := value[part]
			if !exists {
				return nil, fmt.Errorf("$ref %q: missing field %q", ref, part)
			}
			current = next
		case map[string]any:
			next, exists := value[part]
			if !exists {
				return nil, fmt.Errorf("$ref %q: missing field %q", ref, part)
			}
			current = next
		default:
			return nil, fmt.Errorf("$ref %q: cannot traverse %q", ref, part)
		}
	}
	return current, nil
}

// normalizeBatchArgs restores integer/bool types lost by JSON decoding for
// explicitly typed custom command arguments.
func normalizeBatchArgs(host *module.Host, op *opEntry, args map[string]any) map[string]any {
	app, ok := AppFromHost(host, op.app)
	if !ok {
		return args
	}
	cmd, ok := commandByName(app.Spec(), op.name)
	if !ok || len(cmd.Args) == 0 {
		return args
	}
	out := make(map[string]any, len(args))
	for key, value := range args {
		out[key] = value
	}
	for _, f := range cmd.Args {
		value, exists := out[f.Name]
		if !exists {
			continue
		}
		switch f.CanonicalType() {
		case appspec.TypeInt:
			if n, ok := asInt(value); ok {
				out[f.Name] = n
			}
		case appspec.TypeBool:
			if text, ok := value.(string); ok {
				out[f.Name] = strings.EqualFold(strings.TrimSpace(text), "true") || text == "1"
			}
		}
	}
	return out
}
