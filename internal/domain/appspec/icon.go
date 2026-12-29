package appspec

import (
	"fmt"
	"net/url"
	"os"
	"path"
	"path/filepath"
	"regexp"
	"strings"
)

// App icon kinds. A spec icon is either a Lucide icon name
// (e.g. "ClipboardList" or "lucide:clipboard-list") or a PNG/SVG file
// relative to the app directory (e.g. "assets/logo.svg").
const (
	IconKindLucide = "lucide"
	IconKindImage  = "image"

	lucideIconPrefix = "lucide:"
)

// IconRef is a parsed app icon reference.
type IconRef struct {
	Kind string // "lucide" or "image"; empty when the spec has no icon
	Name string // normalized Lucide component name, or cleaned app-relative path
}

var lucideNameRe = regexp.MustCompile(`^[A-Z][A-Za-z0-9]*$`)

// ParseIcon classifies and normalizes an app.yaml icon value.
func ParseIcon(raw string) IconRef {
	v := strings.TrimSpace(raw)
	if v == "" {
		return IconRef{}
	}
	if strings.HasPrefix(strings.ToLower(v), lucideIconPrefix) {
		return IconRef{Kind: IconKindLucide, Name: normalizeLucideName(v[len(lucideIconPrefix):])}
	}
	if isIconImagePath(v) {
		return IconRef{Kind: IconKindImage, Name: path.Clean(strings.ReplaceAll(v, "\\", "/"))}
	}
	return IconRef{Kind: IconKindLucide, Name: normalizeLucideName(v)}
}

func isIconImagePath(v string) bool {
	switch strings.ToLower(path.Ext(strings.ReplaceAll(v, "\\", "/"))) {
	case ".png", ".svg":
		return true
	default:
		return false
	}
}

func normalizeLucideName(raw string) string {
	s := strings.TrimSpace(raw)
	if s == "" {
		return ""
	}
	if strings.Contains(s, "-") {
		parts := strings.Split(s, "-")
		for i, part := range parts {
			if part == "" {
				continue
			}
			parts[i] = strings.ToUpper(part[:1]) + part[1:]
		}
		s = strings.Join(parts, "")
	}
	if s != "" {
		s = strings.ToUpper(s[:1]) + s[1:]
	}
	return s
}

// IconRef returns the parsed icon declared by the spec.
func (s AppSpec) IconRef() IconRef {
	return ParseIcon(s.Icon)
}

// ResolveIconRef converts an app.yaml icon value into the client-facing icon
// field: "lucide:<Name>" for Lucide icons, or /api/apps/<app>/icon for a
// custom PNG/SVG file.
func ResolveIconRef(appName, raw string) string {
	ref := ParseIcon(raw)
	switch ref.Kind {
	case IconKindLucide:
		if ref.Name == "" {
			return ""
		}
		return lucideIconPrefix + ref.Name
	case IconKindImage:
		return "/api/apps/" + url.PathEscape(appName) + "/icon"
	default:
		return ""
	}
}

// ValidateIcon validates the spec icon value. When appRoot is known (compiled
// apps), custom image files must exist inside the app directory.
func ValidateIcon(appRoot, raw string) error {
	if strings.TrimSpace(raw) == "" {
		return nil
	}
	ref := ParseIcon(raw)
	switch ref.Kind {
	case IconKindLucide:
		if ref.Name == "" || !lucideNameRe.MatchString(ref.Name) {
			return fmt.Errorf("icon %q is not a valid Lucide icon name (use PascalCase or kebab-case, e.g. ClipboardList or clipboard-list)", raw)
		}
	case IconKindImage:
		if _, err := IconFilePath(appRoot, raw); err != nil {
			return err
		}
	default:
		return fmt.Errorf("unsupported icon %q", raw)
	}
	return nil
}

// IconFilePath resolves a custom PNG/SVG icon relative to appRoot and
// validates that it stays inside the app directory. When appRoot is empty the
// cleaned relative path is returned without checking the filesystem.
func IconFilePath(appRoot, raw string) (string, error) {
	ref := ParseIcon(raw)
	if ref.Kind != IconKindImage {
		return "", fmt.Errorf("icon %q is not a PNG/SVG image", raw)
	}
	rel := ref.Name
	if rel == "" || rel == "." || rel == ".." || path.IsAbs(rel) || strings.HasPrefix(rel, "../") {
		return "", fmt.Errorf("icon %q must be a relative PNG/SVG path inside the app directory", raw)
	}
	if appRoot == "" {
		return filepath.FromSlash(rel), nil
	}
	rootAbs, err := filepath.Abs(appRoot)
	if err != nil {
		return "", fmt.Errorf("icon %q: %w", raw, err)
	}
	full := filepath.Join(rootAbs, filepath.FromSlash(rel))
	info, err := os.Stat(full)
	if err != nil {
		return "", fmt.Errorf("icon file %q: %w", rel, err)
	}
	if !info.Mode().IsRegular() {
		return "", fmt.Errorf("icon file %q is not a regular file", rel)
	}
	resolvedRoot, err := filepath.EvalSymlinks(rootAbs)
	if err != nil {
		return "", fmt.Errorf("icon %q: %w", raw, err)
	}
	resolvedFull, err := filepath.EvalSymlinks(full)
	if err != nil {
		return "", fmt.Errorf("icon %q: %w", raw, err)
	}
	inside, err := filepath.Rel(resolvedRoot, resolvedFull)
	if err != nil || inside == ".." || strings.HasPrefix(inside, ".."+string(filepath.Separator)) {
		return "", fmt.Errorf("icon %q must stay inside the app directory", raw)
	}
	return resolvedFull, nil
}
