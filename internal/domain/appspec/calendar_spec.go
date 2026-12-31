package appspec

import (
	"fmt"
	"strings"
)

// CalendarSpec binds a collection's calendar view to its date, title, and
// optional grouping fields (yaml `calendar:`).
type CalendarSpec struct {
	StartField    string `yaml:"startField"`
	EndField      string `yaml:"endField,omitempty"`
	TitleField    string `yaml:"titleField"`
	AllDayField   string `yaml:"allDayField,omitempty"`
	SubtitleField string `yaml:"subtitleField,omitempty"`
	ColorField    string `yaml:"colorField,omitempty"`
}

func viewUsesCalendarMode(v ViewSpec) bool {
	if v.DefaultView == "calendar" {
		return true
	}
	for _, mode := range v.Views {
		if mode == "calendar" {
			return true
		}
	}
	return false
}

func validateCollectionCalendarView(v ViewSpec, models map[string]ModelSpec) error {
	model, ok := models[strings.TrimSpace(v.Model)]
	if !ok {
		return fmt.Errorf("view %q references unknown model %q", v.Name, v.Model)
	}
	if v.Calendar == nil {
		return fmt.Errorf("view %q calendar view requires calendar binding", v.Name)
	}
	return validateCalendarSpec(v.Name, v.Calendar, model)
}

func validateCalendarSpec(view string, spec *CalendarSpec, model ModelSpec) error {
	if spec == nil {
		return nil
	}
	fields := mapFieldSet(model)
	required := []struct {
		label string
		value string
	}{
		{"startField", spec.StartField},
		{"titleField", spec.TitleField},
	}
	for _, item := range required {
		field := strings.TrimSpace(item.value)
		if field == "" {
			return fmt.Errorf("view %q calendar %s is required", view, item.label)
		}
		if _, ok := fields[field]; !ok {
			return fmt.Errorf("view %q calendar %s %q is not a model field", view, item.label, item.value)
		}
	}
	optional := []struct {
		label string
		value string
	}{
		{"endField", spec.EndField},
		{"allDayField", spec.AllDayField},
		{"subtitleField", spec.SubtitleField},
		{"colorField", spec.ColorField},
	}
	for _, item := range optional {
		field := strings.TrimSpace(item.value)
		if field == "" {
			continue
		}
		if _, ok := fields[field]; !ok {
			return fmt.Errorf("view %q calendar %s %q is not a model field", view, item.label, item.value)
		}
	}
	return nil
}
