package cliproxy

import (
	"io"
	"net/http"
	"net/http/httptest"
	"reflect"
	"sort"
	"strconv"
	"sync"
	"testing"

	internalconfig "github.com/router-for-me/CLIProxyAPI/v8/internal/config"
	coreauth "github.com/router-for-me/CLIProxyAPI/v8/sdk/cliproxy/auth"
	"github.com/router-for-me/CLIProxyAPI/v8/sdk/config"
)

func TestEmptyProviderModelsDiscoverUpstream(t *testing.T) {
	tests := []struct {
		name     string
		provider string
		basePath string
		path     string
		response string
		config   func(string) *config.Config
		attrs    map[string]string
	}{
		{
			name: "gemini", provider: "gemini", path: "/v1beta/models",
			response: `{"models":[{"name":"models/discovered-a"},{"name":"models/discovered-b"}]}`,
			config: func(base string) *config.Config {
				return &config.Config{GeminiKey: []config.GeminiKey{{APIKey: "test-key", BaseURL: base}}}
			},
		},
		{
			name: "interactions", provider: "gemini-interactions", path: "/v1beta/models",
			response: `{"models":[{"name":"models/discovered-a"},{"name":"models/discovered-b"}]}`,
			config: func(base string) *config.Config {
				return &config.Config{InteractionsKey: []config.GeminiKey{{APIKey: "test-key", BaseURL: base}}}
			},
		},
		{
			name: "claude", provider: "claude", path: "/v1/models",
			response: `{"data":[{"id":"discovered-a"},{"id":"discovered-b"}]}`,
			config: func(base string) *config.Config {
				return &config.Config{ClaudeKey: []config.ClaudeKey{{APIKey: "test-key", BaseURL: base}}}
			},
		},
		{
			name: "codex", provider: "codex", basePath: "/v1", path: "/v1/models",
			response: `{"data":[{"id":"discovered-a"},{"id":"discovered-b"}]}`,
			config: func(base string) *config.Config {
				return &config.Config{CodexKey: []config.CodexKey{{APIKey: "test-key", BaseURL: base + "/v1"}}}
			},
		},
		{
			name: "xai", provider: "xai", basePath: "/v1", path: "/v1/models",
			response: `{"data":[{"id":"discovered-a"},{"id":"discovered-b"}]}`,
			config: func(base string) *config.Config {
				return &config.Config{XAIKey: []config.XAIKey{{APIKey: "test-key", BaseURL: base + "/v1"}}}
			},
		},
		{
			name: "openai compatibility", provider: "openai-compatibility", basePath: "/v1", path: "/v1/models",
			response: `{"data":[{"id":"discovered-a"},{"id":"discovered-b"}]}`,
			config: func(base string) *config.Config {
				return &config.Config{OpenAICompatibility: []config.OpenAICompatibility{{
					Name: "custom", BaseURL: base + "/v1",
					APIKeyEntries: []config.OpenAICompatibilityAPIKey{{APIKey: "test-key"}},
				}}}
			},
			attrs: map[string]string{"compat_name": "custom", "config_index": "0"},
		},
	}

	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
				if r.URL.Path != tt.path {
					t.Errorf("model list path = %q, want %q", r.URL.Path, tt.path)
				}
				w.Header().Set("Content-Type", "application/json")
				_, _ = io.WriteString(w, tt.response)
			}))
			defer server.Close()

			attrs := map[string]string{"api_key": "test-key", "base_url": server.URL + tt.basePath}
			for key, value := range tt.attrs {
				attrs[key] = value
			}
			auth := &coreauth.Auth{ID: "discover-" + tt.name, Provider: tt.provider, Attributes: attrs}
			service := &Service{cfg: tt.config(server.URL)}
			t.Cleanup(func() { GlobalModelRegistry().UnregisterClient(auth.ID) })

			service.registerModelsForAuth(t.Context(), auth)

			var ids []string
			for _, model := range GlobalModelRegistry().GetModelsForClient(auth.ID) {
				if model != nil {
					ids = append(ids, model.ID)
				}
			}
			sort.Strings(ids)
			if want := []string{"discovered-a", "discovered-b"}; !reflect.DeepEqual(ids, want) {
				t.Fatalf("registered models = %v, want %v", ids, want)
			}
		})
	}
}

func TestConfiguredProviderModelsSkipDiscovery(t *testing.T) {
	requests := 0
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		requests++
		w.Header().Set("Content-Type", "application/json")
		_, _ = io.WriteString(w, `{"data":[]}`)
	}))
	defer server.Close()

	auth := &coreauth.Auth{ID: "configured-models", Provider: "openai-compatibility", Attributes: map[string]string{
		"api_key": "test-key", "base_url": server.URL + "/v1", "compat_name": "custom", "config_index": "0",
	}}
	service := &Service{cfg: &config.Config{OpenAICompatibility: []config.OpenAICompatibility{{
		Name: "custom", BaseURL: server.URL + "/v1", Models: []config.OpenAICompatibilityModel{{Name: "configured-model", MaxContextLength: 1048576}},
		APIKeyEntries: []config.OpenAICompatibilityAPIKey{{APIKey: "test-key"}},
	}}}}
	t.Cleanup(func() { GlobalModelRegistry().UnregisterClient(auth.ID) })

	service.registerModelsForAuth(t.Context(), auth)

	if requests != 0 {
		t.Fatalf("upstream model requests = %d, want 0", requests)
	}
	models := GlobalModelRegistry().GetModelsForClient(auth.ID)
	if len(models) != 1 || models[0].ID != "configured-model" {
		t.Fatalf("registered models = %+v, want configured-model", models)
	}
}

