package engine

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"strings"
	"time"

	"kaizengo/internal/domain/acl"
	"kaizengo/internal/host/auth"
	"kaizengo/internal/host/module"
	"kaizengo/internal/platform/history"
	sdkgql "kaizengo/internal/runtime/gql"

	"github.com/graphql-go/graphql"
)

const historyTimeLayout = time.RFC3339

// RegisterHistoryAPI adds global model record-history queries and mutations.
// Every engine model writes history automatically; no per-app registration.
func RegisterHistoryAPI(host *module.Host) {
	changeType := graphql.NewObject(graphql.ObjectConfig{
		Name: "RecordHistoryChange",
		Fields: graphql.Fields{
			"field": &graphql.Field{
				Type: graphql.NewNonNull(graphql.String),
				Resolve: func(p graphql.ResolveParams) (any, error) {
					return p.Source.(history.Change).Field, nil
				},
			},
			"from": &graphql.Field{
				Type:        graphql.String,
				Description: "Previous value as JSON; null when unset.",
				Resolve: func(p graphql.ResolveParams) (any, error) {
					return encodeHistoryValue(p.Source.(history.Change).From), nil
				},
			},
			"to": &graphql.Field{
				Type:        graphql.String,
				Description: "New value as JSON; null when unset.",
				Resolve: func(p graphql.ResolveParams) (any, error) {
					return encodeHistoryValue(p.Source.(history.Change).To), nil
				},
			},
		},
	})

	entryType := graphql.NewObject(graphql.ObjectConfig{
		Name: "RecordHistoryEntry",
		Fields: graphql.Fields{
			"id": &graphql.Field{
				Type: graphql.NewNonNull(graphql.ID),
				Resolve: func(p graphql.ResolveParams) (any, error) {
					return p.Source.(history.Entry).ID, nil
				},
			},
			"app": &graphql.Field{
				Type: graphql.NewNonNull(graphql.String),
				Resolve: func(p graphql.ResolveParams) (any, error) {
					return p.Source.(history.Entry).App, nil
				},
			},
			"model": &graphql.Field{
				Type: graphql.NewNonNull(graphql.String),
				Resolve: func(p graphql.ResolveParams) (any, error) {
					return p.Source.(history.Entry).Model, nil
				},
			},
			"recordId": &graphql.Field{
				Type: graphql.NewNonNull(graphql.ID),
				Resolve: func(p graphql.ResolveParams) (any, error) {
					return p.Source.(history.Entry).RecordID, nil
				},
			},
			"action": &graphql.Field{
				Type:        graphql.NewNonNull(graphql.String),
				Description: "create | update | delete",
				Resolve: func(p graphql.ResolveParams) (any, error) {
					return p.Source.(history.Entry).Action, nil
				},
			},
			"actorId": &graphql.Field{
				Type: graphql.NewNonNull(graphql.String),
				Resolve: func(p graphql.ResolveParams) (any, error) {
					return p.Source.(history.Entry).ActorID, nil
				},
			},
			"changes": &graphql.Field{
				Type: graphql.NewNonNull(graphql.NewList(graphql.NewNonNull(changeType))),
				Resolve: func(p graphql.ResolveParams) (any, error) {
					changes := p.Source.(history.Entry).Changes
					if changes == nil {
						changes = []history.Change{}
					}
					return changes, nil
				},
			},
			"reason": &graphql.Field{
				Type:        graphql.NewNonNull(graphql.String),
				Description: "Optional why note; editable only by the acting user.",
				Resolve: func(p graphql.ResolveParams) (any, error) {
					return p.Source.(history.Entry).Reason, nil
				},
			},
			"reasonUpdatedAt": &graphql.Field{
				Type: graphql.String,
				Resolve: func(p graphql.ResolveParams) (any, error) {
					updated := p.Source.(history.Entry).ReasonUpdatedAt
					if updated == nil {
						return nil, nil
					}
					return updated.UTC().Format(historyTimeLayout), nil
				},
			},
			"createdAt": &graphql.Field{
				Type: graphql.NewNonNull(graphql.String),
				Resolve: func(p graphql.ResolveParams) (any, error) {
					return p.Source.(history.Entry).CreatedAt.UTC().Format(historyTimeLayout), nil
				},
			},
			"relatedApp": &graphql.Field{
				Type:        graphql.String,
				Description: "Child app for propagated one-level related history entries.",
				Resolve: func(p graphql.ResolveParams) (any, error) {
					return optionalHistoryString(p.Source.(history.Entry).RelatedApp), nil
				},
			},
			"relatedModel": &graphql.Field{
				Type:        graphql.String,
				Description: "Child model for propagated one-level related history entries.",
				Resolve: func(p graphql.ResolveParams) (any, error) {
					return optionalHistoryString(p.Source.(history.Entry).RelatedModel), nil
				},
			},
			"relatedRecordId": &graphql.Field{
				Type:        graphql.ID,
				Description: "Child record id for propagated one-level related history entries.",
				Resolve: func(p graphql.ResolveParams) (any, error) {
					return optionalHistoryString(p.Source.(history.Entry).RelatedRecordID), nil
				},
			},
			"relatedLabel": &graphql.Field{
				Type:        graphql.String,
				Description: "Human label snapshot of the related child record.",
				Resolve: func(p graphql.ResolveParams) (any, error) {
					return optionalHistoryString(p.Source.(history.Entry).RelatedLabel), nil
				},
			},
		},
	})

	host.GQL.RegisterQuery("recordHistory", &graphql.Field{
		Type:        graphql.NewNonNull(graphql.NewList(graphql.NewNonNull(entryType))),
		Description: "Record change history for any model, newest first.",
		Args: graphql.FieldConfigArgument{
			"app":      &graphql.ArgumentConfig{Type: graphql.NewNonNull(graphql.String), Description: "Owning app name."},
			"model":    &graphql.ArgumentConfig{Type: graphql.NewNonNull(graphql.String), Description: "Model name."},
			"recordId": &graphql.ArgumentConfig{Type: graphql.NewNonNull(graphql.ID), Description: "Record id."},
			"limit":    &graphql.ArgumentConfig{Type: graphql.Int, Description: "Maximum entries (default 200)."},
		},
		Resolve: func(p graphql.ResolveParams) (any, error) {
			pr, err := sdkgql.RequirePrincipal(p)
			if err != nil {
				return nil, err
			}
			appName, _ := p.Args["app"].(string)
			modelName, _ := p.Args["model"].(string)
			recordID, _ := p.Args["recordId"].(string)
			limit, _ := p.Args["limit"].(int)
			appName = strings.TrimSpace(appName)
			modelName = strings.TrimSpace(modelName)
			if appName == "" || modelName == "" {
				return nil, fmt.Errorf("app and model are required")
			}
			if err := authorizeHistoryRecordRead(host, p.Context, pr.OrgID, appName, modelName, recordID); err != nil {
				return nil, err
			}
			parentAllowed, parentDenied, parentOk, err := historyFieldAccess(host, p.Context, pr.OrgID, appName, modelName)
			if err != nil {
				return nil, err
			}
			if !parentOk {
				return nil, auth.ErrForbidden
			}
			entries, err := history.List(p.Context, pr.OrgID, appName, modelName, strings.TrimSpace(recordID), limit)
			if err != nil {
				return nil, err
			}
			relatedAccess := map[string]historyRelatedAccess{}
			readableRecords := map[string]bool{}
			filtered := make([]history.Entry, 0, len(entries))
			for _, entry := range entries {
				if strings.TrimSpace(entry.RelatedModel) == "" {
					entry.Changes = filterHistoryChanges(entry.Changes, parentAllowed, parentDenied)
					filtered = append(filtered, entry)
					continue
				}
				access, err := resolveRelatedHistoryAccess(
					host, p.Context, pr.OrgID, appName, entry, relatedAccess, readableRecords,
				)
				if err != nil {
					return nil, err
				}
				if !access.readable {
					continue
				}
				entry.Changes = filterHistoryChanges(entry.Changes, access.allowed, access.denied)
				filtered = append(filtered, entry)
			}
			return filtered, nil
		},
	})

	host.GQL.RegisterMutation("updateRecordHistoryReason", &graphql.Field{
		Type:        graphql.NewNonNull(entryType),
		Description: "Set or edit the optional reason on a history entry; only its actor may edit.",
		Args: graphql.FieldConfigArgument{
			"id":     &graphql.ArgumentConfig{Type: graphql.NewNonNull(graphql.ID), Description: "History entry id."},
			"reason": &graphql.ArgumentConfig{Type: graphql.NewNonNull(graphql.String), Description: "Optional why note."},
		},
		Resolve: func(p graphql.ResolveParams) (any, error) {
			pr, err := sdkgql.RequirePrincipal(p)
			if err != nil {
				return nil, err
			}
			id, _ := p.Args["id"].(string)
			reason, _ := p.Args["reason"].(string)
			return history.UpdateReason(p.Context, pr.OrgID, id, pr.UserID, reason)
		},
	})
}

