package engine

import (
	"reflect"
	"testing"

	"kaizengo/internal/domain/appspec"
)

func TestSplitInstalledDropsMissingDirs(t *testing.T) {
	// known = present on disk AND compiled-in. "ghost" is present in the
	// set's caller sense only if wired; here it is absent from known, so it
	// drops like a deleted dir. "catalog" was deleted from disk entirely.
	known := toSet([]string{"appman", "home", "inventory"})
	keep, drop := splitInstalled([]string{"catalog", "ghost", "home", "inventory"}, known)
	if !reflect.DeepEqual(keep, []string{"home", "inventory"}) {
		t.Fatalf("keep = %v, want [core inventory]", keep)
	}
	if !reflect.DeepEqual(drop, []string{"catalog", "ghost"}) {
		t.Fatalf("drop = %v, want [catalog ghost]", drop)
	}
}

func TestAppLaneUpgradeBeatsSystem(t *testing.T) {
	info := AppInfo{Name: "home", Installed: true, AutoInstall: true, InstalledVersion: "0.1.0"}
	info.markUpgrade("0.2.0")
	if info.Lane() != "upgrade" {
		t.Fatalf("lane = %s, want upgrade", info.Lane())
	}
	if !info.Upgrade {
		t.Fatal("expected upgrade flag")
	}
}

func TestAppLaneConflictHoldsVersion(t *testing.T) {
	info := AppInfo{
		Name: "hellospec", Installed: true, AutoInstall: false,
		InstalledVersion: "0.5.0",
		Conflicts:        []appspec.Conflict{{Path: "title", Ours: "a", Theirs: "b"}},
	}
	info.applyDomain(DomainInfo{
		RebaseStatus: "conflict",
		Conflicts:    info.Conflicts,
	})
	info.markUpgrade("0.5.1")
	if info.Lane() != "conflict" {
		t.Fatalf("lane = %s, want conflict", info.Lane())
	}
	if !info.blocked() {
		t.Fatal("expected upgrade to stay blocked")
	}
}

func TestAppLaneMigrateAndDrift(t *testing.T) {
	migrate := AppInfo{Installed: true, InstalledVersion: "1.0.0"}
	migrate.applyDomain(DomainInfo{MigratePending: true})
	migrate.markUpgrade("1.0.0")
	if migrate.RebaseStatus != "migrate" || migrate.Lane() != "conflict" || !migrate.blocked() {
		t.Fatalf("migrate = %+v", migrate)
	}

	drift := AppInfo{Installed: true, InstalledVersion: "1.0.0", MigrationConflicts: []string{"002_add.sql"}}
	drift.markUpgrade("1.0.0")
	if drift.Lane() != "conflict" || !drift.Upgrade {
		t.Fatalf("drift = %+v", drift)
	}
}

func TestNeedsRebaseStaysOnUpgradeLane(t *testing.T) {
	info := AppInfo{Installed: true, InstalledVersion: "1.0.0", AutoInstall: true}
	info.applyDomain(DomainInfo{RebaseStatus: "needs_rebase"})
	info.markUpgrade("1.0.0")
	if info.Lane() != "upgrade" || !info.blocked() {
		t.Fatalf("needs_rebase = %+v lane=%s", info, info.Lane())
	}
}
