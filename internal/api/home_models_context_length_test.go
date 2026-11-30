package api

import (
	"net/http"
	"net/http/httptest"
	"testing"

	"github.com/MoeForge/moego/json"
	"github.com/gin-gonic/gin"
	"github.com/router-for-me/CLIProxyAPI/v8/internal/home"
)

func TestHomeModelsExposeContextLength(t *testing.T) {
	server := newTestServer(t)
	server.cfg.Home.Enabled = true
	engine := gin.New()
	engine.GET("/v1/models", server.unifiedModelsHandler(nil, nil))

	previousHome := home.Current()
	home.SetCurrent(newHomeCatalogClient(t, `{"openai":[{"id":"home-model","context_length":262144},{"id":"home-model-no-context"}]}`))
	t.Cleanup(func() { home.SetCurrent(previousHome) })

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
	if got["home-model"] == nil || *got["home-model"] != 262144 {
		t.Fatalf("home-model context_length = %v, want 262144; body=%s", got["home-model"], recorder.Body.String())
	}
	if got["home-model-no-context"] != nil {
		t.Fatalf("home-model-no-context context_length = %v, want omitted; body=%s", *got["home-model-no-context"], recorder.Body.String())
	}
}
