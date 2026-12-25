package appspec

import (
	"fmt"
	"strings"
)

const mapMaxZoom = 22

// MapSpec configures a kind: map component (yaml `map:`).
// Layers bind map points to app models without bespoke page code.
type MapSpec struct {
	Center      []float64      `yaml:"center,omitempty"`      // [latitude, longitude]
	Zoom        int            `yaml:"zoom,omitempty"`        // initial zoom before auto-fit
	Height      string         `yaml:"height,omitempty"`      // CSS height for the map canvas
	TileURL     string         `yaml:"tileUrl,omitempty"`     // XYZ tile template override
	Attribution string         `yaml:"attribution,omitempty"` // tile attribution override
	Layers      []MapLayerSpec `yaml:"layers,omitempty"`
}

// MapLayerSpec binds one toggleable map layer to a model and coordinate fields.
type MapLayerSpec struct {
	ID          string   `yaml:"id"`
	Label       string   `yaml:"label,omitempty"`
	LabelKey    string   `yaml:"labelKey,omitempty"`
	Model       string   `yaml:"model"`
	Query       string   `yaml:"query,omitempty"` // optional GraphQL list field override
	LatField    string   `yaml:"latField"`
	LonField    string   `yaml:"lonField"`
	LabelField  string   `yaml:"labelField,omitempty"`
	TitleField  string   `yaml:"titleField,omitempty"`
	PopupFields []string `yaml:"popupFields,omitempty"`
	Color       string   `yaml:"color,omitempty"`
	Shape       string   `yaml:"shape,omitempty"`
	Visible     *bool    `yaml:"visible,omitempty"` // default true
	Domain      any      `yaml:"domain,omitempty"`
}

func validateMapView(v ViewSpec, models map[string]ModelSpec) error {
	if v.Map == nil || len(v.Map.Layers) == 0 {
		return fmt.Errorf("view %q map requires layers", v.Name)
	}

	return validateMapSpec(v.Name, v.Map, models)
}

func validateMapSpec(view string, spec *MapSpec, models map[string]ModelSpec) error {
	if err := validateMapCenter(view, spec.Center); err != nil {
		return err
	}

	if spec.Zoom < 0 || spec.Zoom > mapMaxZoom {
		return fmt.Errorf("view %q map zoom %d out of range", view, spec.Zoom)
	}

	seen := map[string]struct{}{}

	for i, layer := range spec.Layers {
		loc := fmt.Sprintf("view %q map layer %d", view, i)

		if err := validateMapLayer(loc, layer, models); err != nil {
			return err
		}

		id := strings.TrimSpace(layer.ID)

		if _, ok := seen[id]; ok {
			return fmt.Errorf("%s: duplicate id %q", loc, id)
		}

		seen[id] = struct{}{}
	}

	return nil
}

func validateCollectionMapView(v ViewSpec, models map[string]ModelSpec) error {
	if v.Map == nil || len(v.Map.Layers) == 0 {
		return fmt.Errorf("view %q map view requires map layers", v.Name)
	}

	if err := validateMapSpec(v.Name, v.Map, models); err != nil {
		return err
	}

	for _, layer := range v.Map.Layers {
		if strings.TrimSpace(layer.Model) == v.Model {
			return nil
		}
	}

	return fmt.Errorf("view %q map view requires a layer for model %q", v.Name, v.Model)
}

func viewUsesMapMode(v ViewSpec) bool {
	if v.DefaultView == "map" {
		return true
	}

	for _, mode := range v.Views {
		if mode == "map" {
			return true
		}
	}

	return false
}

func validateMapCenter(view string, center []float64) error {
	if len(center) == 0 {
		return nil
	}

	if len(center) != 2 {
		return fmt.Errorf("view %q map center must be [latitude, longitude]", view)
	}

	if center[0] < -90 || center[0] > 90 {
		return fmt.Errorf("view %q map center latitude %v out of range", view, center[0])
	}

	if center[1] < -180 || center[1] > 180 {
		return fmt.Errorf("view %q map center longitude %v out of range", view, center[1])
	}

	return nil
}

func validateMapLayer(loc string, layer MapLayerSpec, models map[string]ModelSpec) error {
	id := strings.TrimSpace(layer.ID)

	if !nameRe.MatchString(id) {
		return fmt.Errorf("%s: invalid id %q", loc, id)
	}

	if strings.TrimSpace(layer.Label) == "" && strings.TrimSpace(layer.LabelKey) == "" {
		return fmt.Errorf("%s: requires label or labelKey", loc)
	}

	model, ok := models[strings.TrimSpace(layer.Model)]

	if !ok {
		return fmt.Errorf("%s: unknown model %q", loc, layer.Model)
	}

	fields := mapFieldSet(model)
	latField := strings.TrimSpace(layer.LatField)
	lonField := strings.TrimSpace(layer.LonField)

	if latField == "" || lonField == "" {
		return fmt.Errorf("%s: latField and lonField are required", loc)
	}

	if _, ok := fields[latField]; !ok {
		return fmt.Errorf("%s: unknown latField %q", loc, layer.LatField)
	}

	if _, ok := fields[lonField]; !ok {
		return fmt.Errorf("%s: unknown lonField %q", loc, layer.LonField)
	}

	for _, ref := range []struct {
		key   string
		value string
	}{
		{"labelField", layer.LabelField},
		{"titleField", layer.TitleField},
	} {
		field := strings.TrimSpace(ref.value)

		if field == "" {
			continue
		}

		if _, ok := fields[field]; !ok {
			return fmt.Errorf("%s: unknown %s %q", loc, ref.key, ref.value)
		}
	}

	for _, field := range layer.PopupFields {
		if _, ok := fields[strings.TrimSpace(field)]; !ok {
			return fmt.Errorf("%s: unknown popup field %q", loc, field)
		}
	}

	if _, ok := mapLayerShapeAliases[strings.ToLower(strings.TrimSpace(layer.Shape))]; !ok {
		return fmt.Errorf("%s: unsupported shape %q (use circle, square, triangle, diamond, cross, plus, pin, human, animal, danger, star, or hexagon)", loc, layer.Shape)
	}

	if _, err := EncodeFilterDomain(layer.Domain); err != nil {
		return fmt.Errorf("%s domain: %w", loc, err)
	}

	return nil
}

var mapLayerShapeAliases = map[string]string{
	"":             "circle",
	"circle":       "circle",
	"square":       "square",
	"triangle":     "triangle",
	"diamond":      "diamond",
	"cross":        "cross",
	"x":            "cross",
	"plus":         "plus",
	"pin":          "pin",
	"location":     "pin",
	"locationpin":  "pin",
	"location_pin": "pin",
	"location-pin": "pin",
	"marker":       "pin",
	"human":        "human",
	"person":       "human",
	"animal":       "animal",
	"danger":       "danger",
	"warning":      "danger",
	"hazard":       "danger",
	"star":         "star",
	"hexagon":      "hexagon",
}

// NormalizeMapShape maps aliases to a canonical marker shape; unknown values are returned lowercase.
func NormalizeMapShape(raw string) string {
	value := strings.ToLower(strings.TrimSpace(raw))
	if canonical, ok := mapLayerShapeAliases[value]; ok {
		return canonical
	}
	return value
}

func mapFieldSet(model ModelSpec) map[string]struct{} {
	fields := map[string]struct{}{
		"id": {}, "updatedAt": {}, "createdAt": {}, "authorId": {},
	}

	for _, field := range model.Fields {
		fields[field.Name] = struct{}{}
	}

	return fields
}
