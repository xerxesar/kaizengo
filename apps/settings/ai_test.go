package settings

import (
	"bytes"
	"context"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"path/filepath"
	"strings"
	"testing"

	"kaizengo/internal/domain/acl"
	"kaizengo/internal/host/auth"
	"kaizengo/internal/host/module"

	"github.com/go-chi/chi/v5"
	"github.com/graphql-go/graphql"
)

type stubAuthorizer struct {
	allow  bool
	checks []acl.Check
}

func (a *stubAuthorizer) Can(_ context.Context, check acl.Check) (acl.Decision, error) {
	a.checks = append(a.checks, check)
	return acl.Decision{Allowed: a.allow}, nil
}

func (a *stubAuthorizer) CanCatalog(_ context.Context, check acl.Check) (bool, error) {
	a.checks = append(a.checks, check)
	return a.allow, nil
}

func (a *stubAuthorizer) MustAllow(_ context.Context, check acl.Check) error {
	a.checks = append(a.checks, check)
	if !a.allow {
		return auth.ErrForbidden
	}
	return nil
}

func (a *stubAuthorizer) ListDomain(context.Context, string, string, string) (acl.ListFilter, error) {
	return acl.ListFilter{}, nil
}

func (a *stubAuthorizer) DeniedFields(context.Context, string, string, string, map[string]any) ([]string, error) {
	return nil, nil
}

func clearAIEnv(t *testing.T) {
	t.Helper()
	for _, key := range []string{
		"KaizenGo_AI_PROVIDER", "OPENAI_PROVIDER", "KaizenGo_AI_BASE_URL", "OPENAI_BASE_URL", "OPENCODE_GO_BASE_URL",
		"KaizenGo_AI_API_KEY", "OPENAI_API_KEY", "OPENROUTER_API_KEY", "OPENCODE_GO_API_KEY", "OPENCODE_API_KEY",
		"KaizenGo_AI_MODEL", "OPENAI_MODEL", "OPENROUTER_MODEL", "OPENCODE_GO_MODEL", "OPENCODE_MODEL",
		"KaizenGo_AI_MAX_STEPS", "KaizenGo_AI_CONTEXT_TOKENS", "KaizenGo_AI_REFERER",
	} {
		t.Setenv(key, "")
	}
	t.Setenv("KaizenGo_AI_CONFIG", filepath.Join(t.TempDir(), "ai.json"))
}

func newAITestHost(t *testing.T, authorizer acl.Authorizer) (*module.Host, *graphql.Schema) {
	t.Helper()
	host := module.NewHost(chi.NewRouter(), nil)
	if authorizer != nil {
		host.Provide(acl.ServiceName, authorizer)
	}
	registerAI(host)
	schema, err := host.GQL.Schema()
	if err != nil {
		t.Fatal(err)
	}
	return host, schema
}

