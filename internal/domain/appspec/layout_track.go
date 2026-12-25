package appspec

import (
	"fmt"
	"regexp"
	"strconv"
	"strings"

	"gopkg.in/yaml.v3"
)

var formSpanRe = regexp.MustCompile(`^\d+/\d+$`)

// LayoutTrack is a form field width: grid columns (2), fraction (1/3), or percent (30%).
type LayoutTrack struct {
	raw string
}

func (t LayoutTrack) IsZero() bool {
	return t.raw == ""
}

func (t LayoutTrack) String() string {
	return t.raw
}

func (t LayoutTrack) Int() int {
	if t.raw == "" {
		return 0
	}
	n, err := strconv.Atoi(t.raw)
	if err != nil {
		return 0
	}
	return n
}

func (t *LayoutTrack) UnmarshalYAML(value *yaml.Node) error {
	if value == nil || value.Kind != yaml.ScalarNode {
		return fmt.Errorf("span must be a scalar")
	}
	t.raw = strings.TrimSpace(value.Value)
	return t.Validate()
}

func (t LayoutTrack) MarshalYAML() (any, error) {
	if t.raw == "" {
		return nil, nil
	}
	if n, err := strconv.Atoi(t.raw); err == nil {
		return n, nil
	}
	return t.raw, nil
}

func (t LayoutTrack) Validate() error {
	if t.raw == "" {
		return nil
	}
	if n, err := strconv.Atoi(t.raw); err == nil {
		if n < 0 {
			return fmt.Errorf("invalid span %q", t.raw)
		}
		return nil
	}
	if formSpanRe.MatchString(t.raw) {
		parts := strings.Split(t.raw, "/")
		num, err1 := strconv.Atoi(parts[0])
		den, err2 := strconv.Atoi(parts[1])
		if err1 != nil || err2 != nil || den <= 0 || num < 0 {
			return fmt.Errorf("invalid span fraction %q", t.raw)
		}
		return nil
	}
	if strings.HasSuffix(t.raw, "%") {
		prefix := strings.TrimSuffix(t.raw, "%")
		f, err := strconv.ParseFloat(prefix, 64)
		if err != nil || f < 0 || f > 100 {
			return fmt.Errorf("invalid span percent %q", t.raw)
		}
		return nil
	}
	return fmt.Errorf("invalid span %q", t.raw)
}
