package main

import (
	"context"
	"encoding/json"
	"flag"
	"fmt"
	"math"
	"os"
	"sort"
	"strconv"
	"strings"
	"time"
)

type taskResult struct {
	TaskID          string   `json:"taskId"`
	Title           string   `json:"title"`
	Category        string   `json:"category"`
	Difficulty      string   `json:"difficulty"`
	Mode            string   `json:"mode"`
	Iteration       int      `json:"iteration"`
	Passed          bool     `json:"passed"`
	FailureReasons  []string `json:"failureReasons,omitempty"`
	DurationMS      int64    `json:"durationMs"`
	TTFTMS          int64    `json:"ttftMs"`
	Steps           int      `json:"steps"`
	ToolCalls       int      `json:"toolCalls"`
	ToolErrors      int      `json:"toolErrors"`
	Approvals       int      `json:"approvals"`
	UsedTools       []string `json:"usedTools"`
	InputTokens     int      `json:"inputTokens"`
	OutputTokens    int      `json:"outputTokens"`
	TotalTokens     int      `json:"totalTokens"`
	ReasoningTokens int      `json:"reasoningTokens"`
	CachedTokens    int      `json:"cachedTokens"`
	FinishReason    string   `json:"finishReason,omitempty"`
	Error           string   `json:"error,omitempty"`
	FinalText       string   `json:"finalText,omitempty"`
	SessionID       string   `json:"sessionId,omitempty"`
}

type summary struct {
	Total           int     `json:"total"`
	Passed          int     `json:"passed"`
	Failed          int     `json:"failed"`
	PassRate        float64 `json:"passRate"`
	AvgDurationMS   float64 `json:"avgDurationMs"`
	P50DurationMS   float64 `json:"p50DurationMs"`
	P95DurationMS   float64 `json:"p95DurationMs"`
	AvgTTFTMS       float64 `json:"avgTtftMs"`
	P50TTFTMS       float64 `json:"p50TtftMs"`
	P95TTFTMS       float64 `json:"p95TtftMs"`
	AvgToolCalls    float64 `json:"avgToolCalls"`
	AvgSteps        float64 `json:"avgSteps"`
	AvgInputTokens  float64 `json:"avgInputTokens"`
	AvgOutputTokens float64 `json:"avgOutputTokens"`
	TotalTokens     int     `json:"totalTokens"`
}

type report struct {
	Suite      string       `json:"suite"`
	Scale      string       `json:"scale"`
	StartedAt  string       `json:"startedAt"`
	DurationMS int64        `json:"durationMs"`
	Seed       *seedSummary `json:"seed,omitempty"`
	Summary    summary      `json:"summary"`
	Tasks      []taskResult `json:"tasks"`
}

type seedSummary struct {
	OK         bool   `json:"ok"`
	Output     string `json:"output,omitempty"`
	Created    int    `json:"created"`
	DurationMS int64  `json:"durationMs"`
}

