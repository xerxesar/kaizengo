package storage

import (
	"context"
	"errors"
	"strings"
	"time"

	"kaizengo/internal/host/module"
	pstorage "kaizengo/internal/platform/storage"
	"kaizengo/internal/platform/storage/s3"
	sdkgql "kaizengo/internal/runtime/gql"

	"github.com/graphql-go/graphql"
)

type storageTestResult struct {
	OK           bool
	BucketExists bool
	Error        string
}

func storageSettingsArgs() graphql.FieldConfigArgument {
	return graphql.FieldConfigArgument{
		"endpoint":       &graphql.ArgumentConfig{Type: graphql.String},
		"region":         &graphql.ArgumentConfig{Type: graphql.String},
		"bucket":         &graphql.ArgumentConfig{Type: graphql.String},
		"keyPrefix":      &graphql.ArgumentConfig{Type: graphql.String},
		"maxUploadMb":    &graphql.ArgumentConfig{Type: graphql.Int},
		"accessKey":      &graphql.ArgumentConfig{Type: graphql.String},
		"secretKey":      &graphql.ArgumentConfig{Type: graphql.String},
		"clearAccessKey": &graphql.ArgumentConfig{Type: graphql.Boolean},
		"clearSecretKey": &graphql.ArgumentConfig{Type: graphql.Boolean},
	}
}

func settingsPatchFromArgs(args map[string]any) pstorage.SettingsPatch {
	patch := pstorage.SettingsPatch{}
	if v, ok := args["endpoint"].(string); ok {
		patch.Endpoint = v
	}
	if v, ok := args["region"].(string); ok {
		patch.Region = v
	}
	if v, ok := args["bucket"].(string); ok {
		patch.Bucket = v
	}
	if v, ok := args["keyPrefix"].(string); ok {
		patch.KeyPrefix = v
	}
	if v, ok := args["maxUploadMb"].(int); ok {
		patch.MaxUploadMB = v
	}
	if v, ok := args["accessKey"].(string); ok && strings.TrimSpace(v) != "" {
		key := strings.TrimSpace(v)
		patch.AccessKey = &key
	}
	if v, ok := args["secretKey"].(string); ok && strings.TrimSpace(v) != "" {
		key := strings.TrimSpace(v)
		patch.SecretKey = &key
	}
	if v, ok := args["clearAccessKey"].(bool); ok && v {
		patch.ClearAccessKey = true
	}
	if v, ok := args["clearSecretKey"].(bool); ok && v {
		patch.ClearSecretKey = true
	}
	return patch
}

