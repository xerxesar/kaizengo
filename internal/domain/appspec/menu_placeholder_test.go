package appspec_test

import (
	"strings"
	"testing"

	"kaizengo/internal/domain/appspec"
)

func TestPlaceholderMenuGroup(t *testing.T) {
	spec, err := appspec.Parse([]byte(`
name: demo
title: Demo
summary: Demo app
models:
  - name: survey
    fields:
      - { name: title, type: string }
menus:
  - id: exploration
    labelKey: demo.menu.exploration
    children:
      - { id: survey_list, labelKey: demo.menu.survey_list, model: survey }
  - id: excavation
    labelKey: demo.menu.excavation
    placeholder: true
`))
	if err != nil {
		t.Fatal(err)
	}
	if len(spec.Menus) != 2 {
		t.Fatalf("menus = %d, want 2", len(spec.Menus))
	}
	if !spec.Menus[1].Placeholder {
		t.Fatalf("excavation menu = %+v, want placeholder", spec.Menus[1])
	}
}

func TestPlaceholderMenuRejectsTargets(t *testing.T) {
	_, err := appspec.Parse([]byte(`
name: demo
title: Demo
summary: Demo app
menus:
  - id: excavation
    labelKey: demo.menu.excavation
    placeholder: true
    children:
      - { id: survey_list, labelKey: demo.menu.survey_list, view: SurveyList }
`))
	if err == nil || !strings.Contains(err.Error(), "placeholder menu") {
		t.Fatalf("err = %v, want placeholder menu rejection", err)
	}
}
