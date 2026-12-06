package config

import "testing"

func TestV8KeylessOpenAICompatProviderParses(t *testing.T) {
	raw := `config-version: 8
api-keys:
  openai-compatibility:
    - name: local-keyless
      base-url: http://127.0.0.1:9999/v1
      models:
        - name: demo
`
	cfg, err := ParseConfigBytes([]byte(raw))
	if err != nil {
		t.Fatalf("keyless provider rejected: %v", err)
	}
	if len(cfg.OpenAICompatibility) != 1 {
		t.Fatalf("OpenAICompatibility length = %d, want 1", len(cfg.OpenAICompatibility))
	}
	provider := cfg.OpenAICompatibility[0]
	if provider.BaseURL != "http://127.0.0.1:9999/v1" {
		t.Fatalf("BaseURL = %q", provider.BaseURL)
	}
	if len(provider.APIKeyEntries) != 0 {
		t.Fatalf("APIKeyEntries = %d, want 0 for a keyless provider", len(provider.APIKeyEntries))
	}
}

func TestV8KeylessCodexProviderParses(t *testing.T) {
	raw := `config-version: 8
api-keys:
  codex:
    - name: local-keyless
      base-url: http://127.0.0.1:9999/v1
`
	if _, err := ParseConfigBytes([]byte(raw)); err != nil {
		t.Fatalf("keyless codex provider rejected: %v", err)
	}
}
