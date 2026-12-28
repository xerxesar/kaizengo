package forms

import (
	"testing"
)

const testDefinition = `{
  "calculations": [
    {"key": "total", "label": "Total", "baseValue": 1000000},
    {"key": "discount", "label": "Discount", "expression": "iif(has('plan', 'pro') && count('extras') > 0, 100000, 0)"},
    {"key": "payable", "label": "Payable", "expression": "total - discount", "primary": true},
    {"key": "monthly", "label": "Monthly", "expression": "round(payable / 12)"},
    {"key": "extrasCount", "label": "Extras count", "expression": "count('extras')"}
  ],
  "pages": [{
    "name": "page1",
    "elements": [
      {"type": "radiogroup", "name": "plan", "title": "Plan", "isRequired": true,
       "choices": [
         {"value": "basic", "text": "Basic"},
         {"value": "pro", "text": "Pro",
          "effects": [{"calculation": "total", "operation": "add", "value": 500000}]}
       ]},
      {"type": "checkbox", "name": "extras", "title": "Extras",
       "choices": [
         {"value": "seo", "text": "SEO",
          "effects": [{"calculation": "total", "operation": "add", "value": 100000}]},
         {"value": "cms", "text": "CMS",
          "effects": [{"calculation": "total", "operation": "add", "value": 200000}]}
       ]}
    ]
  }]
}`

func TestEvaluateFormCalculationsChain(t *testing.T) {
	questions, err := parseDefinition(testDefinition)
	if err != nil {
		t.Fatal(err)
	}
	calcs := parseCalculations(testDefinition)
	answers := map[string]any{"plan": "pro", "extras": []any{"seo", "cms"}}

	total, values, errs := evaluateFormCalculations(questions, calcs, answers)
	if len(errs) > 0 {
		t.Fatalf("unexpected calc errors: %v", errs)
	}
	if total != 1_700_000 {
		t.Fatalf("total = %d, want 1700000", total)
	}
	want := map[string]float64{
		"total":       1_800_000,
		"discount":    100_000,
		"payable":     1_700_000,
		"monthly":     141_667,
		"extrasCount": 2,
	}
	for key, expected := range want {
		if values[key] != expected {
			t.Fatalf("values[%q] = %v, want %v", key, values[key], expected)
		}
	}
}

func TestEvaluateFormCalculationsEmptyAnswers(t *testing.T) {
	questions, _ := parseDefinition(testDefinition)
	calcs := parseCalculations(testDefinition)
	total, values, errs := evaluateFormCalculations(questions, calcs, map[string]any{})
	if len(errs) > 0 {
		t.Fatalf("unexpected errors: %v", errs)
	}
	if total != 1_000_000 || values["discount"] != 0 || values["extrasCount"] != 0 {
		t.Fatalf("total=%d values=%v", total, values)
	}
}

func TestCalculationBaseValueAndEffects(t *testing.T) {
	definition := `{
      "calculations": [{"key": "score", "label": "Score", "baseValue": 100, "primary": true}],
      "pages": [{"name": "p", "elements": [
        {"type": "radiogroup", "name": "pick", "choices": [
          {"value": "add20", "text": "+20", "effects": [{"calculation": "score", "operation": "add", "value": 20}]},
          {"value": "sub30", "text": "-30", "effects": [{"calculation": "score", "operation": "subtract", "value": 30}]},
          {"value": "reset", "text": "Reset", "effects": [{"calculation": "score", "operation": "reset"}]}
        ]},
        {"type": "checkbox", "name": "multi", "choices": [
          {"value": "a", "text": "A", "effects": [{"calculation": "score", "operation": "add", "value": 5}]},
          {"value": "b", "text": "B", "effects": [{"calculation": "score", "operation": "subtract", "value": 7}]}
        ]}
      ]}]
    }`
	questions, err := parseDefinition(definition)
	if err != nil {
		t.Fatal(err)
	}
	calcs := parseCalculations(definition)

	cases := []struct {
		name    string
		answers map[string]any
		want    int64
	}{
		{"base only", map[string]any{}, 100},
		{"add", map[string]any{"pick": "add20"}, 120},
		{"subtract", map[string]any{"pick": "sub30"}, 70},
		{"reset", map[string]any{"pick": "reset"}, 0},
		{"multi order", map[string]any{"multi": []any{"a", "b"}}, 98},
		{"combined", map[string]any{"pick": "add20", "multi": []any{"a", "b"}}, 118},
	}
	for _, tc := range cases {
		total, _, errs := evaluateFormCalculations(questions, calcs, tc.answers)
		if len(errs) > 0 {
			t.Fatalf("%s: unexpected errors: %v", tc.name, errs)
		}
		if total != tc.want {
			t.Fatalf("%s: total = %d, want %d", tc.name, total, tc.want)
		}
	}
}

func TestCalculationNoFallbackAndNoPriceFunction(t *testing.T) {
	questions, _ := parseDefinition(`{"pages":[{"name":"p","elements":[]}]}`)
	total, values, errs := evaluateFormCalculations(questions, nil, map[string]any{})
	if total != 0 || len(values) != 0 || len(errs) != 0 {
		t.Fatalf("no calculations should yield 0: total=%d values=%v errs=%v", total, values, errs)
	}

	legacy := `{"calculations":[{"key":"legacy","expression":"price('plan')"}],"pages":[{"name":"p","elements":[]}]}`
	calcs := parseCalculations(legacy)
	_, _, errs = evaluateFormCalculations(questions, calcs, map[string]any{})
	if len(errs) == 0 {
		t.Fatal("expected price() to be an unknown function")
	}
}

