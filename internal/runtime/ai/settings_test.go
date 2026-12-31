package ai

import (
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func clearConfigEnv(t *testing.T) string {
	t.Helper()
	for _, key := range []string{
		"KaizenGo_AI_PROVIDER", "OPENAI_PROVIDER", "KaizenGo_AI_BASE_URL", "OPENAI_BASE_URL", "OPENCODE_GO_BASE_URL",
		"KaizenGo_AI_API_KEY", "OPENAI_API_KEY", "OPENROUTER_API_KEY", "OPENCODE_GO_API_KEY", "OPENCODE_API_KEY",
		"KaizenGo_AI_MODEL", "OPENAI_MODEL", "OPENROUTER_MODEL", "OPENCODE_GO_MODEL", "OPENCODE_MODEL",
		"KaizenGo_AI_MAX_STEPS", "KaizenGo_AI_TOOL_TIMEOUT_SECONDS", "KaizenGo_AI_REFERER",
	} {
		t.Setenv(key, "")
	}
	path := filepath.Join(t.TempDir(), "ai.json")
	t.Setenv("KaizenGo_AI_CONFIG", path)
	return path
}

func TestUpdateSettingsPersistsOpenRouterAndPreservesKey(t *testing.T) {
	path := clearConfigEnv(t)
	key := "sk-or-v1-secret-1234"

	snap, err := UpdateSettings(SettingsPatch{
		Provider: ProviderOpenRouter,
		BaseURL:  "",
		Model:    "",
		MaxSteps: 5,
		APIKey:   &key,
	})
	if err != nil {
		t.Fatal(err)
	}
	if snap.Provider != ProviderOpenRouter || snap.BaseURL != defaultOpenRouterBaseURL ||
		snap.Model != defaultOpenRouterModel || snap.MaxSteps != 5 {
		t.Fatalf("snapshot = %#v", snap)
	}
	if !snap.HasAPIKey || snap.APIKeyHint != "••••1234" || !snap.Configured || snap.MissingReason != "" {
		t.Fatalf("key/status snapshot = %#v", snap)
	}
	if _, err := os.Stat(path); err != nil {
		t.Fatalf("settings file not written: %v", err)
	}

	// Saving without an API key keeps the existing stored key.
	snap, err = UpdateSettings(SettingsPatch{
		Provider: ProviderOpenRouter,
		BaseURL:  defaultOpenRouterBaseURL,
		Model:    "anthropic/claude-sonnet-4",
		MaxSteps: 6,
	})
	if err != nil {
		t.Fatal(err)
	}
	if !snap.HasAPIKey || snap.Model != "anthropic/claude-sonnet-4" || snap.MaxSteps != 6 || !snap.Configured {
		t.Fatalf("preserved snapshot = %#v", snap)
	}

	// Clearing removes the stored key even if an env fallback existed.
	t.Setenv("OPENROUTER_API_KEY", "env-key")
	snap, err = UpdateSettings(SettingsPatch{
		Provider:    ProviderOpenRouter,
		BaseURL:     defaultOpenRouterBaseURL,
		Model:       "anthropic/claude-sonnet-4",
		MaxSteps:    6,
		ClearAPIKey: true,
	})
	if err != nil {
		t.Fatal(err)
	}
	if snap.HasAPIKey || snap.Configured {
		t.Fatalf("cleared snapshot = %#v", snap)
	}
	if cfg := LoadConfig(); cfg.APIKey != "" {
		t.Fatalf("cleared key fell back to env: %#v", cfg)
	}
}

func TestUpdateSettingsValidation(t *testing.T) {
	clearConfigEnv(t)
	cases := []SettingsPatch{
		{Provider: "nope"},
		{Provider: ProviderCustom, BaseURL: "", Model: "llama3", MaxSteps: 4},
		{Provider: ProviderCustom, BaseURL: "ftp://example.com", Model: "llama3", MaxSteps: 4},
		{Provider: ProviderCustom, BaseURL: "http://localhost:11434/v1", Model: "", MaxSteps: 4},
		{Provider: ProviderOpenAI, MaxSteps: 99},
	}
	for i, patch := range cases {
		if _, err := UpdateSettings(patch); err == nil {
			t.Fatalf("case %d: expected validation error for %#v", i, patch)
		}
	}
}

func TestUpdateSettingsCustomProvider(t *testing.T) {
	path := clearConfigEnv(t)
	snap, err := UpdateSettings(SettingsPatch{
		Provider: ProviderCustom,
		BaseURL:  "http://127.0.0.1:11434/v1/",
		Model:    "llama3",
		MaxSteps: 3,
	})
	if err != nil {
		t.Fatal(err)
	}
	if snap.Provider != ProviderCustom || snap.BaseURL != "http://127.0.0.1:11434/v1" ||
		snap.Model != "llama3" || snap.MaxSteps != 3 || snap.HasAPIKey || !snap.Configured {
		t.Fatalf("custom snapshot = %#v", snap)
	}
	raw, err := os.ReadFile(path)
	if err != nil {
		t.Fatal(err)
	}
	if strings.Contains(string(raw), `"apiKey"`) {
		t.Fatalf("unexpected apiKey field in %s", raw)
	}
}
