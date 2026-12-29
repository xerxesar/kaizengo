package appspec

import (
	"reflect"
	"strings"
	"testing"
)

func TestValidateAppColor(t *testing.T) {
	for _, raw := range []string{"", "  ", "#fff", "#2563eb", "#2563EB80", "rebeccapurple", "var(--kg-primary)", "  #0ea5e9  "} {
		if err := ValidateAppColor(raw); err != nil {
			t.Errorf("ValidateAppColor(%q) unexpected error: %v", raw, err)
		}
	}
	for _, raw := range []string{"#12", "#12345", "rgb(1, 2, 3)", "red; background: blue", "url(x)"} {
		if err := ValidateAppColor(raw); err == nil {
			t.Errorf("ValidateAppColor(%q) expected error", raw)
		}
	}
}

func TestNormalizeCategories(t *testing.T) {
	got := NormalizeCategories([]string{" Operations ", "operations", "Workspace", "", "  "})
	want := []string{"Operations", "Workspace"}
	if !reflect.DeepEqual(got, want) {
		t.Fatalf("NormalizeCategories = %v, want %v", got, want)
	}
}

func TestValidateCategories(t *testing.T) {
	if err := ValidateCategories([]string{"Operations", "Field & Maps"}); err != nil {
		t.Fatalf("unexpected error: %v", err)
	}
	if err := ValidateCategories([]string{""}); err == nil {
		t.Fatal("empty category should fail")
	}
	if err := ValidateCategories([]string{"bad\ncategory"}); err == nil {
		t.Fatal("control characters should fail")
	}
	if err := ValidateCategories([]string{strings.Repeat("x", 61)}); err == nil {
		t.Fatal("long category should fail")
	}
}

func TestAppearanceRoundTrip(t *testing.T) {
	spec, err := Parse([]byte(`
name: demo
title: Demo
summary: Demo app
icon: ClipboardList
color: "#2563eb"
categories: [Operations, Workspace]
`))
	if err != nil {
		t.Fatal(err)
	}
	if spec.Color != "#2563eb" || !reflect.DeepEqual(spec.Categories, []string{"Operations", "Workspace"}) {
		t.Fatalf("parsed = %+v", spec)
	}
	doc, err := MarshalDomain(spec)
	if err != nil {
		t.Fatal(err)
	}
	back, err := Parse(doc)
	if err != nil {
		t.Fatalf("parse rendered spec: %v\n%s", err, doc)
	}
	if back.Color != spec.Color || !reflect.DeepEqual(back.Categories, spec.Categories) {
		t.Fatalf("round trip mismatch: %+v vs %+v", back, spec)
	}
}
