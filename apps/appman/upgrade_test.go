package appman

import "testing"

func TestParseResolutions(t *testing.T) {
	got, err := parseResolutions(`[{"path":"title","side":"tip"},{"path":"views.List","side":"code"}]`)
	if err != nil {
		t.Fatal(err)
	}
	if got["title"] != "ours" || got["views.List"] != "theirs" {
		t.Fatalf("resolutions = %#v", got)
	}
	if _, err := parseResolutions(""); err != nil {
		t.Fatal(err)
	}
	if _, err := parseResolutions(`[{"path":"title","side":"both"}]`); err == nil {
		t.Fatal("expected side error")
	}
}
