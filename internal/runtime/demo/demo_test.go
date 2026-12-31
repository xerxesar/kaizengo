package demo

import "testing"

func TestParseScale(t *testing.T) {
	cases := []struct {
		in     string
		label  string
		factor int
		err    bool
	}{
		{"", "medium", 2, false},
		{"small", "small", 1, false},
		{"medium", "medium", 2, false},
		{"large", "large", 5, false},
		{"3", "x3", 3, false},
		{"0", "", 0, true},
		{"bogus", "", 0, true},
		{"51", "", 0, true},
	}
	for _, tc := range cases {
		label, factor, err := ParseScale(tc.in)
		if tc.err {
			if err == nil {
				t.Errorf("ParseScale(%q): expected error", tc.in)
			}
			continue
		}
		if err != nil || label != tc.label || factor != tc.factor {
			t.Errorf("ParseScale(%q) = %q,%d,%v want %q,%d", tc.in, label, factor, err, tc.label, tc.factor)
		}
	}
}

func TestSeederCoverageIncludesAllApps(t *testing.T) {
	apps := Apps()
	if len(apps) < 20 {
		t.Fatalf("expected seeders for all bundled apps, got %d: %v", len(apps), apps)
	}
	for _, want := range []string{
		"identity", "permissions", "auth", "preferences", "home", "ai",
		"hellospec", "inventory", "billing", "maps", "storage", "forms",
		"website", "automation", "duties", "mines", "procure",
		"appman", "audit", "settings", "status", "typesense",
	} {
		found := false
		for _, app := range apps {
			if app == want {
				found = true
				break
			}
		}
		if !found {
			t.Errorf("missing demo seeder coverage for %q", want)
		}
	}
}

func TestDeterministicIDsAndOrgTag(t *testing.T) {
	e := &env{orgID: "e1c8df46-ab59-4bcf-b0e4-de5200ae3d5c", orgTag: orgTag("e1c8df46-ab59-4bcf-b0e4-de5200ae3d5c")}
	a := e.id("mines", "borehole", "borehole-001")
	b := e.id("mines", "borehole", "borehole-001")
	c := e.id("mines", "borehole", "borehole-002")
	if a != b || a == c {
		t.Fatalf("ids not deterministic/distinct: %q %q %q", a, b, c)
	}
	if e.orgTag != "e1c8" {
		t.Fatalf("orgTag = %q", e.orgTag)
	}
}
