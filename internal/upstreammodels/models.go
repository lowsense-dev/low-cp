// Package upstreammodels discovers model IDs from provider APIs.
package upstreammodels

import (
	"context"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"sort"
	"strings"

	"github.com/MoeForge/moego/json"
	"github.com/MoeForge/moego/ojson"
)

// Request identifies one provider model-list endpoint and its credential.
type Request struct {
	Family  string
	BaseURL string
	APIKey  string
	Headers map[string]string
}

// Model is one model advertised by a provider's model-list endpoint.
type Model struct {
	ID            string
	ContextLength int
}

// BuildRequest builds the provider-specific model-list request.
func BuildRequest(ctx context.Context, body Request) (*http.Request, error) {
	base := strings.TrimRight(strings.TrimSpace(body.BaseURL), "/")
	var target string
	switch body.Family {
	case "openai-compatibility", "codex", "xai":
		if base == "" {
			return nil, fmt.Errorf("base_url is required")
		}
		target = base + "/models"
	case "claude":
		if base == "" {
			base = "https://api.anthropic.com"
		}
		target = base + "/v1/models?limit=1000"
	case "gemini", "interactions":
		if base == "" {
			base = "https://generativelanguage.googleapis.com"
		}
		target = base + "/v1beta/models?pageSize=1000"
	default:
		return nil, fmt.Errorf("model listing is not supported for %q", body.Family)
	}
	if u, err := url.Parse(target); err != nil || (u.Scheme != "http" && u.Scheme != "https") || u.Host == "" {
		return nil, fmt.Errorf("invalid base_url")
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, target, nil)
	if err != nil {
		return nil, err
	}
	switch body.Family {
	case "claude":
		req.Header.Set("x-api-key", body.APIKey)
		req.Header.Set("anthropic-version", "2023-06-01")
	case "gemini", "interactions":
		req.Header.Set("x-goog-api-key", body.APIKey)
	default:
		req.Header.Set("Authorization", "Bearer "+body.APIKey)
	}
	for k, v := range body.Headers {
		// "$X" headers copy a client header at request time; there is no client here.
		if !strings.HasPrefix(v, "$") {
			req.Header.Set(k, v)
		}
	}
	req.Header.Set("Accept", "application/json")
	return req, nil
}

// FetchModels performs one model-list request and parses its response.
func FetchModels(client *http.Client, req *http.Request) ([]Model, error) {
	resp, err := client.Do(req)
	if err != nil {
		return nil, fmt.Errorf("request failed: %w", err)
	}
	defer func() { _ = resp.Body.Close() }()
	data, err := io.ReadAll(io.LimitReader(resp.Body, 8<<20))
	if err != nil {
		return nil, fmt.Errorf("failed to read response")
	}
	if resp.StatusCode != http.StatusOK {
		text := strings.TrimSpace(string(data))
		if len(text) > 300 {
			text = text[:300] + "…"
		}
		return nil, fmt.Errorf("upstream returned %d: %s", resp.StatusCode, text)
	}
	return ParseModels(data), nil
}

// Fetch performs one model-list request and returns the model IDs.
func Fetch(client *http.Client, req *http.Request) ([]string, error) {
	models, err := FetchModels(client, req)
	if err != nil {
		return nil, err
	}
	ids := make([]string, len(models))
	for i, model := range models {
		ids[i] = model.ID
	}
	return ids, nil
}

// Parse returns the model IDs from an OpenAI/Anthropic ({"data":[{"id"}]})
// or Gemini ({"models":[{"name":"models/x"}]}) list response.
func Parse(data []byte) []string {
	models := ParseModels(data)
	ids := make([]string, len(models))
	for i, model := range models {
		ids[i] = model.ID
	}
	return ids
}

// ParseModels reads OpenAI/Anthropic ({"data":[{"id"}]}) and Gemini
// ({"models":[{"name":"models/x"}]}) list responses and keeps the
// advertised context window when the provider reports one.
func ParseModels(data []byte) []Model {
	seen := map[string]bool{}
	out := []Model{}
	add := func(id string, contextLength int) {
		id = strings.TrimPrefix(strings.TrimSpace(id), "models/")
		if id == "" || seen[id] {
			return
		}
		seen[id] = true
		out = append(out, Model{ID: id, ContextLength: contextLength})
	}
	root := ojson.ParseBytes(data)
	for _, field := range []string{"data", "models"} {
		root.Get(field).ForEach(func(_, item ojson.Result) bool {
			if item.Type == ojson.String {
				add(item.String(), 0)
			} else {
				add(firstNonEmpty(item.Get("id").String(), item.Get("name").String()), contextLengthOf(item))
			}
			return true
		})
	}
	if len(out) == 0 && json.Valid(data) && root.IsArray() {
		root.ForEach(func(_, item ojson.Result) bool {
			add(item.Get("id").String(), contextLengthOf(item))
			return true
		})
	}
	sort.Slice(out, func(i, j int) bool { return out[i].ID < out[j].ID })
	return out
}

// contextLengthOf returns the context window a provider advertises for one
// model entry, across the field names used by compatible APIs.
func contextLengthOf(item ojson.Result) int {
	for _, field := range []string{
		"context_length",
		"context_window",
		"max_context_length",
		"max_model_len",
		"input_token_limit",
		"inputTokenLimit",
		"max_input_tokens",
		"limit.context",
	} {
		if n := item.Get(field).Int(); n > 0 {
			return int(n)
		}
	}
	if n := item.Get("top_provider.context_length").Int(); n > 0 {
		return int(n)
	}
	return 0
}

func firstNonEmpty(values ...string) string {
	for _, value := range values {
		if value != "" {
			return value
		}
	}
	return ""
}
