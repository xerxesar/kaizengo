package main

import (
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync/atomic"
	"testing"
)

func TestChatAutoApprovesMutationAndResumes(t *testing.T) {
	var requests int32
	var secondBody string
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path != "/api/ai/chat" {
			http.NotFound(w, r)
			return
		}
		n := atomic.AddInt32(&requests, 1)
		if n == 2 {
			var body map[string]any
			_ = json.NewDecoder(r.Body).Decode(&body)
			raw, _ := json.Marshal(body)
			secondBody = string(raw)
		}
		w.Header().Set("Content-Type", "text/event-stream")
		if n == 1 {
			fmt.Fprint(w, `data: {"type":"start-step"}`+"\n\n")
			fmt.Fprint(w, `data: {"type":"tool-input-available","toolCallId":"call_1","toolName":"platform_shell","input":{"commands":["run mines.createBorehole name=Test"]}}`+"\n\n")
			fmt.Fprint(w, `data: {"type":"tool-approval-request","approvalId":"appr_1","toolCallId":"call_1"}`+"\n\n")
			fmt.Fprint(w, `data: {"type":"finish-step"}`+"\n\n")
			fmt.Fprint(w, `data: {"type":"finish","finishReason":"tool-calls"}`+"\n\n")
			fmt.Fprint(w, "data: [DONE]\n\n")
			return
		}
		fmt.Fprint(w, `data: {"type":"start"}`+"\n\n")
		fmt.Fprint(w, `data: {"type":"tool-output-available","toolCallId":"call_1","output":{"ok":true,"changed":true}}`+"\n\n")
		fmt.Fprint(w, `data: {"type":"start-step"}`+"\n\n")
		fmt.Fprint(w, `data: {"type":"text-delta","id":"t1","delta":"Mutation complete."}`+"\n\n")
		fmt.Fprint(w, `data: {"type":"finish","finishReason":"stop"}`+"\n\n")
		fmt.Fprint(w, "data: [DONE]\n\n")
	}))
	defer server.Close()

	client, err := newBenchClient(server.URL, 0)
	if err != nil {
		t.Fatal(err)
	}
	run, err := client.chat(context.Background(), "ses_auto", Task{Prompt: "create it", Mode: "action", AutoApprove: true})
	if err != nil {
		t.Fatal(err)
	}
	if !run.OK || run.FinalText != "Mutation complete." || run.Approvals != 1 || run.ToolCalls != 1 {
		t.Fatalf("run = %+v", run)
	}
	if atomic.LoadInt32(&requests) != 2 {
		t.Fatalf("requests = %d, want 2", requests)
	}
	if !strings.Contains(secondBody, `"state":"approval-responded"`) || !strings.Contains(secondBody, `"approved":true`) {
		t.Fatalf("resume body missing approval response: %s", secondBody)
	}
}

func TestChatWithoutAutoApproveStopsAtApproval(t *testing.T) {
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "text/event-stream")
		fmt.Fprint(w, `data: {"type":"tool-input-available","toolCallId":"call_1","toolName":"platform_shell","input":{"line":"run x.y"}}`+"\n\n")
		fmt.Fprint(w, `data: {"type":"tool-approval-request","approvalId":"appr_1","toolCallId":"call_1"}`+"\n\n")
		fmt.Fprint(w, `data: {"type":"finish","finishReason":"tool-calls"}`+"\n\n")
		fmt.Fprint(w, "data: [DONE]\n\n")
	}))
	defer server.Close()
	client, _ := newBenchClient(server.URL, 0)
	run, err := client.chat(context.Background(), "ses_noauto", Task{Prompt: "mutate", Mode: "action"})
	if err != nil {
		t.Fatal(err)
	}
	if run.OK || !strings.Contains(run.Error, "auto_approve") {
		t.Fatalf("expected approval error, got %+v", run)
	}
}

