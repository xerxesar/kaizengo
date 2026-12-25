package appspec

import (
	"reflect"
	"testing"
)

func TestHomePagesMarshalRoundTrip(t *testing.T) {
	base, err := LoadFile("../../../apps/home/app.yaml")
	if err != nil {
		t.Fatal(err)
	}
	doc, err := MarshalDomain(base)
	if err != nil {
		t.Fatal(err)
	}
	full, err := Parse(doc)
	if err != nil {
		t.Fatal(err)
	}
	for _, name := range []string{"Notifications", "Overview", "Mail"} {
		var bp, fp PageSpec
		for _, p := range base.Pages {
			if p.Name == name {
				bp = p
			}
		}
		for _, p := range full.Pages {
			if p.Name == name {
				fp = p
			}
		}
		if !reflect.DeepEqual(bp, fp) {
			t.Fatalf("page %q\ngot  %+v\nwant %+v", name, fp, bp)
		}
	}
}