func main() {
	var (
		baseURL    = flag.String("url", envOr("KAIZEN_URL", "http://localhost:8080"), "KaizenGo server URL")
		email      = flag.String("email", envOr("KAIZEN_EMAIL", "admin@kaizengo.local"), "admin email for login")
		password   = flag.String("password", envOr("KAIZEN_PASSWORD", "changeme"), "admin password for login")
		database   = flag.String("db", envOr("KAIZEN_DB", ""), "optional database name to select before login")
		suitePath  = flag.String("suite", "benchmarks/ai/suites", "benchmark suite YAML file or directory")
		scale      = flag.String("scale", "medium", "demo seed scale (small|medium|large|N)")
		seed       = flag.Bool("seed", true, "seed demo data before running")
		seedOnly   = flag.Bool("seed-only", false, "seed demo data and exit")
		filter     = flag.String("filter", "", "only run tasks whose id/category/difficulty/title contains this text")
		iterations = flag.Int("iterations", 1, "number of runs per task")
		timeout    = flag.Duration("timeout", 180*time.Second, "per-request timeout")
		jsonOut    = flag.Bool("json", false, "print JSON report")
		outputPath = flag.String("output", "", "write JSON report to this file")
		failOnFail = flag.Bool("fail-on-failure", true, "exit non-zero when any task fails")
		showText   = flag.Bool("show-answers", false, "include final answers in table output")
	)
	flag.Parse()

	suite, err := loadSuite(*suitePath)
	if err != nil {
		fmt.Fprintln(os.Stderr, "error:", err)
		os.Exit(2)
	}
	tasks := filterTasks(suite.Tasks, *filter)
	if len(tasks) == 0 {
		fmt.Fprintln(os.Stderr, "error: no tasks matched")
		os.Exit(2)
	}
	if *iterations < 1 {
		*iterations = 1
	}

	ctx := context.Background()
	client, err := newBenchClient(*baseURL, *timeout)
	if err != nil {
		fmt.Fprintln(os.Stderr, "error:", err)
		os.Exit(2)
	}
	if strings.TrimSpace(*database) != "" {
		if err := client.useDatabase(ctx, *database); err != nil {
			fmt.Fprintln(os.Stderr, "error:", err)
			os.Exit(2)
		}
	}
	if err := client.login(ctx, strings.TrimSpace(*email), *password); err != nil {
		fmt.Fprintln(os.Stderr, "error:", err)
		os.Exit(2)
	}

	rep := report{
		Suite:     suite.Name,
		Scale:     *scale,
		StartedAt: time.Now().UTC().Format(time.RFC3339),
	}
	runStart := time.Now()

	if *seed || *seedOnly {
		fmt.Fprintf(os.Stderr, "Seeding demo data (scale %s)…\n", *scale)
		seedStart := time.Now()
		seedRes, err := client.seedDemo(ctx, *scale)
		if err != nil {
			fmt.Fprintln(os.Stderr, "error:", err)
			os.Exit(2)
		}
		seedInfo := &seedSummary{OK: seedRes.OK, Output: seedRes.Output, DurationMS: time.Since(seedStart).Milliseconds()}
		var parsed struct {
			TotalCreated int `json:"totalCreated"`
		}
		if json.Unmarshal([]byte(seedRes.Data), &parsed) == nil {
			seedInfo.Created = parsed.TotalCreated
		}
		rep.Seed = seedInfo
		if *seedOnly {
			if *jsonOut {
				attachSummary(&rep, nil)
				printJSON(rep)
			} else {
				fmt.Println(seedRes.Output)
			}
			return
		}
	}

	runID := fmt.Sprintf("bench%d", time.Now().UnixNano())
	total := len(tasks) * *iterations
	index := 0
	for iter := 1; iter <= *iterations; iter++ {
		for _, task := range tasks {
			index++
			sessionID := fmt.Sprintf("ses_bench_%s_%s_%d", runID, task.ID, iter)
			fmt.Fprintf(os.Stderr, "[%d/%d] %s (%s/%s)… ", index, total, task.ID, task.Category, task.Difficulty)
			run, runErr := client.chat(ctx, sessionID, task)
			res := taskResult{
				TaskID:          task.ID,
				Title:           task.Title,
				Category:        task.Category,
				Difficulty:      task.Difficulty,
				Mode:            task.Mode,
				Iteration:       iter,
				DurationMS:      run.DurationMS,
				TTFTMS:          run.TTFTMS,
				Steps:           run.Steps,
				ToolCalls:       run.ToolCalls,
				ToolErrors:      run.ToolErrors,
				Approvals:       run.Approvals,
				UsedTools:       run.UsedTools,
				InputTokens:     run.Usage.InputTokens,
				OutputTokens:    run.Usage.OutputTokens,
				TotalTokens:     run.Usage.TotalTokens,
				ReasoningTokens: run.Usage.ReasoningTokens,
				CachedTokens:    run.Usage.CachedTokens,
				FinishReason:    run.FinishReason,
				FinalText:       run.FinalText,
				SessionID:       sessionID,
			}
			if runErr != nil {
				res.Error = runErr.Error()
				res.FailureReasons = append(res.FailureReasons, runErr.Error())
			} else if !run.OK {
				res.Error = run.Error
				res.FailureReasons = append(res.FailureReasons, "assistant error: "+run.Error)
			} else {
				res.FailureReasons = evaluateChecks(task.Checks, run)
				res.FailureReasons = append(res.FailureReasons, verifyTaskState(ctx, client, task)...)
			}
			res.Passed = len(res.FailureReasons) == 0
			if res.Passed {
				fmt.Fprintln(os.Stderr, "PASS")
			} else {
				fmt.Fprintf(os.Stderr, "FAIL (%s)\n", strings.Join(res.FailureReasons, "; "))
			}
			rep.Tasks = append(rep.Tasks, res)
		}
	}
	rep.DurationMS = time.Since(runStart).Milliseconds()
	attachSummary(&rep, rep.Tasks)

	if *outputPath != "" {
		raw, _ := json.MarshalIndent(rep, "", "  ")
		if err := os.WriteFile(*outputPath, append(raw, '\n'), 0o644); err != nil {
			fmt.Fprintln(os.Stderr, "error writing report:", err)
			os.Exit(2)
		}
	}
	if *jsonOut {
		printJSON(rep)
	} else {
		printTable(rep, *showText)
	}
	if *failOnFail && rep.Summary.Failed > 0 {
		os.Exit(1)
	}
}

