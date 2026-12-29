package storage

import (
	"context"
	"net/http"
	"net/http/httptest"
	"path/filepath"
	"strings"
	"testing"

	"kaizengo/internal/host/auth"
	"kaizengo/internal/host/module"
	pstorage "kaizengo/internal/platform/storage"

	"github.com/go-chi/chi/v5"
	"github.com/graphql-go/graphql"
)

func clearStorageSettingsEnv(t *testing.T) {
	t.Helper()
	for _, key := range []string{
		"KaizenGo_S3_ENDPOINT", "KaizenGo_S3_REGION", "KaizenGo_S3_BUCKET",
		"KaizenGo_S3_ACCESS_KEY", "KaizenGo_S3_SECRET_KEY", "KaizenGo_S3_PREFIX",
		"KaizenGo_S3_MAX_UPLOAD_MB",
	} {
		t.Setenv(key, "")
	}
}

func TestStorageSettingsGraphQL(t *testing.T) {
	clearStorageSettingsEnv(t)
	t.Setenv("KaizenGo_S3_CONFIG", filepath.Join(t.TempDir(), "storage.json"))

	host := module.NewHost(chi.NewRouter(), nil)
	svc := NewService(nil, pstorage.LoadConfig(), nil)
	registerStorageSettings(host, svc)
	schema, err := host.GQL.Schema()
	if err != nil {
		t.Fatal(err)
	}
	ctx := auth.WithPrincipal(context.Background(), &auth.Principal{UserID: "u1", Email: "a@example.com"})

	res := graphql.Do(graphql.Params{
		Schema:  *schema,
		Context: ctx,
		RequestString: `query {
			storageSettings {
				endpoint region bucket keyPrefix maxUploadMb
				hasAccessKey accessKeyHint hasSecretKey secretKeyHint configured missingReason
			}
		}`,
	})
	if len(res.Errors) > 0 {
		t.Fatalf("query errors: %v", res.Errors)
	}
	data := res.Data.(map[string]any)["storageSettings"].(map[string]any)
	if data["configured"] != false || data["hasAccessKey"] != false || data["bucket"] != "kaizengo" {
		t.Fatalf("initial storageSettings = %#v", data)
	}

	mutRes := graphql.Do(graphql.Params{
		Schema:  *schema,
		Context: ctx,
		RequestString: `mutation {
			updateStorageSettings(
				endpoint: "http://localhost:8333", region: "us-east-1", bucket: "kaizengo",
				maxUploadMb: 120, accessKey: "access-key-9876", secretKey: "secret-key-4321"
			) {
				endpoint region bucket maxUploadMb hasAccessKey accessKeyHint hasSecretKey secretKeyHint configured missingReason
			}
		}`,
	})
	if len(mutRes.Errors) > 0 {
		t.Fatalf("mutation errors: %v", mutRes.Errors)
	}
	updated := mutRes.Data.(map[string]any)["updateStorageSettings"].(map[string]any)
	if updated["configured"] != true || updated["hasAccessKey"] != true || updated["hasSecretKey"] != true ||
		updated["maxUploadMb"] != 120 {
		t.Fatalf("updated storageSettings = %#v", updated)
	}
	if !strings.Contains(updated["secretKeyHint"].(string), "4321") ||
		strings.Contains(updated["secretKeyHint"].(string), "secret-key") {
		t.Fatalf("secretKeyHint = %v", updated["secretKeyHint"])
	}
	cfg, backend := svc.snapshot()
	if !cfg.Configured() || backend == nil || cfg.Bucket != "kaizengo" || cfg.MaxUploadBytes != 120<<20 {
		t.Fatalf("reloaded service cfg = %+v backend=%v", cfg, backend)
	}

	bad := graphql.Do(graphql.Params{
		Schema:  *schema,
		Context: ctx,
		RequestString: `mutation {
			updateStorageSettings(endpoint: "not-a-url", maxUploadMb: 100) { configured }
		}`,
	})
	if len(bad.Errors) == 0 {
		t.Fatal("expected invalid endpoint error")
	}
}

func TestTestStorageSettingsGraphQL(t *testing.T) {
	clearStorageSettingsEnv(t)
	t.Setenv("KaizenGo_S3_CONFIG", filepath.Join(t.TempDir(), "storage.json"))

	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Method == http.MethodHead && r.URL.Path == "/kaizengo" {
			w.WriteHeader(http.StatusOK)
			return
		}
		w.WriteHeader(http.StatusNotFound)
	}))
	defer server.Close()

	host := module.NewHost(chi.NewRouter(), nil)
	svc := NewService(nil, pstorage.LoadConfig(), nil)
	registerStorageSettings(host, svc)
	schema, err := host.GQL.Schema()
	if err != nil {
		t.Fatal(err)
	}
	ctx := auth.WithPrincipal(context.Background(), &auth.Principal{UserID: "u1", Email: "a@example.com"})

	run := func(query string, vars map[string]any) map[string]any {
		t.Helper()
		res := graphql.Do(graphql.Params{
			Schema:         *schema,
			Context:        ctx,
			RequestString:  query,
			VariableValues: vars,
		})
		if len(res.Errors) > 0 {
			t.Fatalf("mutation errors: %v", res.Errors)
		}
		return res.Data.(map[string]any)["testStorageSettings"].(map[string]any)
	}

	missing := run(`mutation {
		testStorageSettings(endpoint: "http://127.0.0.1:1", bucket: "kaizengo", maxUploadMb: 100) {
			ok bucketExists error
		}
	}`, nil)
	if missing["ok"] != false || !strings.Contains(missing["error"].(string), "Missing") {
		t.Fatalf("missing credentials result = %#v", missing)
	}

	invalid := run(`mutation {
		testStorageSettings(
			endpoint: "not-a-url", bucket: "kaizengo", maxUploadMb: 100,
			accessKey: "access", secretKey: "secret"
		) { ok bucketExists error }
	}`, nil)
	if invalid["ok"] != false || !strings.Contains(invalid["error"].(string), "endpoint") {
		t.Fatalf("invalid endpoint result = %#v", invalid)
	}

	ok := run(`mutation ($endpoint: String) {
		testStorageSettings(
			endpoint: $endpoint, region: "us-east-1", bucket: "kaizengo", maxUploadMb: 100,
			accessKey: "access", secretKey: "secret"
		) { ok bucketExists error }
	}`, map[string]any{"endpoint": server.URL})
	if ok["ok"] != true || ok["bucketExists"] != true || ok["error"] != "" {
		t.Fatalf("healthy result = %#v", ok)
	}

	missingBucket := run(`mutation ($endpoint: String) {
		testStorageSettings(
			endpoint: $endpoint, region: "us-east-1", bucket: "newbucket", maxUploadMb: 100,
			accessKey: "access", secretKey: "secret"
		) { ok bucketExists error }
	}`, map[string]any{"endpoint": server.URL})
	if missingBucket["ok"] != true || missingBucket["bucketExists"] != false {
		t.Fatalf("missing bucket result = %#v", missingBucket)
	}

	if pstorage.Snapshot().Configured {
		t.Fatal("testStorageSettings must not persist settings")
	}
}
