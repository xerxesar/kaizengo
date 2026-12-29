package appspec

import (
	"fmt"
	"regexp"
	"strings"
	"unicode/utf8"
)

const maxCategoryLength = 60

var (
	appColorHexRe  = regexp.MustCompile(`^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{4}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})$`)
	appColorNameRe = regexp.MustCompile(`^[a-zA-Z]+$`)
	appColorVarRe  = regexp.MustCompile(`^var\(--[a-zA-Z0-9_-]+\)$`)
)

// NormalizeAppColor trims a spec color value.
func NormalizeAppColor(raw string) string {
	return strings.TrimSpace(raw)
}

// ValidateAppColor accepts hex, named CSS colors, or a CSS custom property.
func ValidateAppColor(raw string) error {
	color := NormalizeAppColor(raw)
	if color == "" {
		return nil
	}
	if appColorHexRe.MatchString(color) || appColorNameRe.MatchString(color) || appColorVarRe.MatchString(color) {
		return nil
	}
	return fmt.Errorf("color %q must be a hex color (e.g. #2563eb), a named CSS color, or var(--token)", raw)
}

// NormalizeCategories trims and de-duplicates category names (case-insensitive),
// keeping the first spelling and order.
func NormalizeCategories(raw []string) []string {
	if len(raw) == 0 {
		return nil
	}
	out := make([]string, 0, len(raw))
	seen := make(map[string]struct{}, len(raw))
	for _, item := range raw {
		value := strings.TrimSpace(item)
		if value == "" {
			continue
		}
		key := strings.ToLower(value)
		if _, ok := seen[key]; ok {
			continue
		}
		seen[key] = struct{}{}
		out = append(out, value)
	}
	return out
}

// ValidateCategories checks category labels declared on the app.
func ValidateCategories(categories []string) error {
	for _, category := range categories {
		value := strings.TrimSpace(category)
		if value == "" {
			return fmt.Errorf("categories cannot contain an empty value")
		}
		if utf8.RuneCountInString(value) > maxCategoryLength {
			return fmt.Errorf("category %q is too long (max %d characters)", value, maxCategoryLength)
		}
		for _, r := range value {
			if r < 0x20 || r == 0x7f {
				return fmt.Errorf("category %q contains a control character", value)
			}
		}
	}
	return nil
}