func registerStorageSettings(host *module.Host, svc *Service) {
	storageSettingsType := graphql.NewObject(graphql.ObjectConfig{
		Name: "StorageSettings",
		Fields: graphql.Fields{
			"endpoint": &graphql.Field{
				Type: graphql.NewNonNull(graphql.String),
				Resolve: func(p graphql.ResolveParams) (any, error) {
					return p.Source.(pstorage.SettingsSnapshot).Endpoint, nil
				},
			},
			"region": &graphql.Field{
				Type: graphql.NewNonNull(graphql.String),
				Resolve: func(p graphql.ResolveParams) (any, error) {
					return p.Source.(pstorage.SettingsSnapshot).Region, nil
				},
			},
			"bucket": &graphql.Field{
				Type: graphql.NewNonNull(graphql.String),
				Resolve: func(p graphql.ResolveParams) (any, error) {
					return p.Source.(pstorage.SettingsSnapshot).Bucket, nil
				},
			},
			"keyPrefix": &graphql.Field{
				Type: graphql.NewNonNull(graphql.String),
				Resolve: func(p graphql.ResolveParams) (any, error) {
					return p.Source.(pstorage.SettingsSnapshot).KeyPrefix, nil
				},
			},
			"maxUploadMb": &graphql.Field{
				Type: graphql.NewNonNull(graphql.Int),
				Resolve: func(p graphql.ResolveParams) (any, error) {
					return p.Source.(pstorage.SettingsSnapshot).MaxUploadMB, nil
				},
			},
			"hasAccessKey": &graphql.Field{
				Type: graphql.NewNonNull(graphql.Boolean),
				Resolve: func(p graphql.ResolveParams) (any, error) {
					return p.Source.(pstorage.SettingsSnapshot).HasAccessKey, nil
				},
			},
			"accessKeyHint": &graphql.Field{
				Type: graphql.NewNonNull(graphql.String),
				Resolve: func(p graphql.ResolveParams) (any, error) {
					return p.Source.(pstorage.SettingsSnapshot).AccessKeyHint, nil
				},
			},
			"hasSecretKey": &graphql.Field{
				Type: graphql.NewNonNull(graphql.Boolean),
				Resolve: func(p graphql.ResolveParams) (any, error) {
					return p.Source.(pstorage.SettingsSnapshot).HasSecretKey, nil
				},
			},
			"secretKeyHint": &graphql.Field{
				Type: graphql.NewNonNull(graphql.String),
				Resolve: func(p graphql.ResolveParams) (any, error) {
					return p.Source.(pstorage.SettingsSnapshot).SecretKeyHint, nil
				},
			},
			"configured": &graphql.Field{
				Type: graphql.NewNonNull(graphql.Boolean),
				Resolve: func(p graphql.ResolveParams) (any, error) {
					return p.Source.(pstorage.SettingsSnapshot).Configured, nil
				},
			},
			"missingReason": &graphql.Field{
				Type: graphql.NewNonNull(graphql.String),
				Resolve: func(p graphql.ResolveParams) (any, error) {
					return p.Source.(pstorage.SettingsSnapshot).MissingReason, nil
				},
			},
		},
	})

	host.GQL.RegisterQuery("storageSettings", &graphql.Field{
		Type: graphql.NewNonNull(storageSettingsType),
		Resolve: func(p graphql.ResolveParams) (any, error) {
			if _, err := sdkgql.RequirePrincipal(p); err != nil {
				return nil, err
			}
			return pstorage.Snapshot(), nil
		},
	})

	host.GQL.RegisterMutation("updateStorageSettings", &graphql.Field{
		Type: graphql.NewNonNull(storageSettingsType),
		Args: storageSettingsArgs(),
		Resolve: func(p graphql.ResolveParams) (any, error) {
			if _, err := sdkgql.RequirePrincipal(p); err != nil {
				return nil, err
			}
			snap, err := pstorage.UpdateSettings(settingsPatchFromArgs(p.Args))
			if err != nil {
				return nil, err
			}
			if err := svc.ReloadConfig(); err != nil {
				return nil, err
			}
			return snap, nil
		},
	})

	testResultType := graphql.NewObject(graphql.ObjectConfig{
		Name: "StorageTestResult",
		Fields: graphql.Fields{
			"ok": &graphql.Field{
				Type: graphql.NewNonNull(graphql.Boolean),
				Resolve: func(p graphql.ResolveParams) (any, error) {
					return p.Source.(storageTestResult).OK, nil
				},
			},
			"bucketExists": &graphql.Field{
				Type: graphql.NewNonNull(graphql.Boolean),
				Resolve: func(p graphql.ResolveParams) (any, error) {
					return p.Source.(storageTestResult).BucketExists, nil
				},
			},
			"error": &graphql.Field{
				Type: graphql.NewNonNull(graphql.String),
				Resolve: func(p graphql.ResolveParams) (any, error) {
					return p.Source.(storageTestResult).Error, nil
				},
			},
		},
	})

	host.GQL.RegisterMutation("testStorageSettings", &graphql.Field{
		Type: graphql.NewNonNull(testResultType),
		Args: storageSettingsArgs(),
		Resolve: func(p graphql.ResolveParams) (any, error) {
			if _, err := sdkgql.RequirePrincipal(p); err != nil {
				return nil, err
			}
			cfg, err := pstorage.PreviewSettings(settingsPatchFromArgs(p.Args))
			if err != nil {
				return storageTestResult{Error: err.Error()}, nil
			}
			if !cfg.Configured() {
				return storageTestResult{Error: cfg.MissingReason()}, nil
			}
			client, err := s3.New(cfg)
			if err != nil {
				return storageTestResult{Error: err.Error()}, nil
			}
			ctx := p.Context
			if ctx == nil {
				ctx = context.Background()
			}
			hctx, cancel := context.WithTimeout(ctx, 5*time.Second)
			defer cancel()
			if err := client.Healthy(hctx); err != nil {
				if errors.Is(err, pstorage.ErrNotFound) {
					return storageTestResult{OK: true, BucketExists: false}, nil
				}
				return storageTestResult{Error: err.Error()}, nil
			}
			return storageTestResult{OK: true, BucketExists: true}, nil
		},
	})
}
