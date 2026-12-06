package auth

import (
	"context"
	"testing"

	cliproxyexecutor "github.com/router-for-me/CLIProxyAPI/v8/sdk/cliproxy/executor"
)

func TestRandomSelectorSpreadsAcrossAvailableAuths(t *testing.T) {
	selector := &RandomSelector{}
	auths := []*Auth{{ID: "a"}, {ID: "b"}, {ID: "c"}}

	counts := map[string]int{}
	for i := 0; i < 300; i++ {
		got, err := selector.Pick(context.Background(), "gemini", "", cliproxyexecutor.Options{}, auths)
		if err != nil {
			t.Fatalf("Pick() #%d error = %v", i, err)
		}
		counts[got.ID]++
	}

	for _, id := range []string{"a", "b", "c"} {
		if counts[id] < 50 {
			t.Fatalf("credential %s picked %d times out of 300; expected a roughly even spread: %v", id, counts[id], counts)
		}
	}
}

func TestRandomSelectorRejectsEmptyPool(t *testing.T) {
	selector := &RandomSelector{}
	if _, err := selector.Pick(context.Background(), "gemini", "", cliproxyexecutor.Options{}, nil); err == nil {
		t.Fatal("Pick() error = nil, want an error for an empty pool")
	}
}
