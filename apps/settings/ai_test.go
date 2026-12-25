package settings

import (
	"context"
	"path/filepath"
	"strings"
	"testing"

	"kaizengo/internal/host/auth"
	"kaizengo/internal/host/module"

	"github.com/go-chi/chi/v5"
	"github.com/graphql-go/graphql"
)

func TestAISettingsGraphQL(t *testing.T) {
	for _, key := range []string{
		"KaizenGo_AI_PROVIDER", "OPENAI_PROVIDER", "KaizenGo_AI_BASE_URL", "OPENAI_BASE_URL", "OPENCODE_GO_BASE_URL",
		"KaizenGo_AI_API_KEY", "OPENAI_API_KEY", "OPENROUTER_API_KEY", "OPENCODE_GO_API_KEY", "OPENCODE_API_KEY",
		"KaizenGo_AI_MODEL", "OPENAI_MODEL", "OPENROUTER_MODEL", "OPENCODE_GO_MODEL", "OPENCODE_MODEL",
		"KaizenGo_AI_MAX_STEPS", "KaizenGo_AI_REFERER",
	} {
		t.Setenv(key, "")
	}
	t.Setenv("KaizenGo_AI_CONFIG", filepath.Join(t.TempDir(), "ai.json"))

	host := module.NewHost(chi.NewRouter(), nil)
	registerAI(host)
	schema, err := host.GQL.Schema()
	if err != nil {
		t.Fatal(err)
	}

	ctx := auth.WithPrincipal(context.Background(), &auth.Principal{UserID: "u1", Email: "a@example.com"})

	res := graphql.Do(graphql.Params{
		Schema:  *schema,
		Context: ctx,
		RequestString: `query {
			aiSettings {
				provider baseUrl model maxSteps hasApiKey apiKeyHint configured missingReason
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
	providers := data["providers"].([]any)
	if len(providers) != 4 {
		t.Fatalf("providers = %#v", providers)
	}

	mutRes := graphql.Do(graphql.Params{
		Schema:  *schema,
		Context: ctx,
		RequestString: `mutation {
			updateAiSettings(
				provider: "openrouter", baseUrl: "", model: "", maxSteps: 6, apiKey: "sk-or-v1-test-9876"
			) {
				provider baseUrl model maxSteps hasApiKey apiKeyHint configured missingReason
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
		updated["hasApiKey"] != true || updated["configured"] != true {
		t.Fatalf("updated aiSettings = %#v", updated)
	}
	if !strings.Contains(updated["apiKeyHint"].(string), "9876") {
		t.Fatalf("apiKeyHint = %v", updated["apiKeyHint"])
	}
	if strings.Contains(updated["apiKeyHint"].(string), "test") {
		t.Fatalf("apiKeyHint leaked key material: %v", updated["apiKeyHint"])
	}

	clearRes := graphql.Do(graphql.Params{
		Schema:  *schema,
		Context: ctx,
		RequestString: `mutation {
			updateAiSettings(
				provider: "openrouter", baseUrl: "https://openrouter.ai/api/v1", model: "openai/gpt-4o-mini",
				maxSteps: 6, clearApiKey: true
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