func envOr(key, fallback string) string {
	if v := strings.TrimSpace(os.Getenv(key)); v != "" {
		return v
	}
	return fallback
}

func filterTasks(tasks []Task, filter string) []Task {
	needle := strings.ToLower(strings.TrimSpace(filter))
	if needle == "" {
		return tasks
	}
	out := make([]Task, 0, len(tasks))
	for _, task := range tasks {
		haystack := strings.ToLower(strings.Join([]string{
			task.ID, task.Title, task.Category, task.Difficulty, task.Mode,
		}, " "))
		if strings.Contains(haystack, needle) {
			out = append(out, task)
		}
	}
	return out
}

func evaluateChecks(checks Checks, run chatRun) []string {
	var reasons []string
	answer := strings.ToLower(run.FinalText)
	for _, forbidden := range checks.ForbiddenInputContains {
		needle := strings.ToLower(forbidden)
		for _, input := range run.ToolInputs {
			if strings.Contains(strings.ToLower(input), needle) {
				reasons = append(reasons, fmt.Sprintf("tool input contains forbidden text %q", forbidden))
				break
			}
		}
	}
	for _, want := range checks.ContainsAll {
		if !strings.Contains(answer, strings.ToLower(want)) {
			reasons = append(reasons, fmt.Sprintf("answer missing %q", want))
		}
	}
	if len(checks.ContainsAny) > 0 {
		found := false
		for _, want := range checks.ContainsAny {
			if strings.Contains(answer, strings.ToLower(want)) {
				found = true
				break
			}
		}
		if !found {
			reasons = append(reasons, fmt.Sprintf("answer missing all of %v", checks.ContainsAny))
		}
	}
	for _, unwanted := range checks.NotContains {
		if strings.Contains(answer, strings.ToLower(unwanted)) {
			reasons = append(reasons, fmt.Sprintf("answer contains forbidden text %q", unwanted))
		}
	}
	used := map[string]bool{}
	for _, name := range run.UsedTools {
		used[name] = true
	}
	for _, tool := range checks.RequiredTools {
		if !used[tool] {
			reasons = append(reasons, fmt.Sprintf("required tool %q was not used", tool))
		}
	}
	if checks.MinToolCalls > 0 && run.ToolCalls < checks.MinToolCalls {
		reasons = append(reasons, fmt.Sprintf("tool calls %d < min %d", run.ToolCalls, checks.MinToolCalls))
	}
	if checks.MaxToolCalls > 0 && run.ToolCalls > checks.MaxToolCalls {
		reasons = append(reasons, fmt.Sprintf("tool calls %d > max %d", run.ToolCalls, checks.MaxToolCalls))
	}
	if checks.MaxSteps > 0 && run.Steps > checks.MaxSteps {
		reasons = append(reasons, fmt.Sprintf("steps %d > max %d", run.Steps, checks.MaxSteps))
	}
	if checks.MaxApprovals != nil && run.Approvals > *checks.MaxApprovals {
		reasons = append(reasons, fmt.Sprintf("approvals %d > max %d", run.Approvals, *checks.MaxApprovals))
	}
	if checks.MaxDurationMS > 0 && run.DurationMS > checks.MaxDurationMS {
		reasons = append(reasons, fmt.Sprintf("duration %dms > max %dms", run.DurationMS, checks.MaxDurationMS))
	}
	if checks.MaxTtftMS > 0 && run.TTFTMS > checks.MaxTtftMS {
		reasons = append(reasons, fmt.Sprintf("ttft %dms > max %dms", run.TTFTMS, checks.MaxTtftMS))
	}
	return reasons
}

