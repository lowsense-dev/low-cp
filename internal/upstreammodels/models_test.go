package upstreammodels

import (
	"reflect"
	"testing"
)

func TestParseModelsContextLength(t *testing.T) {
	cases := []struct {
		name string
		raw  string
		want []Model
	}{
		{
			name: "openai compatible context_length",
			raw:  `{"object":"list","data":[{"id":"gpt-5","context_length":400000},{"id":"plain"}]}`,
			want: []Model{{ID: "gpt-5", ContextLength: 400000}, {ID: "plain"}},
		},
		{
			name: "vllm max_model_len",
			raw:  `{"data":[{"id":"local-model","max_model_len":32768}]}`,
			want: []Model{{ID: "local-model", ContextLength: 32768}},
		},
		{
			name: "gemini inputTokenLimit",
			raw:  `{"models":[{"name":"models/gemini-3-pro","inputTokenLimit":1048576}]}`,
			want: []Model{{ID: "gemini-3-pro", ContextLength: 1048576}},
		},
		{
			name: "openrouter top_provider fallback",
			raw:  `{"data":[{"id":"openrouter-model","top_provider":{"context_length":200000}}]}`,
			want: []Model{{ID: "openrouter-model", ContextLength: 200000}},
		},
		{
			name: "opencode nested limit context",
			raw:  `{"data":[{"id":"opencode-model","limit":{"context":262144,"output":32000}}]}`,
			want: []Model{{ID: "opencode-model", ContextLength: 262144}},
		},
		{
			name: "top level context_length wins",
			raw:  `{"data":[{"id":"both","context_length":128000,"max_model_len":64000}]}`,
			want: []Model{{ID: "both", ContextLength: 128000}},
		},
		{
			name: "plain string entries",
			raw:  `{"data":["alpha"]}`,
			want: []Model{{ID: "alpha"}},
		},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			if got := ParseModels([]byte(tc.raw)); !reflect.DeepEqual(got, tc.want) {
				t.Fatalf("ParseModels = %#v, want %#v", got, tc.want)
			}
		})
	}
}