func authorizeHistoryRecordRead(
	host *module.Host,
	ctx context.Context,
	orgID, appName, modelName, recordID string,
) error {
	authz, err := sdkgql.LookupAuthorizer(host, acl.ServiceName)
	if err != nil || authz == nil {
		return nil
	}
	models, err := ModelsFromHost(host, appName)
	if err != nil || models == nil {
		return nil
	}
	svc, err := models.require(modelName)
	if err != nil || svc == nil {
		return nil
	}
	recordID = strings.TrimSpace(recordID)
	if recordID == "" {
		return nil
	}
	rec, err := svc.getRaw(ctx, recordID)
	if err != nil || str(rec["orgId"]) != orgID || boolVal(rec["deleted"]) {
		return nil
	}
	decision, err := authz.Can(ctx, acl.Check{
		OrgID: orgID, Resource: modelResource(appName, modelName), Action: acl.ActRead, Record: rec,
	})
	if err != nil {
		return err
	}
	if !decision.Allowed {
		return auth.ErrForbidden
	}
	return nil
}

type historyRelatedAccess struct {
	allowed map[string]struct{}
	denied  map[string]struct{}
	// modelReadable reports whether the user can read the related model at all.
	modelReadable bool
	// readable reports whether this specific related record may be shown.
	readable bool
}

