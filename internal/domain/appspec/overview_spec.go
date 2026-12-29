package appspec

import (
	"fmt"
	"strings"
)

// OverviewSpec configures a kind: overview component (yaml `overview:`).
// The widget kind decides which fields apply: stats, chart, recent, or map.
type OverviewSpec struct {
	Kind        string             `yaml:"kind"` // stats | chart | recent | map
	Model       string             `yaml:"model,omitempty"`
	Query       string             `yaml:"query,omitempty"`
	Items       []OverviewStatSpec `yaml:"items,omitempty"`
	ChartID     string             `yaml:"chartId,omitempty"`
	XField      string             `yaml:"xField,omitempty"`
	YField      string             `yaml:"yField,omitempty"`
	SeriesField string             `yaml:"seriesField,omitempty"`
	Measure     string             `yaml:"measure,omitempty"`
	Type        string             `yaml:"type,omitempty"`
	Types       []string           `yaml:"types,omitempty"`
	Height      string             `yaml:"height,omitempty"`
	Limit       int                `yaml:"limit,omitempty"`
	Map         *MapSpec           `yaml:"map,omitempty"`
}

// OverviewStatSpec is one statistic card in a stats overview widget.
type OverviewStatSpec struct {
	ID        string `yaml:"id,omitempty"`
	Label     string `yaml:"label,omitempty"`
	LabelKey  string `yaml:"labelKey,omitempty"`
	Hint      string `yaml:"hint,omitempty"`
	HintKey   string `yaml:"hintKey,omitempty"`
	Model     string `yaml:"model,omitempty"`
	Query     string `yaml:"query,omitempty"`
	Domain    any    `yaml:"domain,omitempty"`
	View      string `yaml:"view,omitempty"` // menu view name to link to
	Href      string `yaml:"href,omitempty"`
	Aggregate string `yaml:"aggregate,omitempty"` // count | sum | avg | min | max
	Field     string `yaml:"field,omitempty"`
}

func validateOverviewView(v ViewSpec, models map[string]ModelSpec) error {
	if v.Overview == nil {
		return fmt.Errorf("view %q overview requires overview config", v.Name)
	}

	return validateOverviewSpec(v.Name, v.Overview, v.Model, models)
}

func validateOverviewSpec(view string, spec *OverviewSpec, ownerModel string, models map[string]ModelSpec) error {
	kind := strings.ToLower(strings.TrimSpace(spec.Kind))

	if kind == "" {
		return fmt.Errorf("view %q overview: kind is required (stats, chart, recent, map)", view)
	}

	modelName := strings.TrimSpace(spec.Model)
	if modelName == "" {
		modelName = strings.TrimSpace(ownerModel)
	}

	switch kind {
	case "stats":
		return validateOverviewStats(view, spec, models)
	case "chart":
		return validateOverviewChart(view, spec, modelName, models)
	case "recent":
		return validateOverviewRecent(view, spec, modelName, models)
	case "map":
		return validateOverviewMap(view, spec, models)
	default:
		return fmt.Errorf("view %q overview has unsupported kind %q", view, spec.Kind)
	}
}

func validateOverviewStats(view string, spec *OverviewSpec, models map[string]ModelSpec) error {
	if len(spec.Items) == 0 {
		return fmt.Errorf("view %q overview stats requires items", view)
	}

	seen := map[string]struct{}{}

	for i, item := range spec.Items {
		loc := fmt.Sprintf("view %q overview stats[%d]", view, i)

		if strings.TrimSpace(item.Label) == "" && strings.TrimSpace(item.LabelKey) == "" {
			return fmt.Errorf("%s: requires label or labelKey", loc)
		}

		id := strings.TrimSpace(item.ID)
		if id != "" {
			if _, dup := seen[id]; dup {
				return fmt.Errorf("%s: duplicate id %q", loc, id)
			}

			seen[id] = struct{}{}
		}

		if err := validateOverviewStat(loc, item, spec.Model, models); err != nil {
			return err
		}
	}

	return nil
}

