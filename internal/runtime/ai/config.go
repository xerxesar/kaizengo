// Package ai provides the server side of the KaizenGo AI assistant.
//
// The browser runs assistant-ui over the Vercel AI SDK (useChatRuntime). The
// AI SDK runtime speaks the UI Message Stream protocol over SSE. This package
// implements that protocol in Go and proxies model calls to an OpenAI-compatible
// Chat Completions endpoint (OpenAI, OpenRouter, OpenCode Go, or a custom
// compatible server), exposing the KaizenGo runtime CLI (platformShell) as a
// tool so the assistant has the same GraphQL API and ACL checks as the signed-in user.
package ai

import (
	"encoding/json"
	"errors"
	"fmt"
	"net/url"
	"os"
	"path/filepath"
	"strconv"
	"strings"
	"sync"
	"time"
)

const (
	ProviderOpenAI     = "openai"
	ProviderOpenRouter = "openrouter"
	ProviderOpenCodeGo = "opencode-go"
	ProviderCustom     = "custom"

	defaultOpenAIBaseURL     = "https://api.openai.com/v1"
	defaultOpenRouterBaseURL = "https://openrouter.ai/api/v1"
	defaultOpenCodeGoBaseURL = "https://opencode.ai/inference/go/openai/v1"
	defaultOpenAIModel       = "gpt-4o-mini"
	defaultOpenRouterModel   = "openai/gpt-4o-mini"
	defaultOpenCodeGoModel   = "deepseek-v4.1-flash"
	defaultMaxSteps          = 8
	defaultContextTokens     = 48000
	minContextTokens         = 4000
	maxContextTokens         = 500000
	maxStepsCap              = 20
)

// ProviderOption describes one selectable AI provider for the settings UI.
type ProviderOption struct {
	ID             string
	Label          string
	DefaultBaseURL string
	DefaultModel   string
	RequiresAPIKey bool
}

// Providers returns the supported provider catalog in display order.
func Providers() []ProviderOption {
	return []ProviderOption{
		{
			ID:             ProviderOpenAI,
			Label:          "OpenAI",
			DefaultBaseURL: defaultOpenAIBaseURL,
			DefaultModel:   defaultOpenAIModel,
			RequiresAPIKey: true,
		},
		{
			ID:             ProviderOpenRouter,
			Label:          "OpenRouter",
			DefaultBaseURL: defaultOpenRouterBaseURL,
			DefaultModel:   defaultOpenRouterModel,
			RequiresAPIKey: true,
		},
		{
			ID:             ProviderOpenCodeGo,
			Label:          "OpenCode Go",
			DefaultBaseURL: defaultOpenCodeGoBaseURL,
			DefaultModel:   defaultOpenCodeGoModel,
			RequiresAPIKey: true,
		},
		{
			ID:             ProviderCustom,
			Label:          "OpenAI-compatible",
			DefaultBaseURL: "",
			DefaultModel:   "",
			RequiresAPIKey: false,
		},
	}
}

func providerOption(id string) (ProviderOption, bool) {
	for _, p := range Providers() {
		if p.ID == id {
			return p, true
		}
	}
	return ProviderOption{}, false
}

// Config is the effective runtime configuration for the assistant provider.
type Config struct {
	Provider string
	BaseURL  string
	APIKey   string
	Model    string
	MaxSteps int
	// ContextTokens is the approximate prompt budget used to compact history.
	ContextTokens int
	// StreamIdleTimeout bounds how long the provider stream may stay silent.
	StreamIdleTimeout time.Duration
	// ToolTimeout bounds one tool execution (for example a batch CLI command).
	ToolTimeout time.Duration
	// Referer is sent as OpenRouter's HTTP-Referer header when set.
	Referer string
	// SessionID is sent as OpenCode Go's x-opencode-session header.
	SessionID string
}

// EffectiveProvider returns a normalized provider id, inferring it from the
// base URL when a Config was constructed without an explicit provider.
func (c Config) EffectiveProvider() string {
	return normalizeProvider(c.Provider, c.BaseURL)
}

func (c Config) requiresAPIKey() bool {
	provider := c.EffectiveProvider()
	switch provider {
	case ProviderOpenRouter, ProviderOpenCodeGo:
		return true
	case ProviderOpenAI:
		return isDefaultOpenAIBase(c.BaseURL)
	default:
		return false
	}
}