func verifyTaskState(ctx context.Context, client *benchClient, task Task) []string {
	var reasons []string
	for _, verify := range task.Verify {
		output, err := client.runShellLine(ctx, verify.Line)
		if err != nil {
			reasons = append(reasons, fmt.Sprintf("verify %q failed: %v", verify.Line, err))
			continue
		}
		for _, reason := range evaluateVerify(verify, output) {
			reasons = append(reasons, fmt.Sprintf("verify %q: %s", verify.Line, reason))
		}
	}
	return reasons
}

func evaluateVerify(v VerifyCheck, output string) []string {
	var reasons []string
	trimmed := strings.TrimSpace(output)
	if v.Equals != "" && trimmed != strings.TrimSpace(v.Equals) {
		reasons = append(reasons, fmt.Sprintf("output %q != %q", trimmed, v.Equals))
	}
	lower := strings.ToLower(trimmed)
	if v.Contains != "" && !strings.Contains(lower, strings.ToLower(v.Contains)) {
		reasons = append(reasons, fmt.Sprintf("output %q missing %q", trimmed, v.Contains))
	}
	if v.NotContains != "" && strings.Contains(lower, strings.ToLower(v.NotContains)) {
		reasons = append(reasons, fmt.Sprintf("output %q contains forbidden %q", trimmed, v.NotContains))
	}
	if v.Min != nil || v.Max != nil {
		n, err := strconv.Atoi(trimmed)
		if err != nil {
			reasons = append(reasons, fmt.Sprintf("output %q is not an integer", trimmed))
		} else {
			if v.Min != nil && n < *v.Min {
				reasons = append(reasons, fmt.Sprintf("value %d < min %d", n, *v.Min))
			}
			if v.Max != nil && n > *v.Max {
				reasons = append(reasons, fmt.Sprintf("value %d > max %d", n, *v.Max))
			}
		}
	}
	return reasons
}

func attachSummary(rep *report, results []taskResult) {
	if results == nil {
		results = rep.Tasks
	}
	s := summary{Total: len(results)}
	if len(results) == 0 {
		rep.Summary = s
		return
	}
	var durations, ttfts []float64
	for _, r := range results {
		if r.Passed {
			s.Passed++
		}
		durations = append(durations, float64(r.DurationMS))
		ttfts = append(ttfts, float64(r.TTFTMS))
		s.AvgToolCalls += float64(r.ToolCalls)
		s.AvgSteps += float64(r.Steps)
		s.AvgInputTokens += float64(r.InputTokens)
		s.AvgOutputTokens += float64(r.OutputTokens)
		s.TotalTokens += r.TotalTokens
	}
	s.Failed = s.Total - s.Passed
	s.PassRate = float64(s.Passed) / float64(s.Total)
	n := float64(len(results))
	s.AvgToolCalls /= n
	s.AvgSteps /= n
	s.AvgInputTokens /= n
	s.AvgOutputTokens /= n
	sort.Float64s(durations)
	sort.Float64s(ttfts)
	s.AvgDurationMS = mean(durations)
	s.P50DurationMS = percentile(durations, 0.5)
	s.P95DurationMS = percentile(durations, 0.95)
	s.AvgTTFTMS = mean(ttfts)
	s.P50TTFTMS = percentile(ttfts, 0.5)
	s.P95TTFTMS = percentile(ttfts, 0.95)
	rep.Summary = s
}

