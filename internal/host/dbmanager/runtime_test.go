package dbmanager

import (
	"context"
	"errors"
	"net/http"
	"path/filepath"
	"strings"
	"sync/atomic"
	"testing"
	"time"
)

func TestEnsureBuildOutlivesRequestCancel(t *testing.T) {
	dir := t.TempDir()
	t.Setenv("KaizenGo_POSTGRES_DSN", "postgres://u:p@localhost:6432/main?sslmode=disable")
	store, err := OpenStore(filepath.Join(dir, "databases.json"))
	if err != nil {
		t.Fatal(err)
	}
	started := make(chan struct{})
	release := make(chan struct{})
	var builds atomic.Int32
	rt := NewRuntime(store, func(ctx context.Context, _ string) (*Platform, error) {
		builds.Add(1)
		close(started)
		select {
		case <-ctx.Done():
			return nil, ctx.Err()
		case <-release:
		}
		if err := ctx.Err(); err != nil {
			return nil, err
		}
		return &Platform{Handler: http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
			_, _ = w.Write([]byte("ok"))
		})}, nil
	})

	reqCtx, cancel := context.WithCancel(context.Background())
	result := make(chan error, 1)
	go func() {
		result <- rt.UseDatabase(reqCtx, "main")
	}()
	<-started
	cancel()
	select {
	case err := <-result:
		if !errors.Is(err, context.Canceled) {
			t.Fatalf("canceled caller error = %v, want context.Canceled", err)
		}
	case <-time.After(time.Second):
		t.Fatal("canceled caller did not return promptly")
	}

	close(release)
	if err := rt.UseDatabase(context.Background(), "main"); err != nil {
		t.Fatalf("second caller failed: %v", err)
	}
	if got := builds.Load(); got != 1 {
		t.Fatalf("builds = %d, want 1 shared build", got)
	}
}

func TestEnsureRecoversBuildPanic(t *testing.T) {
	dir := t.TempDir()
	t.Setenv("KaizenGo_POSTGRES_DSN", "postgres://u:p@localhost:6432/main?sslmode=disable")
	store, err := OpenStore(filepath.Join(dir, "databases.json"))
	if err != nil {
		t.Fatal(err)
	}
	rt := NewRuntime(store, func(context.Context, string) (*Platform, error) {
		panic("boom")
	})
	err = rt.UseDatabase(context.Background(), "main")
	if err == nil || !strings.Contains(err.Error(), "boom") {
		t.Fatalf("panic error = %v, want boom", err)
	}
}

func TestEnsureAfterShutdownDoesNotCache(t *testing.T) {
	dir := t.TempDir()
	t.Setenv("KaizenGo_POSTGRES_DSN", "postgres://u:p@localhost:6432/main?sslmode=disable")
	store, err := OpenStore(filepath.Join(dir, "databases.json"))
	if err != nil {
		t.Fatal(err)
	}
	release := make(chan struct{})
	started := make(chan struct{})
	rt := NewRuntime(store, func(context.Context, string) (*Platform, error) {
		close(started)
		<-release
		return &Platform{Handler: http.NotFoundHandler()}, nil
	})
	go func() {
		<-started
		rt.Shutdown(context.Background())
		close(release)
	}()
	if err := rt.UseDatabase(context.Background(), "main"); err == nil {
		t.Fatal("expected error after runtime shutdown")
	}
	if names := rt.LoadedNames(); len(names) != 0 {
		t.Fatalf("platform cached after shutdown: %v", names)
	}
}
