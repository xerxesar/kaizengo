package module

import (
	"errors"
	"testing"
)

type fakeApp struct {
	name  string
	setup error
	mount error
}

func (f fakeApp) Manifest() Manifest { return Manifest{Name: f.name, Version: "1.0.0"} }
func (f fakeApp) Setup(*Host) error  { return f.setup }
func (f fakeApp) Mount(*Host) error  { return f.mount }

// A broken app (e.g. identity before upgrade) must not stop the platform:
// healthy apps still load/mount and the failure is recorded for appman.
func TestLoadContinuesPastFailedSetup(t *testing.T) {
	reg := NewRegistry()
	reg.Register(fakeApp{name: "broken", setup: errors.New(`column "company_id" does not exist`)})
	reg.Register(fakeApp{name: "appman"})

	host := NewHost(nil, nil)
	if err := Load(host, reg, []string{"broken", "appman"}); err != nil {
		t.Fatalf("Load: %v", err)
	}
	if len(host.Loaded) != 1 || host.Loaded[0].Name != "appman" {
		t.Fatalf("Loaded = %+v, want [appman]", host.Loaded)
	}
	msg, failed := host.Failure("broken")
	if !failed || msg == "" {
		t.Fatalf("expected recorded failure for broken, got %q %v", msg, failed)
	}
}

func TestLoadContinuesPastFailedMount(t *testing.T) {
	reg := NewRegistry()
	reg.Register(fakeApp{name: "badmount", mount: errors.New("boom")})
	reg.Register(fakeApp{name: "ok"})

	host := NewHost(nil, nil)
	if err := Load(host, reg, []string{"badmount", "ok"}); err != nil {
		t.Fatalf("Load: %v", err)
	}
	if len(host.Loaded) != 1 || host.Loaded[0].Name != "ok" {
		t.Fatalf("Loaded = %+v, want [ok]", host.Loaded)
	}
	if _, failed := host.Failure("badmount"); !failed {
		t.Fatal("expected recorded failure for badmount")
	}
}
