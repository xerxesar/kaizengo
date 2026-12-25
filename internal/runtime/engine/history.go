package engine

import (
	"context"
	"fmt"
	"log/slog"
	"reflect"
	"sort"
	"strings"

	"kaizengo/internal/domain/appspec"
	"kaizengo/internal/host/auth"
	"kaizengo/internal/platform/displaylabel"
	"kaizengo/internal/platform/history"
)

type actorCtxKey struct{}

// WithActor binds the user id credited by history for writes started outside
// an authenticated HTTP request (workflows, jobs, batch operations).
func WithActor(ctx context.Context, userID string) context.Context {
	if ctx == nil {
		ctx = context.Background()
	}
	return context.WithValue(ctx, actorCtxKey{}, strings.TrimSpace(userID))
}

func actorID(ctx context.Context) string {
	if ctx == nil {
		return ""
	}
	if actor, ok := ctx.Value(actorCtxKey{}).(string); ok && actor != "" {
		return actor
	}
	if principal, ok := auth.PrincipalFrom(ctx); ok {
		return strings.TrimSpace(principal.UserID)
	}
	return ""
}

func (s *modelService) recordHistory(
	ctx context.Context,
	orgID, action, recordID, actor string,
	changes []history.Change,
) {
	if !s.model.HistoryEnabled() {
		return
	}
	s.appendHistory(ctx, history.Entry{
		OrgID:    orgID,
		App:      s.spec.Name,
		Model:    s.model.Name,
		RecordID: recordID,
		Action:   action,
		ActorID:  strings.TrimSpace(actor),
		Changes:  changes,
	})
}

func (s *modelService) appendHistory(ctx context.Context, entry history.Entry) {
	if _, err := history.Record(ctx, s.db(ctx), entry); err != nil {
		var hostLog *slog.Logger
		if s.host != nil {
			hostLog = s.host.Log
		}
		logHistoryError(hostLog, "record history failed", err,
			"app", entry.App, "model", entry.Model,
			"recordId", entry.RecordID, "action", entry.Action,
		)
	}
}

type relatedParentLink struct {
	childField  appspec.FieldSpec
	parentApp   string
	parentModel string
}

func (s *modelService) specForApp(appName string) (appspec.AppSpec, bool) {
	appName = strings.TrimSpace(appName)
	if appName == "" || appName == s.spec.Name {
		return s.spec, true
	}
	if s.host != nil {
		if target, ok := AppFromHost(s.host, appName); ok {
			return target.Spec(), true
		}
	}
	return appspec.AppSpec{}, false
}

func (s *modelService) relatedParentLinks() []relatedParentLink {
	var out []relatedParentLink
	for _, childField := range s.model.Fields {
		if childField.CanonicalType() != appspec.TypeMany2One || !childField.HistoryEnabled() {
			continue
		}
		ref, ok := childField.ResolveRelation(s.spec.Name)
		if !ok {
			continue
		}
		parentSpec, ok := s.specForApp(ref.App)
		if !ok {
			continue
		}
		parentModel, ok := modelByName(parentSpec, ref.Model)
		if !ok || !parentModel.HistoryEnabled() {
			continue
		}
		for _, parentField := range parentModel.Fields {
			if parentField.CanonicalType() != appspec.TypeOne2Many || !parentField.HistoryEnabled() {
				continue
			}
			if !strings.EqualFold(strings.TrimSpace(parentField.Inverse), childField.Name) {
				continue
			}
			targetRef, ok := parentField.ResolveRelation(ref.App)
			if !ok || targetRef.App != s.spec.Name || targetRef.Model != s.model.Name {
				continue
			}
			out = append(out, relatedParentLink{
				childField:  childField,
				parentApp:   ref.App,
				parentModel: ref.Model,
			})
		}
	}
	return out
}

func (s *modelService) recordRelatedParentHistory(
	ctx context.Context,
	orgID, action, childRecordID, actor string,
	before, after Record,
	changes []history.Change,
) {
	for _, entry := range s.relatedParentHistoryEntries(
		orgID, action, childRecordID, actor, before, after, changes,
	) {
		s.appendHistory(ctx, entry)
	}
}