// Configured reports whether the assistant has enough settings to call a model.
func (c Config) Configured() bool {
	if strings.TrimSpace(c.BaseURL) == "" || strings.TrimSpace(c.Model) == "" {
		return false
	}
	if c.requiresAPIKey() && strings.TrimSpace(c.APIKey) == "" {
		return false
	}
	return true
}

// MissingReason explains what to configure when Configured is false.
func (c Config) MissingReason() string {
	if strings.TrimSpace(c.BaseURL) == "" {
		return "Set a base URL (provider default, or a custom OpenAI-compatible endpoint)."
	}
	if strings.TrimSpace(c.Model) == "" {
		return "Set an AI model in Settings → AI assistant or KaizenGo_AI_MODEL."
	}
	if c.requiresAPIKey() && strings.TrimSpace(c.APIKey) == "" {
		switch c.EffectiveProvider() {
		case ProviderOpenRouter:
			return "Set an OpenRouter API key in Settings → AI assistant or KaizenGo_AI_API_KEY / OPENROUTER_API_KEY."
		case ProviderOpenCodeGo:
			return "Set an OpenCode Go API key in Settings → AI assistant or KaizenGo_AI_API_KEY / OPENCODE_API_KEY."
		default:
			return "Set an API key in Settings → AI assistant or KaizenGo_AI_API_KEY."
		}
	}
	return ""
}

type storedSettings struct {
	Provider      string  `json:"provider,omitempty"`
	BaseURL       string  `json:"baseUrl,omitempty"`
	Model         string  `json:"model,omitempty"`
	APIKey        *string `json:"apiKey,omitempty"`
	MaxSteps      int     `json:"maxSteps,omitempty"`
	ContextTokens int     `json:"contextTokens,omitempty"`
}

var settingsMu sync.RWMutex

func configPath() string {
	if p := strings.TrimSpace(os.Getenv("KaizenGo_AI_CONFIG")); p != "" {
		return p
	}
	return filepath.Join(".kaizengo", "ai.json")
}

func readStoredLocked() (storedSettings, error) {
	var st storedSettings
	raw, err := os.ReadFile(configPath())
	if err != nil {
		if errors.Is(err, os.ErrNotExist) {
			return st, nil
		}
		return st, err
	}
	if len(strings.TrimSpace(string(raw))) == 0 {
		return st, nil
	}
	if err := json.Unmarshal(raw, &st); err != nil {
		return st, fmt.Errorf("read AI settings: %w", err)
	}
	return st, nil
}

func writeStoredLocked(st storedSettings) error {
	path := configPath()
	if err := os.MkdirAll(filepath.Dir(path), 0o755); err != nil {
		return err
	}
	b, err := json.MarshalIndent(st, "", "  ")
	if err != nil {
		return err
	}
	b = append(b, '\n')
	tmp := path + ".tmp"
	if err := os.WriteFile(tmp, b, 0o600); err != nil {
		return err
	}
	if err := os.Rename(tmp, path); err != nil {
		_ = os.Remove(tmp)
		return err
	}
	return nil
}

func normalizeProvider(raw, baseURL string) string {
	switch strings.ToLower(strings.TrimSpace(raw)) {
	case ProviderOpenAI:
		return ProviderOpenAI
	case ProviderOpenRouter, "open-router":
		return ProviderOpenRouter
	case ProviderOpenCodeGo, "opencode_go", "opencode", "opencodego", "zen-go":
		return ProviderOpenCodeGo
	case ProviderCustom, "openai-compatible", "compatible":
		return ProviderCustom
	}
	if strings.TrimSpace(baseURL) == "" {
		return ProviderOpenAI
	}
	u, err := url.Parse(strings.TrimSpace(baseURL))
	if err != nil {
		return ProviderCustom
	}
	switch strings.ToLower(u.Hostname()) {
	case "api.openai.com":
		return ProviderOpenAI
	case "openrouter.ai":
		return ProviderOpenRouter
	case "opencode.ai":
		path := strings.ToLower(strings.TrimRight(u.Path, "/"))
		if strings.Contains(path, "/go/") || strings.HasSuffix(path, "/go") {
			return ProviderOpenCodeGo
		}
		return ProviderCustom
	default:
		return ProviderCustom
	}
}

func defaultBaseURL(provider string) string {
	switch normalizeProvider(provider, "") {
	case ProviderOpenRouter:
		return defaultOpenRouterBaseURL
	case ProviderOpenCodeGo:
		return defaultOpenCodeGoBaseURL
	case ProviderOpenAI:
		return defaultOpenAIBaseURL
	default:
		return ""
	}
}

