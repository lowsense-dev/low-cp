package auth

import (
	"context"
	"fmt"
	"math/rand/v2"
	"time"

	cliproxyexecutor "github.com/router-for-me/CLIProxyAPI/v8/sdk/cliproxy/executor"
)

// RandomSelector picks a uniformly random available credential for each request.
// It keeps no per-route state, so pools whose members differ a lot in latency or
// quota spread evenly instead of favouring whichever member the ring lands on.
type RandomSelector struct{}

var _ Selector = (*RandomSelector)(nil)

func (s *RandomSelector) Pick(ctx context.Context, provider, model string, opts cliproxyexecutor.Options, auths []*Auth) (*Auth, error) {
	_ = opts
	available, err := getSelectorAvailableAuths(ctx, auths, provider, model, time.Now())
	if err != nil {
		return nil, err
	}
	available = preferCodexWebsocketAuths(ctx, provider, available)
	if len(available) == 0 {
		return nil, fmt.Errorf("no available credential for provider %s model %s", provider, model)
	}
	return available[rand.IntN(len(available))], nil
}