func (s *modelService) relatedParentHistoryEntries(
	orgID, action, childRecordID, actor string,
	before, after Record,
	changes []history.Change,
) []history.Entry {
	if !s.model.HistoryEnabled() {
		return nil
	}
	labelRecord := after
	if action == history.ActionDelete {
		labelRecord = before
	}
	label := historySubjectLabel(labelRecord)
	var entries []history.Entry
	for _, link := range s.relatedParentLinks() {
		for _, parentID := range historyParentIDs(link, before, after) {
			entries = append(entries, history.Entry{
				OrgID:           orgID,
				App:             link.parentApp,
				Model:           link.parentModel,
				RecordID:        parentID,
				Action:          action,
				ActorID:         strings.TrimSpace(actor),
				Changes:         changes,
				RelatedApp:      s.spec.Name,
				RelatedModel:    s.model.Name,
				RelatedRecordID: childRecordID,
				RelatedLabel:    label,
			})
		}
	}
	return entries
}

func historyParentIDs(link relatedParentLink, before, after Record) []string {
	seen := map[string]struct{}{}
	add := func(rec Record) {
		if rec == nil {
			return
		}
		id := historyRecordID(rec[link.childField.Name])
		if id == "" {
			return
		}
		seen[id] = struct{}{}
	}
	add(before)
	add(after)
	out := make([]string, 0, len(seen))
	for id := range seen {
		out = append(out, id)
	}
	sort.Strings(out)
	return out
}

func historyRecordID(value any) string {
	if value == nil {
		return ""
	}
	text := strings.TrimSpace(fmt.Sprint(value))
	if text == "" || text == "<nil>" || text == "null" {
		return ""
	}
	return text
}

const maxHistoryLabelLength = 160

func historySubjectLabel(rec Record) string {
	if rec == nil {
		return ""
	}
	for _, key := range []string{"description", "displayName", "title", "label", "code", "name", "email"} {
		raw, ok := rec[key]
		if !ok {
			continue
		}
		text := displaylabel.Clean(fmt.Sprint(raw))
		if text == "" {
			continue
		}
		runes := []rune(text)
		if len(runes) > maxHistoryLabelLength {
			return string(runes[:maxHistoryLabelLength])
		}
		return text
	}
	return ""
}

func historyCreateChanges(model appspec.ModelSpec, rec Record) []history.Change {
	out := make([]history.Change, 0)
	for _, field := range model.Fields {
		if skipHistoryField(field) {
			continue
		}
		value := rec[field.Name]
		if historyEmptyValue(value) {
			continue
		}
		out = append(out, history.Change{Field: field.Name, To: value})
	}
	return out
}

func historyUpdateChanges(model appspec.ModelSpec, before, after Record) []history.Change {
	out := make([]history.Change, 0)
	for _, field := range model.Fields {
		if skipHistoryField(field) {
			continue
		}
		oldValue := before[field.Name]
		newValue := after[field.Name]
		if historyValuesEqual(oldValue, newValue) {
			continue
		}
		out = append(out, history.Change{Field: field.Name, From: oldValue, To: newValue})
	}
	return out
}

func historyDeleteChanges(model appspec.ModelSpec, rec Record) []history.Change {
	out := make([]history.Change, 0)
	for _, field := range model.Fields {
		if skipHistoryField(field) {
			continue
		}
		value := rec[field.Name]
		if historyEmptyValue(value) {
			continue
		}
		out = append(out, history.Change{Field: field.Name, From: value})
	}
	return out
}

func skipHistoryField(field appspec.FieldSpec) bool {
	if !field.HistoryEnabled() {
		return true
	}
	if field.CanonicalType() == appspec.TypeOne2Many {
		return true
	}
	return field.Computed()
}

func historyEmptyValue(value any) bool {
	if value == nil {
		return true
	}
	switch typed := value.(type) {
	case string:
		trimmed := strings.TrimSpace(typed)
		return trimmed == "" || trimmed == "<nil>" || trimmed == "null"
	case []string:
		return len(typed) == 0
	case []any:
		return len(typed) == 0
	case bool:
		return !typed
	case int:
		return typed == 0
	case int64:
		return typed == 0
	case float64:
		return typed == 0
	default:
		return false
	}
}

func historyValuesEqual(left, right any) bool {
	if historyEmptyValue(left) && historyEmptyValue(right) {
		return true
	}
	return reflect.DeepEqual(left, right)
}

func historyActor(ctx context.Context, primary string) string {
	if actor := strings.TrimSpace(primary); actor != "" {
		return actor
	}
	return actorID(ctx)
}

func logHistoryError(hostLog *slog.Logger, message string, err error, attrs ...any) {
	args := append(attrs, "err", err)
	if hostLog != nil {
		hostLog.Warn(message, args...)
		return
	}
	slog.Warn(message, args...)
}