func defaultModel(provider string) string {
	switch normalizeProvider(provider, "") {
	case ProviderOpenRouter:
		return defaultOpenRouterModel
	case ProviderOpenCodeGo:
		return defaultOpenCodeGoModel
	case ProviderOpenAI:
		return defaultOpenAIModel
	default:
		return ""
	}
}

// LoadConfig resolves effective assistant settings from KaizenGo_AI_* /
// provider environment variables overlaid with the persisted settings file
// (Settings → AI assistant). Persisted values take precedence where set.
func LoadConfig() Config {
	settingsMu.RLock()
	stored, _ := readStoredLocked()
	settingsMu.RUnlock()

	rawProvider := firstNonEmpty(stored.Provider, envAny("KaizenGo_AI_PROVIDER", "OPENAI_PROVIDER"))
	rawBase := firstNonEmpty(stored.BaseURL, envAny("KaizenGo_AI_BASE_URL", "OPENAI_BASE_URL", "OPENCODE_GO_BASE_URL"))
	provider := normalizeProvider(rawProvider, rawBase)
	baseURL := strings.TrimRight(strings.TrimSpace(rawBase), "/")
	if baseURL == "" {
		baseURL = defaultBaseURL(provider)
	}

	model := firstNonEmpty(stored.Model, envAny("KaizenGo_AI_MODEL", "OPENAI_MODEL", "OPENROUTER_MODEL", "OPENCODE_GO_MODEL", "OPENCODE_MODEL"))
	if strings.TrimSpace(model) == "" {
		model = defaultModel(provider)
	}

	apiKey := envAny("KaizenGo_AI_API_KEY", "OPENAI_API_KEY", "OPENROUTER_API_KEY", "OPENCODE_GO_API_KEY", "OPENCODE_API_KEY")
	if stored.APIKey != nil {
		apiKey = strings.TrimSpace(*stored.APIKey)
	}

	maxSteps := stored.MaxSteps
	if maxSteps == 0 {
		maxSteps = defaultMaxSteps
		if raw := strings.TrimSpace(os.Getenv("KaizenGo_AI_MAX_STEPS")); raw != "" {
			if n, err := strconv.Atoi(raw); err == nil {
				maxSteps = n
			}
		}
	}
	if maxSteps < 1 {
		maxSteps = 1
	}
	if maxSteps > maxStepsCap {
		maxSteps = maxStepsCap
	}

	contextTokens := stored.ContextTokens
	if contextTokens == 0 {
		contextTokens = defaultContextTokens
		if raw := strings.TrimSpace(os.Getenv("KaizenGo_AI_CONTEXT_TOKENS")); raw != "" {
			if n, err := strconv.Atoi(raw); err == nil && n > 0 {
				contextTokens = n
			}
		}
	}
	if contextTokens < minContextTokens {
		contextTokens = minContextTokens
	}
	if contextTokens > maxContextTokens {
		contextTokens = maxContextTokens
	}
	streamIdle := defaultStreamIdleTimeout
	if raw := strings.TrimSpace(os.Getenv("KaizenGo_AI_STREAM_IDLE_SECONDS")); raw != "" {
		if n, err := strconv.Atoi(raw); err == nil && n > 0 {
			streamIdle = time.Duration(n) * time.Second
		}
	}
	toolTimeout := defaultToolTimeout
	if raw := strings.TrimSpace(os.Getenv("KaizenGo_AI_TOOL_TIMEOUT_SECONDS")); raw != "" {
		if n, err := strconv.Atoi(raw); err == nil && n > 0 {
			toolTimeout = time.Duration(n) * time.Second
		}
	}

	return Config{
		Provider:          provider,
		BaseURL:           baseURL,
		APIKey:            apiKey,
		Model:             strings.TrimSpace(model),
		MaxSteps:          maxSteps,
		ContextTokens:     contextTokens,
		StreamIdleTimeout: streamIdle,
		ToolTimeout:       toolTimeout,
		Referer:           envAny("KaizenGo_AI_REFERER"),
	}
}

// SettingsSnapshot is the effective AI configuration exposed to the settings UI.
// The API key itself is never returned; only a boolean and last-4 hint are.
type SettingsSnapshot struct {
	Provider      string
	BaseURL       string
	Model         string
	MaxSteps      int
	ContextTokens int
	HasAPIKey     bool
	APIKeyHint    string
	Configured    bool
	MissingReason string
}

