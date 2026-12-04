package api

import (
	"github.com/gin-gonic/gin"
	"github.com/router-for-me/CLIProxyAPI/v8/sdk/api/handlers/openai"
)

// chatCompletion serves the panel's chat tab. The management middleware has
// already authenticated the caller, so the request runs through the regular
// OpenAI chat pipeline without an API key: model routing, account rotation and
// usage accounting are identical to /v1/chat/completions.
func (s *Server) chatCompletion(c *gin.Context) {
	openai.NewOpenAIAPIHandler(s.handlers).ChatCompletions(c)
}
