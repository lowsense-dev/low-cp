package api

import (
	"net/http"
	"net/http/httptest"
	"slices"
	"testing"

	"github.com/MoeForge/moego/json"
	"github.com/gin-gonic/gin"
	"github.com/router-for-me/CLIProxyAPI/v8/internal/home"
)

func TestHomeModelsExposeContextLengthAndProviders(t *testing.T) {
	server := newTestServer(t)
	server.cfg.Home.Enabled = true
	engine := gin.New()
	engine.GET("/v1/models", server.unifiedModelsHandler(nil, nil))

	previousHome := home.Current()
	home.SetCurrent(newHomeCatalogClient(t, `{
		"openai": [{"id": "home-model", "context_length": 262144}, {"id": "home-model-no-context"}],
		"zeta": [{"id": "home-model", "context_length": 524288}]
	}`))
	t.Cleanup(func() { home.SetCurrent(previousHome) })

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

	shared := got["home-model"]
	if shared.contextLength == nil || *shared.contextLength != 524288 {
		t.Fatalf("home-model context_length = %v, want 524288; body=%s", shared.contextLength, recorder.Body.String())
	}
	if want := []string{"openai", "zeta"}; !slices.Equal(shared.providers, want) {
		t.Fatalf("home-model providers = %v, want %v; body=%s", shared.providers, want, recorder.Body.String())
	}

	plain := got["home-model-no-context"]
	if plain.contextLength != nil {
		t.Fatalf("home-model-no-context context_length = %v, want omitted; body=%s", *plain.contextLength, recorder.Body.String())
	}
	if want := []string{"openai"}; !slices.Equal(plain.providers, want) {
		t.Fatalf("home-model-no-context providers = %v, want %v; body=%s", plain.providers, want, recorder.Body.String())
	}
}