func TestEmptyProviderModelsKeepUpstreamContextLength(t *testing.T) {
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		w.Header().Set("Content-Type", "application/json")
		_, _ = io.WriteString(w, `{"object":"list","data":[{"id":"discovered-a","context_length":64000}]}`)
	}))
	defer server.Close()

	auth := &coreauth.Auth{ID: "discover-context-length", Provider: "codex", Attributes: map[string]string{
		"api_key": "test-key", "base_url": server.URL + "/v1",
	}}
	service := &Service{cfg: &config.Config{CodexKey: []config.CodexKey{{APIKey: "test-key", BaseURL: server.URL + "/v1"}}}}
	t.Cleanup(func() { GlobalModelRegistry().UnregisterClient(auth.ID) })

	service.registerModelsForAuth(t.Context(), auth)

	models := GlobalModelRegistry().GetModelsForClient(auth.ID)
	if len(models) != 1 || models[0].ID != "discovered-a" {
		t.Fatalf("registered models = %+v, want discovered-a", models)
	}
	if models[0].ContextLength != 64000 {
		t.Fatalf("context length = %d, want 64000", models[0].ContextLength)
	}
}

func TestConfiguredProviderModelsEnrichContextFromUpstream(t *testing.T) {
	requests := 0
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		requests++
		w.Header().Set("Content-Type", "application/json")
		_, _ = io.WriteString(w, `{"object":"list","data":[{"id":"configured-model","context_window":1048576},{"id":"unlisted-model"}]}`)
	}))
	defer server.Close()

	auth := &coreauth.Auth{ID: "configured-context", Provider: "openai-compatibility", Attributes: map[string]string{
		"api_key": "test-key", "base_url": server.URL + "/v1", "compat_name": "custom", "config_index": "0",
	}}
	service := &Service{cfg: &config.Config{OpenAICompatibility: []config.OpenAICompatibility{{
		Name: "custom", BaseURL: server.URL + "/v1", Models: []config.OpenAICompatibilityModel{{Name: "configured-model", Alias: "configured-alias"}},
		APIKeyEntries: []config.OpenAICompatibilityAPIKey{{APIKey: "test-key"}},
	}}}}
	t.Cleanup(func() { GlobalModelRegistry().UnregisterClient(auth.ID) })

	service.registerModelsForAuth(t.Context(), auth)

	models := GlobalModelRegistry().GetModelsForClient(auth.ID)
	if len(models) != 1 || models[0].ID != "configured-alias" {
		t.Fatalf("registered models = %+v, want only configured-alias", models)
	}
	if models[0].ContextLength != 1048576 {
		t.Fatalf("context length = %d, want 1048576", models[0].ContextLength)
	}
	if requests != 1 {
		t.Fatalf("upstream model requests = %d, want 1", requests)
	}
}

func TestCachedConfiguredModelsEnrichContextConcurrently(t *testing.T) {
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		w.Header().Set("Content-Type", "application/json")
		_, _ = io.WriteString(w, `{"object":"list","data":[{"id":"configured-model","context_window":1048576}]}`)
	}))
	defer server.Close()

	cfg := &config.Config{OpenAICompatibility: []config.OpenAICompatibility{{
		Name: "custom", BaseURL: server.URL + "/v1", Models: []config.OpenAICompatibilityModel{{Name: "configured-model", Alias: "configured-alias"}},
		APIKeyEntries: []config.OpenAICompatibilityAPIKey{{APIKey: "test-key"}},
	}}}
	service := &Service{cfg: cfg}
	cache := newOpenAICompatibilityRegistrationCacheForConfig(cfg)
	auths := make([]*coreauth.Auth, 0, 4)
	for i := range 4 {
		auth := &coreauth.Auth{ID: "cached-context-" + strconv.Itoa(i), Provider: "openai-compatibility", Attributes: map[string]string{
			"api_key": "test-key", "base_url": server.URL + "/v1", "compat_name": "custom", "config_index": "0",
		}}
		auths = append(auths, auth)
		t.Cleanup(func() { GlobalModelRegistry().UnregisterClient(auth.ID) })
	}

	var wg sync.WaitGroup
	for _, auth := range auths {
		wg.Add(1)
		go func(auth *coreauth.Auth) {
			defer wg.Done()
			service.registerModelsForAuthWithCache(t.Context(), auth, cache)
		}(auth)
	}
	wg.Wait()

	for _, auth := range auths {
		models := GlobalModelRegistry().GetModelsForClient(auth.ID)
		if len(models) != 1 || models[0].ID != "configured-alias" || models[0].ContextLength != 1048576 {
			t.Fatalf("registered models for %s = %+v, want configured-alias with context 1048576", auth.ID, models)
		}
	}
}