func TestCalculationLazyIIFAndErrors(t *testing.T) {
	definition := `{
      "calculations": [
        {"key": "safe", "expression": "iif(true, 42, missingVariable)", "primary": true},
        {"key": "broken", "expression": "unknownVar + 1"},
        {"key": "loopA", "expression": "loopB + 1"},
        {"key": "loopB", "expression": "loopA + 1"}
      ],
      "pages": [{"name": "p", "elements": []}]
    }`
	questions, _ := parseDefinition(definition)
	calcs := parseCalculations(definition)
	total, values, errs := evaluateFormCalculations(questions, calcs, map[string]any{})
	if total != 42 || values["safe"] != 42 {
		t.Fatalf("safe lazy iif: total=%d values=%v", total, values)
	}
	if len(errs) < 3 {
		t.Fatalf("expected unknown-variable and circular errors, got %v", errs)
	}
}

func TestSeedWebsiteDefinition(t *testing.T) {
	questions, err := parseDefinition(websiteDefinition)
	if err != nil {
		t.Fatalf("seed definition: %v", err)
	}
	calcs := parseCalculations(websiteDefinition)
	answers := map[string]any{
		"siteType":    "catalog",
		"features":    []any{"cms", "seo_pages"},
		"designLevel": "professional",
		"devMethod":   "kaizengo",
	}
	total, values, errs := evaluateFormCalculations(questions, calcs, answers)
	if len(errs) > 0 {
		t.Fatalf("seed calc errors: %v", errs)
	}
	if total != 405_000_000 || values["monthly"] != 33_750_000 {
		t.Fatalf("seed total=%d values=%v", total, values)
	}
}

func TestAdditionalSurveyQuestionTypes(t *testing.T) {
	definition := `{"pages":[{"name":"p","elements":[
      {"type":"boolean","name":"agree","title":"Agree"},
      {"type":"ranking","name":"order","title":"Order","choices":[{"value":"a","text":"A"},{"value":"b","text":"B"}]},
      {"type":"rating","name":"score","title":"Score"},
      {"type":"slider","name":"nps","title":"NPS"}
    ]}]}`
	questions, err := parseDefinition(definition)
	if err != nil {
		t.Fatal(err)
	}
	clean, errs := sanitizeAnswers(questions, map[string]any{
		"agree": true,
		"order": []any{"b", "a"},
		"score": float64(5),
		"nps":   float64(9),
	})
	if len(errs) > 0 {
		t.Fatalf("sanitize errors: %v", errs)
	}
	if clean["agree"] != true || clean["score"] != int64(5) || clean["nps"] != int64(9) {
		t.Fatalf("clean = %#v", clean)
	}
	order, ok := clean["order"].([]string)
	if !ok || len(order) != 2 || order[0] != "b" {
		t.Fatalf("order = %#v", clean["order"])
	}
}

func TestParseDefinitionMediaQuestions(t *testing.T) {
	definition := `{"pages":[{"name":"p","elements":[
      {"type":"imagepicker","name":"pic","multiSelect":false,"choices":[
        {"value":"a","text":"A","imageLink":"/api/forms/assets/a",
         "effects":[{"calculation":"total","operation":"add","value":100}]},
        {"value":"b","text":"B"}
      ]},
      {"type":"imagepicker","name":"pics","multiSelect":true,"choices":[{"value":"c","text":"C"}]},
      {"type":"file","name":"photo"}
    ]}]}`
	questions, err := parseDefinition(definition)
	if err != nil {
		t.Fatal(err)
	}
	kinds := map[string]string{}
	for _, q := range questions {
		kinds[q.Key] = q.Type
		if q.Key == "pic" {
			if len(q.Choices) != 2 || len(q.Choices[0].Effects) != 1 || q.Choices[0].Effects[0].Value != 100 {
				t.Fatalf("pic choices = %+v", q.Choices)
			}
		}
	}
	if kinds["pic"] != "choice_single" || kinds["pics"] != "choice_multi" || kinds["photo"] != "file" {
		t.Fatalf("kinds = %v", kinds)
	}

	clean, errs := sanitizeAnswers(questions, map[string]any{
		"pic":   "a",
		"pics":  []any{"c"},
		"photo": []any{map[string]any{"name": "x.png", "type": "image/png", "content": "/api/forms/public/t/assets/1"}},
	})
	if len(errs) > 0 {
		t.Fatalf("sanitize errors: %v", errs)
	}
	if clean["pic"] != "a" {
		t.Fatalf("pic = %v", clean["pic"])
	}
	if names := fileNames(clean["photo"]); len(names) != 1 || names[0] != "x.png" {
		t.Fatalf("file names = %v", names)
	}
	if contents := fileContents(clean["photo"]); len(contents) != 1 || contents[0] != "/api/forms/public/t/assets/1" {
		t.Fatalf("file contents = %v", contents)
	}
}