func TestAISettingsGraphQL(t *testing.T) {
	clearAIEnv(t)
	authorizer := &stubAuthorizer{allow: true}
	_, schema := newAITestHost(t, authorizer)

	ctx := auth.WithPrincipal(context.Background(), &auth.Principal{UserID: "u1", Email: "a@example.com"})

	res := graphql.Do(graphql.Params{
		Schema:  *schema,
		Context: ctx,
		RequestString: `query {
			aiSettings {
				provider baseUrl model maxSteps contextTokens hasApiKey apiKeyHint configured missingReason canEdit
				providers { id label defaultBaseUrl defaultModel requiresApiKey }
			}
		}`,
	})
	if len(res.Errors) > 0 {
		t.Fatalf("query errors: %v", res.Errors)
	}
	data := res.Data.(map[string]any)["aiSettings"].(map[string]any)
	if data["provider"] != "openai" || data["configured"] != false || data["hasApiKey"] != false {
		t.Fatalf("initial aiSettings = %#v", data)
	}
	if data["contextTokens"] != 48000 {
		t.Fatalf("default contextTokens = %v, want 48000", data["contextTokens"])
	}
	if data["canEdit"] != true {
		t.Fatalf("canEdit = %v, want true for authorized user", data["canEdit"])
	}
	providers := data["providers"].([]any)
	if len(providers) != 4 {
		t.Fatalf("providers = %#v", providers)
	}

	mutRes := graphql.Do(graphql.Params{
		Schema:  *schema,
		Context: ctx,
		RequestString: `mutation {
			updateAiSettings(
				provider: "openrouter", baseUrl: "", model: "", maxSteps: 6, contextTokens: 64000, apiKey: "sk-or-v1-test-9876"
			) {
				provider baseUrl model maxSteps contextTokens hasApiKey apiKeyHint configured missingReason canEdit
			}
		}`,
	})
	if len(mutRes.Errors) > 0 {
		t.Fatalf("mutation errors: %v", mutRes.Errors)
	}
	updated := mutRes.Data.(map[string]any)["updateAiSettings"].(map[string]any)
	if updated["provider"] != "openrouter" ||
		updated["baseUrl"] != "https://openrouter.ai/api/v1" ||
		updated["model"] != "openai/gpt-4o-mini" ||
		updated["hasApiKey"] != true || updated["configured"] != true ||
		updated["contextTokens"] != 64000 {
		t.Fatalf("updated aiSettings = %#v", updated)
	}
	if !strings.Contains(updated["apiKeyHint"].(string), "9876") {
		t.Fatalf("apiKeyHint = %v", updated["apiKeyHint"])
	}
	if strings.Contains(updated["apiKeyHint"].(string), "test") {
		t.Fatalf("apiKeyHint leaked key material: %v", updated["apiKeyHint"])
	}
	if !hasCheck(authorizer.checks, aiSettingsResource, acl.ActUpdate) {
		t.Fatalf("update did not check %s/%s: %#v", aiSettingsResource, acl.ActUpdate, authorizer.checks)
	}

	clearRes := graphql.Do(graphql.Params{
		Schema:  *schema,
		Context: ctx,
		RequestString: `mutation {
			updateAiSettings(
				provider: "openrouter", baseUrl: "https://openrouter.ai/api/v1", model: "openai/gpt-4o-mini",
				maxSteps: 6, contextTokens: 64000, clearApiKey: true
			) { hasApiKey configured }
		}`,
	})
	if len(clearRes.Errors) > 0 {
		t.Fatalf("clear errors: %v", clearRes.Errors)
	}
	cleared := clearRes.Data.(map[string]any)["updateAiSettings"].(map[string]any)
	if cleared["hasApiKey"] != false || cleared["configured"] != false {
		t.Fatalf("cleared aiSettings = %#v", cleared)
	}
}

func TestAISettingsUpdateRequiresPermission(t *testing.T) {
	clearAIEnv(t)
	authorizer := &stubAuthorizer{allow: false}
	_, schema := newAITestHost(t, authorizer)

	ctx := auth.WithPrincipal(context.Background(), &auth.Principal{UserID: "u1", OrgID: "org1", Email: "a@example.com"})

	readRes := graphql.Do(graphql.Params{
		Schema:        *schema,
		Context:       ctx,
		RequestString: `query { aiSettings { configured canEdit } }`,
	})
	if len(readRes.Errors) > 0 {
		t.Fatalf("query errors: %v", readRes.Errors)
	}
	readData := readRes.Data.(map[string]any)["aiSettings"].(map[string]any)
	if readData["canEdit"] != false {
		t.Fatalf("canEdit = %v, want false without update permission", readData["canEdit"])
	}

	writeRes := graphql.Do(graphql.Params{
		Schema:  *schema,
		Context: ctx,
		RequestString: `mutation {
			updateAiSettings(provider: "openrouter", model: "openai/gpt-4o-mini") {
				provider model
			}
		}`,
	})
	if len(writeRes.Errors) == 0 {
		t.Fatal("updateAiSettings succeeded without permission")
	}
	if !strings.Contains(writeRes.Errors[0].Message, "permission denied") {
		t.Fatalf("unexpected error: %v", writeRes.Errors)
	}

	unauthRes := graphql.Do(graphql.Params{
		Schema:        *schema,
		Context:       context.Background(),
		RequestString: `mutation { updateAiSettings(provider: "openrouter") { provider } }`,
	})
	if len(unauthRes.Errors) == 0 || !strings.Contains(unauthRes.Errors[0].Message, "authentication required") {
		t.Fatalf("expected authentication error, got %v", unauthRes.Errors)
	}
}