func TestEvaluateVerify(t *testing.T) {
	min, max := 1, 3
	check := VerifyCheck{Equals: "0", Min: &min, Max: &max}
	if reasons := evaluateVerify(VerifyCheck{Equals: "0"}, "0\n"); len(reasons) != 0 {
		t.Fatalf("equals should pass: %v", reasons)
	}
	if reasons := evaluateVerify(VerifyCheck{Equals: "0"}, "2"); len(reasons) == 0 {
		t.Fatal("equals should fail")
	}
	if reasons := evaluateVerify(check, "2"); len(reasons) == 0 {
		t.Fatal("equals mismatch should fail")
	}
	if reasons := evaluateVerify(VerifyCheck{Min: &min, Max: &max}, "2"); len(reasons) != 0 {
		t.Fatalf("range should pass: %v", reasons)
	}
	if reasons := evaluateVerify(VerifyCheck{Min: &min, Max: &max}, "5"); len(reasons) == 0 {
		t.Fatal("max violation should fail")
	}
	if reasons := evaluateVerify(VerifyCheck{Contains: "done"}, "status: done"); len(reasons) != 0 {
		t.Fatalf("contains should pass: %v", reasons)
	}
}

func TestForbiddenToolInputCheck(t *testing.T) {
	checks := Checks{ForbiddenInputContains: []string{"demo seed"}}
	run := chatRun{ToolInputs: []string{`{"commands":["demo seed --scale medium"]}`}}
	if reasons := evaluateChecks(checks, run); len(reasons) == 0 {
		t.Fatal("forbidden tool input should fail")
	}
	run.ToolInputs = []string{`{"commands":["query mines.boreholes"]}`}
	if reasons := evaluateChecks(checks, run); len(reasons) != 0 {
		t.Fatalf("allowed input failed: %v", reasons)
	}
}

func TestDefaultSuiteIncludesComplexTasks(t *testing.T) {
	suite, err := loadSuite("../../benchmarks/ai/suites")
	if err != nil {
		t.Fatal(err)
	}
	foundDelete, foundProcure := false, false
	for _, task := range suite.Tasks {
		if task.ID == "complex_delete_recreate_boreholes" {
			foundDelete = true
			if !task.AutoApprove || len(task.Verify) < 3 {
				t.Fatalf("delete task config = %+v", task)
			}
		}
		if task.ID == "complex_procure_approval_flow" {
			foundProcure = true
			if !task.AutoApprove || len(task.Verify) < 3 {
				t.Fatalf("procure task config = %+v", task)
			}
		}
	}
	if !foundDelete || !foundProcure {
		t.Fatalf("complex tasks missing: delete=%v procure=%v", foundDelete, foundProcure)
	}
}

func TestDefaultSuiteIncludesDomainEditingTasks(t *testing.T) {
	suite, err := loadSuite("../../benchmarks/ai/suites")
	if err != nil {
		t.Fatal(err)
	}
	tasks := map[string]Task{}
	for _, task := range suite.Tasks {
		tasks[task.ID] = task
	}

	inspect, ok := tasks["domain_inspect_mines_overview"]
	if !ok || inspect.Category != "domain" || len(inspect.Checks.ContainsAll) == 0 {
		t.Fatalf("domain inspection task missing or incomplete: %+v", inspect)
	}

	addField, ok := tasks["domain_add_greeting_field"]
	if !ok || !addField.AutoApprove || len(addField.Verify) < 2 {
		t.Fatalf("domain add-field task missing or incomplete: %+v", addField)
	}
	if !strings.Contains(addField.Verify[0].Line, "domain show-model hellospec greeting") {
		t.Fatalf("domain add-field verification = %+v", addField.Verify)
	}

	addPage, ok := tasks["domain_add_benchmark_page"]
	if !ok || !addPage.AutoApprove || len(addPage.Verify) < 3 {
		t.Fatalf("domain add-page task missing or incomplete: %+v", addPage)
	}
	if !strings.Contains(addPage.Verify[0].Line, "domain show-view mines BenchmarkOverview") {
		t.Fatalf("domain add-page verification = %+v", addPage.Verify)
	}
}
