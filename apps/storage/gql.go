package storage

import (
	"context"
	"fmt"
	"strings"
	"time"

	"kaizengo/internal/domain/acl"
	"kaizengo/internal/host/module"
	pstorage "kaizengo/internal/platform/storage"
	sdkgql "kaizengo/internal/runtime/gql"

	"github.com/graphql-go/graphql"
)

type configView struct {
	Configured  bool
	Healthy     bool
	Endpoint    string
	Bucket      string
	Region      string
	MaxUploadMB int
}

type presignView struct {
	URL       string
	ExpiresAt string
}

func registerGQL(host *module.Host, svc *Service) {
	configType := graphql.NewObject(graphql.ObjectConfig{
		Name: "StorageConfig",
		Fields: graphql.Fields{
			"configured": &graphql.Field{
				Type: graphql.NewNonNull(graphql.Boolean),
				Resolve: func(p graphql.ResolveParams) (any, error) {
					return p.Source.(configView).Configured, nil
				},
			},
			"healthy": &graphql.Field{
				Type: graphql.NewNonNull(graphql.Boolean),
				Resolve: func(p graphql.ResolveParams) (any, error) {
					return p.Source.(configView).Healthy, nil
				},
			},
			"endpoint": &graphql.Field{
				Type: graphql.NewNonNull(graphql.String),
				Resolve: func(p graphql.ResolveParams) (any, error) {
					return p.Source.(configView).Endpoint, nil
				},
			},
			"bucket": &graphql.Field{
				Type: graphql.NewNonNull(graphql.String),
				Resolve: func(p graphql.ResolveParams) (any, error) {
					return p.Source.(configView).Bucket, nil
				},
			},
			"region": &graphql.Field{
				Type: graphql.NewNonNull(graphql.String),
				Resolve: func(p graphql.ResolveParams) (any, error) {
					return p.Source.(configView).Region, nil
				},
			},
			"maxUploadMb": &graphql.Field{
				Type: graphql.NewNonNull(graphql.Int),
				Resolve: func(p graphql.ResolveParams) (any, error) {
					return p.Source.(configView).MaxUploadMB, nil
				},
			},
		},
	})

	host.GQL.RegisterQuery("storageConfig", &graphql.Field{
		Type: graphql.NewNonNull(configType),
		Resolve: func(p graphql.ResolveParams) (any, error) {
			if _, err := sdkgql.RequirePrincipal(p); err != nil {
				return nil, err
			}
			cfg := svc.Config()
			ctx := p.Context
			if ctx == nil {
				ctx = context.Background()
			}
			healthy := false
			if cfg.Configured() {
				hctx, cancel := context.WithTimeout(ctx, 2*time.Second)
				healthy = svc.Healthy(hctx) == nil
				cancel()
			}
			return configView{
				Configured:  cfg.Configured(),
				Healthy:     healthy,
				Endpoint:    cfg.Endpoint,
				Bucket:      cfg.Bucket,
				Region:      cfg.Region,
				MaxUploadMB: cfg.MaxUploadMB(),
			}, nil
		},
	})

	presignType := graphql.NewObject(graphql.ObjectConfig{
		Name: "StoragePresignedURL",
		Fields: graphql.Fields{
			"url": &graphql.Field{
				Type: graphql.NewNonNull(graphql.String),
				Resolve: func(p graphql.ResolveParams) (any, error) {
					return p.Source.(presignView).URL, nil
				},
			},
			"expiresAt": &graphql.Field{
				Type: graphql.NewNonNull(graphql.String),
				Resolve: func(p graphql.ResolveParams) (any, error) {
					return p.Source.(presignView).ExpiresAt, nil
				},
			},
		},
	})

	host.GQL.RegisterQuery("storagePresignFile", &graphql.Field{
		Type: presignType,
		Args: graphql.FieldConfigArgument{
			"id":             &graphql.ArgumentConfig{Type: graphql.NewNonNull(graphql.ID)},
			"expiresSeconds": &graphql.ArgumentConfig{Type: graphql.Int},
		},
		Resolve: func(p graphql.ResolveParams) (any, error) {
			pr, err := sdkgql.RequirePrincipal(p)
			if err != nil {
				return nil, err
			}
			id, _ := p.Args["id"].(string)
			id = strings.TrimSpace(id)
			if id == "" {
				return nil, fmt.Errorf("id is required")
			}
			expires := int(pstorage.DefaultPresignTTL / time.Second)
			if n, ok := p.Args["expiresSeconds"].(int); ok && n > 0 {
				expires = n
			}
			ttl := time.Duration(expires) * time.Second
			if ttl > pstorage.MaxPresignTTL {
				ttl = pstorage.MaxPresignTTL
			}
			ctx := p.Context
			if ctx == nil {
				ctx = context.Background()
			}
			file, err := svc.Stat(ctx, pr.OrgID, id)
			if err != nil {
				return nil, err
			}
			if err := authorizeStorageFile(ctx, host, acl.ActRead, file); err != nil {
				return nil, err
			}
			url, exp, err := svc.PresignGet(ctx, pr.OrgID, id, ttl)
			if err != nil {
				return nil, err
			}
			return presignView{URL: url, ExpiresAt: exp.UTC().Format(time.RFC3339)}, nil
		},
	})

	registerStorageSettings(host, svc)
}