// Snapshot returns the effective settings with secrets masked.
func Snapshot() SettingsSnapshot {
	cfg := LoadConfig()
	hint := ""
	if key := strings.TrimSpace(cfg.APIKey); key != "" {
		if len(key) > 4 {
			hint = "••••" + key[len(key)-4:]
		} else {
			hint = "••••"
		}
	}
	return SettingsSnapshot{
		Provider:      cfg.EffectiveProvider(),
		BaseURL:       cfg.BaseURL,
		Model:         cfg.Model,
		MaxSteps:      cfg.MaxSteps,
		ContextTokens: cfg.ContextTokens,
		HasAPIKey:     strings.TrimSpace(cfg.APIKey) != "",
		APIKeyHint:    hint,
		Configured:    cfg.Configured(),
		MissingReason: cfg.MissingReason(),
	}
}

// SettingsPatch is a full update of provider/model fields plus an optional
// API-key change. APIKey nil and ClearAPIKey false keep the existing key.
type SettingsPatch struct {
	Provider      string
	BaseURL       string
	Model         string
	MaxSteps      int
	ContextTokens int
	APIKey        *string
	ClearAPIKey   bool
}

// UpdateSettings validates and persists AI settings, then returns the effective
// snapshot. API keys are stored with 0600 file permissions.
func UpdateSettings(patch SettingsPatch) (SettingsSnapshot, error) {
	provider := strings.ToLower(strings.TrimSpace(patch.Provider))
	if provider == "" {
		return SettingsSnapshot{}, fmt.Errorf("provider is required")
	}
	if _, ok := providerOption(provider); !ok {
		return SettingsSnapshot{}, fmt.Errorf("unknown provider %q", patch.Provider)
	}
	baseURL := strings.TrimRight(strings.TrimSpace(patch.BaseURL), "/")
	if baseURL != "" {
		u, err := url.Parse(baseURL)
		if err != nil || (u.Scheme != "http" && u.Scheme != "https") || u.Host == "" {
			return SettingsSnapshot{}, fmt.Errorf("base URL must be an absolute http(s) URL")
		}
	}
	if provider == ProviderCustom && baseURL == "" {
		return SettingsSnapshot{}, fmt.Errorf("base URL is required for an OpenAI-compatible provider")
	}
	maxSteps := patch.MaxSteps
	if maxSteps == 0 {
		maxSteps = defaultMaxSteps
	}
	if maxSteps < 1 || maxSteps > maxStepsCap {
		return SettingsSnapshot{}, fmt.Errorf("max steps must be between 1 and %d", maxStepsCap)
	}
	contextTokens := patch.ContextTokens
	if contextTokens == 0 {
		contextTokens = defaultContextTokens
	}
	if contextTokens < minContextTokens || contextTokens > maxContextTokens {
		return SettingsSnapshot{}, fmt.Errorf("context tokens must be between %d and %d", minContextTokens, maxContextTokens)
	}
	model := strings.TrimSpace(patch.Model)
	if provider == ProviderCustom && model == "" {
		return SettingsSnapshot{}, fmt.Errorf("model is required for an OpenAI-compatible provider")
	}

	settingsMu.Lock()
	stored, err := readStoredLocked()
	if err != nil {
		settingsMu.Unlock()
		return SettingsSnapshot{}, err
	}
	stored.Provider = provider
	stored.BaseURL = baseURL
	stored.Model = model
	stored.MaxSteps = maxSteps
	stored.ContextTokens = contextTokens
	if patch.ClearAPIKey {
		empty := ""
		stored.APIKey = &empty
	} else if patch.APIKey != nil {
		if key := strings.TrimSpace(*patch.APIKey); key != "" {
			stored.APIKey = &key
		}
	}
	err = writeStoredLocked(stored)
	settingsMu.Unlock()
	if err != nil {
		return SettingsSnapshot{}, err
	}
	return Snapshot(), nil
}

func envAny(keys ...string) string {
	for _, key := range keys {
		if value := strings.TrimSpace(os.Getenv(key)); value != "" {
			return value
		}
	}
	return ""
}

func isDefaultOpenAIBase(baseURL string) bool {
	u, err := url.Parse(strings.TrimSpace(baseURL))
	if err != nil {
		return false
	}
	return strings.EqualFold(u.Host, "api.openai.com")
}
