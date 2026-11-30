package openai

import (
	"net/http"
	"net/http/httptest"
	"testing"

	"github.com/MoeForge/moego/json"
	"github.com/gin-gonic/gin"
	"github.com/router-for-me/CLIProxyAPI/v8/internal/config"
	"github.com/router-for-me/CLIProxyAPI/v8/internal/registry"
	"github.com/router-for-me/CLIProxyAPI/v8/sdk/api/handlers"
)

func TestOpenAIModelsExposeContextLength(t *testing.T) {
	gin.SetMode(gin.TestMode)
	clientID := "openai-models-context-length-test"
	modelRegistry := registry.GetGlobalRegistry()
	modelRegistry.RegisterClient(clientID, "openai-compatibility", []*registry.ModelInfo{
		{ID: "context-model", Object: "model", OwnedBy: "test", ContextLength: 131072},
		{ID: "no-context-model", Object: "model", OwnedBy: "test"},
	})
	t.Cleanup(func() { modelRegistry.UnregisterClient(clientID) })

	engine := gin.New()
	engine.GET("/v1/models", NewOpenAIAPIHandler(handlers.NewBaseAPIHandlers(&config.SDKConfig{}, nil)).OpenAIModels)
	recorder := httptest.NewRecorder()
	engine.ServeHTTP(recorder, httptest.NewRequest(http.MethodGet, "/v1/models", nil))
	if recorder.Code != http.StatusOK {
		t.Fatalf("status = %d; body=%s", recorder.Code, recorder.Body.String())
	}

	var payload struct {
		Data []struct {
			ID            string `json:"id"`
			ContextLength *int64 `json:"context_length"`
		} `json:"data"`
	}
	if errUnmarshal := json.Unmarshal(recorder.Body.Bytes(), &payload); errUnmarshal != nil {
		t.Fatal(errUnmarshal)
	}
	got := make(map[string]*int64, len(payload.Data))
	for _, model := range payload.Data {
		got[model.ID] = model.ContextLength
	}
	if got["context-model"] == nil || *got["context-model"] != 131072 {
		t.Fatalf("context-model context_length = %v, want 131072; body=%s", got["context-model"], recorder.Body.String())
	}
	if got["no-context-model"] != nil {
		t.Fatalf("no-context-model context_length = %v, want omitted; body=%s", *got["no-context-model"], recorder.Body.String())
	}
}