func TestMaskedConfiguredProviderModelsFilterUpstream(t *testing.T) {
	tests := []struct {
		name     string
		provider string
		basePath string
		path     string
		response string
		config   func(string) *config.Config
		attrs    map[string]string
	}{
		{
			name: "gemini", provider: "gemini", path: "/v1beta/models",
			response: `{"models":[{"name":"models/alpha:free"},{"name":"models/beta"},{"name":"models/gamma:free"}]}`,
			config: func(base string) *config.Config {
				return &config.Config{GeminiKey: []internalconfig.GeminiKey{{APIKey: "test-key", BaseURL: base, Models: []internalconfig.GeminiModel{{Name: "*:free"}}}}}
			},
		},
		{
			name: "interactions", provider: "gemini-interactions", path: "/v1beta/models",
			response: `{"models":[{"name":"models/alpha:free"},{"name":"models/beta"},{"name":"models/gamma:free"}]}`,
			config: func(base string) *config.Config {
				return &config.Config{InteractionsKey: []internalconfig.GeminiKey{{APIKey: "test-key", BaseURL: base, Models: []internalconfig.GeminiModel{{Name: "*:free"}}}}}
			},
		},
		{
			name: "claude", provider: "claude", path: "/v1/models",
			response: `{"data":[{"id":"alpha:free"},{"id":"beta"},{"id":"gamma:free"}]}`,
			config: func(base string) *config.Config {
				return &config.Config{ClaudeKey: []internalconfig.ClaudeKey{{APIKey: "test-key", BaseURL: base, Models: []internalconfig.ClaudeModel{{Name: "*:free"}}}}}
			},
		},
		{
			name: "codex", provider: "codex", basePath: "/v1", path: "/v1/models",
			response: `{"data":[{"id":"alpha:free"},{"id":"beta"},{"id":"gamma:free"}]}`,
			config: func(base string) *config.Config {
				return &config.Config{CodexKey: []internalconfig.CodexKey{{APIKey: "test-key", BaseURL: base + "/v1", Models: []internalconfig.CodexModel{{Name: "*:free"}}}}}
			},
		},
		{
			name: "xai", provider: "xai", basePath: "/v1", path: "/v1/models",
			response: `{"data":[{"id":"alpha:free"},{"id":"beta"},{"id":"gamma:free"}]}`,
			config: func(base string) *config.Config {
				return &config.Config{XAIKey: []internalconfig.XAIKey{{APIKey: "test-key", BaseURL: base + "/v1", Models: []internalconfig.XAIModel{{Name: "*:free"}}}}}
			},
		},
		{
			name: "openai compatibility", provider: "openai-compatibility", basePath: "/v1", path: "/v1/models",
			response: `{"data":[{"id":"alpha:free"},{"id":"beta"},{"id":"gamma:free"}]}`,
			config: func(base string) *config.Config {
				return &config.Config{OpenAICompatibility: []internalconfig.OpenAICompatibility{{
					Name: "custom", BaseURL: base + "/v1",
					Models:        []internalconfig.OpenAICompatibilityModel{{Name: "*:free"}},
					APIKeyEntries: []internalconfig.OpenAICompatibilityAPIKey{{APIKey: "test-key"}},
				}}}
			},
			attrs: map[string]string{"compat_name": "custom", "config_index": "0"},
		},
	}

	for _, tt := range tests {
		for _, cached := range []bool{false, true} {
			if cached && tt.provider != "openai-compatibility" {
				continue
			}
			name := tt.name
			if cached {
				name += "/cached"
			}
			t.Run(name, func(t *testing.T) {
				server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
					if r.URL.Path != tt.path {
						t.Errorf("model list path = %q, want %q", r.URL.Path, tt.path)
					}
					w.Header().Set("Content-Type", "application/json")
					_, _ = io.WriteString(w, tt.response)
				}))
				defer server.Close()

				attrs := map[string]string{"api_key": "test-key", "base_url": server.URL + tt.basePath}
				for key, value := range tt.attrs {
					attrs[key] = value
				}
				auth := &coreauth.Auth{ID: "mask-" + name, Provider: tt.provider, Attributes: attrs}
				cfg := tt.config(server.URL)
				service := &Service{cfg: cfg}
				var cache *openAICompatibilityRegistrationCache
				if cached {
					cache = newOpenAICompatibilityRegistrationCacheForConfig(cfg)
				}
				t.Cleanup(func() { GlobalModelRegistry().UnregisterClient(auth.ID) })

				service.registerModelsForAuthWithCache(t.Context(), auth, cache)

				var ids []string
				for _, model := range GlobalModelRegistry().GetModelsForClient(auth.ID) {
					if model != nil {
						ids = append(ids, model.ID)
					}
				}
				sort.Strings(ids)
				if want := []string{"alpha:free", "gamma:free"}; !reflect.DeepEqual(ids, want) {
					t.Fatalf("registered models = %v, want %v", ids, want)
				}
			})
		}
	}
}