func resolveRelatedHistoryAccess(
	host *module.Host,
	ctx context.Context,
	orgID, fallbackApp string,
	entry history.Entry,
	modelCache map[string]historyRelatedAccess,
	recordCache map[string]bool,
) (historyRelatedAccess, error) {
	relatedApp := strings.TrimSpace(entry.RelatedApp)
	if relatedApp == "" {
		relatedApp = fallbackApp
	}
	relatedModel := strings.TrimSpace(entry.RelatedModel)
	key := relatedApp + "." + relatedModel
	access, ok := modelCache[key]
	if !ok {
		allowed, denied, readable, err := historyFieldAccess(host, ctx, orgID, relatedApp, relatedModel)
		if err != nil {
			return historyRelatedAccess{}, err
		}
		access = historyRelatedAccess{allowed: allowed, denied: denied, modelReadable: readable}
		modelCache[key] = access
	}
	if !access.modelReadable {
		return historyRelatedAccess{}, nil
	}
	recordKey := key + "|" + strings.TrimSpace(entry.RelatedRecordID)
	recordReadable, ok := recordCache[recordKey]
	if !ok {
		err := authorizeHistoryRecordRead(host, ctx, orgID, relatedApp, relatedModel, entry.RelatedRecordID)
		if err != nil && !errors.Is(err, auth.ErrForbidden) {
			return historyRelatedAccess{}, err
		}
		recordReadable = err == nil
		recordCache[recordKey] = recordReadable
	}
	if !recordReadable {
		return access, nil
	}
	access.readable = true
	return access, nil
}

func historyFieldAccess(
	host *module.Host,
	ctx context.Context,
	orgID, appName, modelName string,
) (map[string]struct{}, map[string]struct{}, bool, error) {
	authz, err := sdkgql.LookupAuthorizer(host, acl.ServiceName)
	if err != nil || authz == nil {
		return nil, nil, true, nil
	}
	resource := modelResource(appName, modelName)
	decision, err := authz.Can(ctx, acl.Check{
		OrgID: orgID, Resource: resource, Action: acl.ActRead,
	})
	if err != nil {
		return nil, nil, false, err
	}
	if !decision.Allowed {
		return nil, nil, false, nil
	}
	deniedList, err := authz.DeniedFields(ctx, orgID, resource, acl.ActRead, nil)
	if err != nil {
		return nil, nil, false, err
	}
	denied := make(map[string]struct{}, len(deniedList))
	for _, field := range deniedList {
		if field != "" {
			denied[field] = struct{}{}
		}
	}
	if decision.FieldsRead == nil {
		return nil, denied, true, nil
	}
	allowed := make(map[string]struct{}, len(decision.FieldsRead))
	for _, field := range decision.FieldsRead {
		if field == acl.FieldsAll || field == acl.ResAll {
			return nil, denied, true, nil
		}
		allowed[field] = struct{}{}
	}
	return allowed, denied, true, nil
}

func filterHistoryChanges(
	changes []history.Change,
	allowed, denied map[string]struct{},
) []history.Change {
	out := make([]history.Change, 0, len(changes))
	for _, change := range changes {
		if _, blocked := denied[change.Field]; blocked {
			continue
		}
		if allowed != nil {
			if _, ok := allowed[change.Field]; !ok {
				continue
			}
		}
		out = append(out, change)
	}
	return out
}

func encodeHistoryValue(value any) any {
	if value == nil {
		return nil
	}
	raw, err := json.Marshal(value)
	if err != nil {
		return fmt.Sprint(value)
	}
	return string(raw)
}

func optionalHistoryString(value string) any {
	if strings.TrimSpace(value) == "" {
		return nil
	}
	return value
}