func mean(values []float64) float64 {
	if len(values) == 0 {
		return 0
	}
	sum := 0.0
	for _, v := range values {
		sum += v
	}
	return sum / float64(len(values))
}

func percentile(values []float64, p float64) float64 {
	if len(values) == 0 {
		return 0
	}
	if p <= 0 {
		return values[0]
	}
	idx := int(math.Ceil(p*float64(len(values)))) - 1
	if idx < 0 {
		idx = 0
	}
	if idx >= len(values) {
		idx = len(values) - 1
	}
	return values[idx]
}

func printJSON(v any) {
	raw, _ := json.MarshalIndent(v, "", "  ")
	fmt.Println(string(raw))
}

func printTable(rep report, showAnswers bool) {
	fmt.Printf("Suite: %s  scale: %s\n", rep.Suite, rep.Scale)
	if rep.Seed != nil {
		fmt.Printf("Seed:  created %d records in %d ms\n", rep.Seed.Created, rep.Seed.DurationMS)
	}
	rows := make([][]string, 0, len(rep.Tasks))
	for _, r := range rep.Tasks {
		status := "PASS"
		if !r.Passed {
			status = "FAIL"
		}
		failure := ""
		if len(r.FailureReasons) > 0 {
			failure = strings.Join(r.FailureReasons, "; ")
		}
		row := []string{
			r.TaskID,
			r.Category,
			r.Difficulty,
			status,
			fmt.Sprintf("%d", r.DurationMS),
			fmt.Sprintf("%d", r.TTFTMS),
			fmt.Sprintf("%d", r.Steps),
			fmt.Sprintf("%d", r.ToolCalls),
			fmt.Sprintf("%d/%d", r.InputTokens, r.OutputTokens),
			truncate(failure, 80),
		}
		rows = append(rows, row)
	}
	printTableRows([]string{"task", "category", "difficulty", "result", "ms", "ttft", "steps", "tools", "tokens", "failure"}, rows)
	s := rep.Summary
	fmt.Printf("\nSummary: %d/%d passed (%.1f%%)\n", s.Passed, s.Total, s.PassRate*100)
	fmt.Printf("Latency: avg %.0fms p50 %.0fms p95 %.0fms  TTFT avg %.0fms p50 %.0fms p95 %.0fms\n",
		s.AvgDurationMS, s.P50DurationMS, s.P95DurationMS, s.AvgTTFTMS, s.P50TTFTMS, s.P95TTFTMS)
	fmt.Printf("Agent:   avg %.1f tool calls, %.1f steps, avg tokens %.0f in / %.0f out (total %d)\n",
		s.AvgToolCalls, s.AvgSteps, s.AvgInputTokens, s.AvgOutputTokens, s.TotalTokens)
	if showAnswers {
		for _, r := range rep.Tasks {
			fmt.Printf("\n--- %s ---\n%s\n", r.TaskID, r.FinalText)
		}
	}
}

func truncate(s string, max int) string {
	if max <= 0 || len(s) <= max {
		return s
	}
	if max <= 1 {
		return "…"
	}
	return s[:max-1] + "…"
}

func printTableRows(header []string, rows [][]string) {
	widths := make([]int, len(header))
	for i, h := range header {
		widths[i] = len(h)
	}
	for _, row := range rows {
		for i, cell := range row {
			if i < len(widths) && len(cell) > widths[i] {
				widths[i] = len(cell)
			}
		}
	}
	printRow := func(cells []string) {
		for i, cell := range cells {
			if i > 0 {
				fmt.Print("  ")
			}
			if i == len(cells)-1 {
				fmt.Print(cell)
			} else {
				fmt.Printf("%-*s", widths[i], cell)
			}
		}
		fmt.Println()
	}
	printRow(header)
	sep := make([]string, len(header))
	for i, w := range widths {
		sep[i] = strings.Repeat("─", w)
	}
	printRow(sep)
	for _, row := range rows {
		printRow(row)
	}
}