func validateOverviewStat(loc string, item OverviewStatSpec, ownerModel string, models map[string]ModelSpec) error {
	modelName := strings.TrimSpace(item.Model)
	query := strings.TrimSpace(item.Query)

	if modelName == "" && query == "" {
		return fmt.Errorf("%s: requires model or query", loc)
	}

	if _, err := EncodeFilterDomain(item.Domain); err != nil {
		return fmt.Errorf("%s domain: %w", loc, err)
	}

	aggregate := strings.ToLower(strings.TrimSpace(item.Aggregate))
	switch aggregate {
	case "", "count":
	case "sum", "avg", "min", "max":
		if strings.TrimSpace(item.Field) == "" {
			return fmt.Errorf("%s: aggregate %q requires field", loc, aggregate)
		}
	default:
		return fmt.Errorf("%s: unsupported aggregate %q", loc, item.Aggregate)
	}

	if modelName == "" && query != "" {
		return nil
	}

	if modelName == "" {
		modelName = strings.TrimSpace(ownerModel)
	}

	model, ok := models[modelName]
	if !ok {
		if strings.TrimSpace(item.Model) != "" {
			return fmt.Errorf("%s: unknown model %q", loc, item.Model)
		}

		return nil
	}

	field := strings.TrimSpace(item.Field)
	if field != "" {
		if _, ok := mapFieldSet(model)[field]; !ok {
			return fmt.Errorf("%s: unknown field %q", loc, item.Field)
		}
	}

	return nil
}

func validateOverviewChart(view string, spec *OverviewSpec, modelName string, models map[string]ModelSpec) error {
	query := strings.TrimSpace(spec.Query)

	if modelName == "" && query == "" {
		return fmt.Errorf("view %q overview chart requires model or query", view)
	}

	if strings.TrimSpace(spec.XField) == "" && strings.TrimSpace(spec.ChartID) == "" {
		return fmt.Errorf("view %q overview chart requires xField or chartId", view)
	}

	chartType := strings.TrimSpace(spec.Type)
	if chartType != "" {
		if _, ok := chartTypes[chartType]; !ok {
			return fmt.Errorf("view %q overview chart has unsupported type %q", view, spec.Type)
		}
	}

	for i, itemType := range spec.Types {
		if _, ok := chartTypes[strings.TrimSpace(itemType)]; !ok {
			return fmt.Errorf("view %q overview chart types[%d] has unsupported type %q", view, i, itemType)
		}
	}

	measure := strings.TrimSpace(spec.Measure)
	if measure != "" {
		if _, ok := chartMeasures[measure]; !ok {
			return fmt.Errorf("view %q overview chart has unsupported measure %q", view, spec.Measure)
		}
	}

	if modelName == "" {
		return nil
	}

	model, ok := models[modelName]
	if !ok {
		if strings.TrimSpace(spec.Model) != "" {
			return fmt.Errorf("view %q overview chart references unknown model %q", view, spec.Model)
		}

		return nil
	}

	fields := mapFieldSet(model)

	for _, ref := range []struct {
		key   string
		value string
	}{
		{"xField", spec.XField},
		{"yField", spec.YField},
		{"seriesField", spec.SeriesField},
	} {
		field := strings.TrimSpace(ref.value)
		if field == "" {
			continue
		}

		if _, ok := fields[field]; !ok {
			return fmt.Errorf("view %q overview chart unknown %s %q", view, ref.key, ref.value)
		}
	}

	return nil
}

func validateOverviewRecent(view string, spec *OverviewSpec, modelName string, models map[string]ModelSpec) error {
	if modelName == "" {
		return fmt.Errorf("view %q overview recent requires model", view)
	}

	if _, ok := models[modelName]; !ok {
		return fmt.Errorf("view %q overview recent references unknown model %q", view, modelName)
	}

	if spec.Limit < 0 {
		return fmt.Errorf("view %q overview recent limit must be >= 0", view)
	}

	return nil
}

func validateOverviewMap(view string, spec *OverviewSpec, models map[string]ModelSpec) error {
	if spec.Map == nil || len(spec.Map.Layers) == 0 {
		return fmt.Errorf("view %q overview map requires layers", view)
	}

	return validateMapSpec(view, spec.Map, models)
}
