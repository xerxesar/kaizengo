package main

import (
	"context"
	"fmt"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
)

func TestLoadDefaultSuite(t *testing.T) {
	suite, err := loadSuite("../../benchmarks/ai/suites")
	if err != nil {
		t.Fatal(err)
	}
	if len(suite.Tasks) < 12 {
		t.Fatalf("expected all benchmark suites, got %d tasks", len(suite.Tasks))
	}
	modes := map[string]int{}
	difficulties := map[string]int{}
	for _, task := range suite.Tasks {
		modes[task.Mode]++
		difficulties[task.Difficulty]++
		if task.Prompt == "" {
			t.Errorf("task %s has empty prompt", task.ID)
		}
	}
	if modes["plan"] == 0 || modes["action"] == 0 {
		t.Fatalf("suite should cover action and plan modes: %v", modes)
	}
	for _, diff := range []string{"easy", "medium", "hard", "very_hard"} {
		if difficulties[diff] == 0 {
			t.Fatalf("missing %s tasks: %v", diff, difficulties)
		}
	}
}

func TestEvaluateChecks(t *testing.T) {
	checks := Checks{
		ContainsAll:   []string{"draft", "200"},
		ContainsAny:   []string{"in_progress", "in progress"},
		NotContains:   []string{"error"},
		RequiredTools: []string{"platform_shell"},
		MinToolCalls:  1,
		MaxToolCalls:  4,
		MaxSteps:      5,
		MaxDurationMS: 1000,
	}
	run := chatRun{
		OK:         true,
		FinalText:  "State is Draft and depth 200; status in_progress.",
		UsedTools:  []string{"platform_shell"},
		ToolCalls:  2,
		Steps:      3,
		DurationMS: 500,
	}
	if reasons := evaluateChecks(checks, run); len(reasons) != 0 {
		t.Fatalf("expected pass, got %v", reasons)
	}
	run.FinalText = "It failed with error"
	run.UsedTools = nil
	run.ToolCalls = 9
	reasons := evaluateChecks(checks, run)
	if len(reasons) < 4 {
		t.Fatalf("expected multiple failures, got %v", reasons)
	}
}

func TestChatParsesSSEAndUsage(t *testing.T) {
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path != "/api/ai/chat" {
			http.NotFound(w, r)
			return
		}
		w.Header().Set("Content-Type", "text/event-stream")
		frames := []string{
			`{"type":"start"}`,
			`{"type":"start-step"}`,
			`{"type":"tool-input-available","toolCallId":"c1","toolName":"platform_shell","input":{"commands":["query mines.boreholes"]}}`,
			`{"type":"tool-output-available","toolCallId":"c1","output":{"ok":true,"data":[]}}`,
			`{"type":"text-delta","id":"t1","delta":"Depth is "}`,
			`{"type":"text-delta","id":"t1","delta":"200."}`,
			`{"type":"message-metadata","messageMetadata":{"usage":{"inputTokens":10,"outputTokens":5,"totalTokens":15}}}`,
			`{"type":"finish-step"}`,
			`{"type":"finish","finishReason":"stop"}`,
		}
		for _, frame := range frames {
			fmt.Fprintf(w, "data: %s\n\n", frame)
		}
		fmt.Fprint(w, "data: [DONE]\n\n")
	}))
	defer server.Close()

	client, err := newBenchClient(server.URL, 0)
	if err != nil {
		t.Fatal(err)
	}
	run, err := client.chat(context.Background(), "ses_test", Task{Prompt: "depth?", Mode: "action"})
	if err != nil {
		t.Fatal(err)
	}
	if !run.OK || run.FinalText != "Depth is 200." {
		t.Fatalf("run = %+v", run)
	}
	if run.Steps != 1 || run.ToolCalls != 1 || len(run.UsedTools) != 1 || run.UsedTools[0] != "platform_shell" {
		t.Fatalf("tool/step metrics = %+v", run)
	}
	if run.Usage.InputTokens != 10 || run.Usage.OutputTokens != 5 || run.Usage.TotalTokens != 15 {
		t.Fatalf("usage = %+v", run.Usage)
	}
	if run.FinishReason != "stop" {
		t.Fatalf("finish reason = %q", run.FinishReason)
	}
}

func TestSummaryAggregates(t *testing.T) {
	rep := report{
		Tasks: []taskResult{
			{Passed: true, DurationMS: 100, TTFTMS: 20, ToolCalls: 2, Steps: 1, TotalTokens: 10},
			{Passed: false, DurationMS: 300, TTFTMS: 80, ToolCalls: 4, Steps: 3, TotalTokens: 30},
		},
	}
	attachSummary(&rep, rep.Tasks)
	s := rep.Summary
	if s.Total != 2 || s.Passed != 1 || s.Failed != 1 || s.PassRate != 0.5 {
		t.Fatalf("summary = %+v", s)
	}
	if s.AvgDurationMS != 200 || s.P95DurationMS != 300 || s.AvgToolCalls != 3 || s.TotalTokens != 40 {
		t.Fatalf("summary = %+v", s)
	}
}

func TestPrintTableTruncatesLongFailures(t *testing.T) {
	if got := truncate(strings.Repeat("x", 100), 10); len([]rune(got)) != 10 || !strings.HasSuffix(got, "…") {
		t.Fatalf("truncate = %q", got)
	}
}
