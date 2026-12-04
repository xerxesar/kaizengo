package app

import "testing"

func TestDriftVersionsIgnoresEmptyBaseline(t *testing.T) {
	applied := map[string]string{
		"001_init": "",
		"002_add":  Checksum("create table t(id int);"),
	}
	current := map[string]string{
		"001_init": Checksum("create table t(id int);"),
		"002_add":  Checksum("create table t(id int);"),
	}
	if got := DriftVersions(applied, current); len(got) != 0 {
		t.Fatalf("drift = %v, want none", got)
	}
}

func TestDriftVersionsDetectsEdit(t *testing.T) {
	original := "create table t(id int);\n"
	edited := "create table t(id int, name text);\n"
	applied := map[string]string{"002_add": Checksum(original)}
	current := map[string]string{"002_add": Checksum(edited)}
	got := DriftVersions(applied, current)
	if len(got) != 1 || got[0] != "002_add" {
		t.Fatalf("drift = %v", got)
	}
}

func TestPendingVersions(t *testing.T) {
	applied := map[string]string{"001_init": "abc"}
	got := PendingVersions([]string{"001_init", "003_new"}, applied)
	if len(got) != 1 || got[0] != "003_new" {
		t.Fatalf("pending = %v", got)
	}
}