func TestUpdateAISettingsAuditsWithoutSecret(t *testing.T) {
	clearAIEnv(t)
	var buf bytes.Buffer
	host := module.NewHost(chi.NewRouter(), slog.New(slog.NewJSONHandler(&buf, nil)))
	host.Provide(acl.ServiceName, &stubAuthorizer{allow: true})
	registerAI(host)
	schema, err := host.GQL.Schema()
	if err != nil {
		t.Fatal(err)
	}

	ctx := auth.WithPrincipal(context.Background(), &auth.Principal{UserID: "admin-1", OrgID: "org1"})
	res := graphql.Do(graphql.Params{
		Schema:  *schema,
		Context: ctx,
		RequestString: `mutation {
			updateAiSettings(provider: "openrouter", model: "openai/gpt-4o-mini", apiKey: "sk-secret-value") {
				configured
			}
		}`,
	})
	if len(res.Errors) > 0 {
		t.Fatalf("mutation errors: %v", res.Errors)
	}

	logged := buf.String()
	for _, want := range []string{`"event":"ai.settings.update"`, `"userId":"admin-1"`, `"apiKeyChanged":true`} {
		if !strings.Contains(logged, want) {
			t.Fatalf("audit log missing %s: %s", want, logged)
		}
	}
	if strings.Contains(logged, "sk-secret-value") {
		t.Fatalf("audit log leaked API key: %s", logged)
	}
}

func TestTestAiSettingsConnection(t *testing.T) {
	clearAIEnv(t)
	upstream := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path != "/models" || r.Header.Get("Authorization") != "Bearer test-key" {
			http.Error(w, "unauthorized", http.StatusUnauthorized)
			return
		}
		w.Header().Set("Content-Type", "application/json")
		_, _ = w.Write([]byte(`{"data":[{"id":"test-model"}]}`))
	}))
	defer upstream.Close()
	t.Setenv("KaizenGo_AI_PROVIDER", "custom")
	t.Setenv("KaizenGo_AI_BASE_URL", upstream.URL)
	t.Setenv("KaizenGo_AI_MODEL", "test-model")
	t.Setenv("KaizenGo_AI_API_KEY", "test-key")

	host := module.NewHost(chi.NewRouter(), slog.New(slog.DiscardHandler))
	host.Provide(acl.ServiceName, &stubAuthorizer{allow: true})
	registerAI(host)
	schema, err := host.GQL.Schema()
	if err != nil {
		t.Fatal(err)
	}

	ctx := auth.WithPrincipal(context.Background(), &auth.Principal{UserID: "admin-1", OrgID: "org1"})
	res := graphql.Do(graphql.Params{
		Schema:        *schema,
		Context:       ctx,
		RequestString: `mutation { testAiSettings { ok message } }`,
	})
	if len(res.Errors) > 0 {
		t.Fatalf("mutation errors: %v", res.Errors)
	}
	result := res.Data.(map[string]any)["testAiSettings"].(map[string]any)
	if result["ok"] != true {
		t.Fatalf("testAiSettings = %#v", result)
	}
}

func hasCheck(checks []acl.Check, resource, action string) bool {
	for _, check := range checks {
		if check.Resource == resource && check.Action == action {
			return true
		}
	}
	return false
}
