package cliproxy

import (
	"context"
	"net/http"
	"strings"
	"time"

	"github.com/router-for-me/CLIProxyAPI/v8/internal/thinking"
	"github.com/router-for-me/CLIProxyAPI/v8/internal/upstreammodels"
	coreauth "github.com/router-for-me/CLIProxyAPI/v8/sdk/cliproxy/auth"
	"github.com/router-for-me/CLIProxyAPI/v8/sdk/config"
	log "github.com/sirupsen/logrus"
)

const upstreamModelsDiscoveryTimeout = 30 * time.Second

// upstreamModelList fetches the provider's own model list for an API-key auth.
func upstreamModelList(ctx context.Context, family string, auth *coreauth.Auth) ([]upstreammodels.Model, error) {
	if auth == nil || auth.Attributes == nil || strings.TrimSpace(auth.Attributes["api_key"]) == "" {
		return nil, nil
	}
	if ctx == nil {
		ctx = context.Background()
	}
	requestCtx, cancel := context.WithTimeout(ctx, upstreamModelsDiscoveryTimeout)
	defer cancel()
	req, err := upstreammodels.BuildRequest(requestCtx, upstreammodels.Request{
		Family:  family,
		BaseURL: auth.Attributes["base_url"],
		APIKey:  auth.Attributes["api_key"],
		Headers: upstreamModelHeaders(auth.Attributes),
	})
	if err != nil {
		return nil, err
	}
	return upstreammodels.FetchModels(http.DefaultClient, req)
}

// enrichConfiguredModelContexts fills missing context windows from the
// provider's model list. Configured lists skip discovery, but their entries can
// still borrow limits advertised by the same upstream.
func enrichConfiguredModelContexts(ctx context.Context, family string, auth *coreauth.Auth, models []*ModelInfo) []*ModelInfo {
	if len(models) == 0 {
		return models
	}
	missing := false
	for _, model := range models {
		if model != nil && !modelContextKnown(model) {
			missing = true
			break
		}
	}
	if !missing {
		return models
	}
	discovered, err := upstreamModelList(ctx, family, auth)
	if err != nil || len(discovered) == 0 {
		return models
	}
	lengths := make(map[string]int, len(discovered))
	for _, item := range discovered {
		if item.ContextLength > 0 {
			lengths[item.ID] = item.ContextLength
		}
	}
	out := make([]*ModelInfo, len(models))
	copy(out, models)
	enriched := false
	for i, model := range models {
		if model == nil || modelContextKnown(model) {
			continue
		}
		upstreamName := strings.TrimSpace(model.MetadataModelID)
		if upstreamName == "" {
			upstreamName = strings.TrimSpace(model.ID)
		}
		if parsed := thinking.ParseSuffix(upstreamName); parsed.ModelName != "" {
			upstreamName = parsed.ModelName
		}
		length := lengths[upstreamName]
		if length <= 0 {
			continue
		}
		clone := *model
		clone.ContextLength = length
		out[i] = &clone
		enriched = true
	}
	if !enriched {
		return models
	}
	return out
}

func modelContextKnown(model *ModelInfo) bool {
	return model != nil && (model.ContextLength > 0 || model.InputTokenLimit > 0)
}

func upstreamModelHeaders(attrs map[string]string) map[string]string {
	headers := make(map[string]string)
	for key, value := range attrs {
		if name := strings.TrimSpace(strings.TrimPrefix(key, "header:")); name != key && name != "" {
			headers[name] = value
		}
	}
	if len(headers) == 0 {
		return nil
	}
	return headers
}

// configuredModelPatterns returns the configured upstream model names and
// reports whether any entry is a wildcard mask (contains '*').
func configuredModelPatterns[T modelEntry](models []T) ([]string, bool) {
	patterns := make([]string, 0, len(models))
	masked := false
	for _, model := range models {
		name := strings.TrimSpace(model.GetName())
		if name == "" {
			continue
		}
		if strings.Contains(name, "*") {
			masked = true
		}
		patterns = append(patterns, name)
	}
	return patterns, masked
}

// filterModelsByMasks keeps models whose ID or upstream name matches any
// case-insensitive '*' pattern. An empty pattern list keeps everything.
func filterModelsByMasks(models []*ModelInfo, patterns []string) []*ModelInfo {
	if len(patterns) == 0 {
		return models
	}
	normalized := make([]string, 0, len(patterns))
	for _, pattern := range patterns {
		if p := strings.ToLower(strings.TrimSpace(pattern)); p != "" {
			normalized = append(normalized, p)
		}
	}
	if len(normalized) == 0 {
		return nil
	}
	out := make([]*ModelInfo, 0, len(models))
	for _, model := range models {
		if model == nil {
			continue
		}
		id := strings.ToLower(strings.TrimSpace(model.ID))
		upstreamName := strings.ToLower(strings.TrimSpace(model.MetadataModelID))
		matched := false
		for _, pattern := range normalized {
			if matchWildcard(pattern, id) || (upstreamName != "" && matchWildcard(pattern, upstreamName)) {
				matched = true
				break
			}
		}
		if matched {
			out = append(out, model)
		}
	}
	return out
}

func (s *Service) upstreamModelsOrFallback(ctx context.Context, family string, auth *coreauth.Auth, fallback []*ModelInfo, ownedBy, modelType, metadataChannel string) []*ModelInfo {
	models, err := upstreamModelList(ctx, family, auth)
	if err != nil || len(models) == 0 {
		if err != nil {
			log.WithError(err).Warnf("model discovery failed for %s; keeping the existing catalog", family)
		}
		return fallback
	}
	return buildDiscoveredModels(models, ownedBy, modelType, metadataChannel)
}

func (s *Service) upstreamOpenAICompatibilityModels(ctx context.Context, auth *coreauth.Auth, name string) []*ModelInfo {
	models, err := upstreamModelList(ctx, "openai-compatibility", auth)
	if err != nil || len(models) == 0 {
		if err != nil {
			log.WithError(err).Warnf("model discovery failed for OpenAI-compatible provider %s", name)
		}
		return nil
	}
	return buildOpenAICompatibilityConfigModels(&config.OpenAICompatibility{Name: name, Models: discoveredModelEntries(models)})
}

func buildDiscoveredModels(models []upstreammodels.Model, ownedBy, modelType, metadataChannel string) []*ModelInfo {
	return buildConfigModels(discoveredModelEntries(models), ownedBy, modelType, metadataChannel)
}

func discoveredModelEntries(models []upstreammodels.Model) []config.OpenAICompatibilityModel {
	entries := make([]config.OpenAICompatibilityModel, 0, len(models))
	for _, model := range models {
		entries = append(entries, config.OpenAICompatibilityModel{Name: model.ID, MaxContextLength: model.ContextLength})
	}
	return entries
}
