package openai

import (
	"net/http"
	"net/http/httptest"
	"slices"
	"testing"

	"github.com/MoeForge/moego/json"
	"github.com/gin-gonic/gin"
	"github.com/router-for-me/CLIProxyAPI/v8/internal/config"
	"github.com/router-for-me/CLIProxyAPI/v8/internal/registry"
	"github.com/router-for-me/CLIProxyAPI/v8/sdk/api/handlers"
)

func TestOpenAIModelsExposeContextLengthAndProviders(t *testing.T) {
	gin.SetMode(gin.TestMode)
	modelRegistry := registry.GetGlobalRegistry()
	clientIDs := []string{"openai-models-providers-a", "openai-models-providers-b"}
	modelRegistry.RegisterClient(clientIDs[0], "openai-compatible-provider-a", []*registry.ModelInfo{
		{ID: "context-model", Object: "model", OwnedBy: "provider-a"},
		{ID: "no-context-model", Object: "model", OwnedBy: "provider-a"},
	})
	modelRegistry.RegisterClient(clientIDs[1], "openai-compatible-provider-b", []*registry.ModelInfo{
		{ID: "context-model", Object: "model", OwnedBy: "provider-b", InputTokenLimit: 65536},
	})
	t.Cleanup(func() {
		for _, clientID := range clientIDs {
			modelRegistry.UnregisterClient(clientID)
		}
	})

	engine := gin.New()
	engine.GET("/v1/models", NewOpenAIAPIHandler(handlers.NewBaseAPIHandlers(&config.SDKConfig{}, nil)).OpenAIModels)
	recorder := httptest.NewRecorder()
	engine.ServeHTTP(recorder, httptest.NewRequest(http.MethodGet, "/v1/models", nil))
	if recorder.Code != http.StatusOK {
		t.Fatalf("status = %d; body=%s", recorder.Code, recorder.Body.String())
	}

	var payload struct {
		Data []struct {
			ID            string   `json:"id"`
			ContextLength *int64   `json:"context_length"`
			Providers     []string `json:"providers"`
		} `json:"data"`
	}
	if errUnmarshal := json.Unmarshal(recorder.Body.Bytes(), &payload); errUnmarshal != nil {
		t.Fatal(errUnmarshal)
	}
	type gotModel struct {
		contextLength *int64
		providers     []string
	}
	got := make(map[string]gotModel, len(payload.Data))
	for _, model := range payload.Data {
		got[model.ID] = gotModel{contextLength: model.ContextLength, providers: model.Providers}
	}

	shared := got["context-model"]
	if shared.contextLength == nil || *shared.contextLength != 65536 {
		t.Fatalf("context-model context_length = %v, want 65536; body=%s", shared.contextLength, recorder.Body.String())
	}
	if want := []string{"provider-a", "provider-b"}; !slices.Equal(shared.providers, want) {
		t.Fatalf("context-model providers = %v, want %v; body=%s", shared.providers, want, recorder.Body.String())
	}

	plain := got["no-context-model"]
	if plain.contextLength != nil {
		t.Fatalf("no-context-model context_length = %v, want omitted; body=%s", *plain.contextLength, recorder.Body.String())
	}
	if want := []string{"provider-a"}; !slices.Equal(plain.providers, want) {
		t.Fatalf("no-context-model providers = %v, want %v; body=%s", plain.providers, want, recorder.Body.String())
	}
}
