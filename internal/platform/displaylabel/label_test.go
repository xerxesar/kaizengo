package displaylabel

import "testing"

func TestFromFieldsPriority(t *testing.T) {
	cases := []struct {
		name string
		rec  map[string]any
		want string
	}{
		{"displayName wins over code", map[string]any{"displayName": "Pump", "code": "P-1", "name": "Pump Name"}, "Pump"},
		{"title is display name", map[string]any{"title": "Invoice", "code": "INV-1", "name": "Draft"}, "Invoice"},
		{"label is display name", map[string]any{"label": "Admin", "name": "admin"}, "Admin"},
		{"code before name", map[string]any{"code": "PRJ-01", "name": "Exploration"}, "PRJ-01"},
		{"name before id", map[string]any{"id": "id-1", "name": "Exploration"}, "Exploration"},
		{"id fallback", map[string]any{"id": "id-1", "code": "<nil>", "name": " "}, "id-1"},
	}
	for _, tc := range cases {
		if got := FromRecord(tc.rec); got != tc.want {
			t.Errorf("%s: got %q, want %q", tc.name, got, tc.want)
		}
	}
}
