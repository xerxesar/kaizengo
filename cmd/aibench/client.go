package main

import (
	"bufio"
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"net/http/cookiejar"
	"strings"
	"time"
)

type benchClient struct {
	baseURL string
	http    *http.Client
}

func newBenchClient(baseURL string, timeout time.Duration) (*benchClient, error) {
	jar, err := cookiejar.New(nil)
	if err != nil {
		return nil, err
	}
	if timeout <= 0 {
		timeout = 180 * time.Second
	}
	return &benchClient{
		baseURL: strings.TrimRight(strings.TrimSpace(baseURL), "/"),
		http:    &http.Client{Jar: jar, Timeout: timeout},
	}, nil
}

func (c *benchClient) useDatabase(ctx context.Context, name string) error {
	body, _ := json.Marshal(map[string]string{"name": strings.TrimSpace(name)})
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, c.baseURL+"/web/database/use", bytes.NewReader(body))
	if err != nil {
		return err
	}
	req.Header.Set("Content-Type", "application/json")
	resp, err := c.http.Do(req)
	if err != nil {
		return err
	}
	defer resp.Body.Close()
	if resp.StatusCode != http.StatusOK {
		raw, _ := io.ReadAll(io.LimitReader(resp.Body, 2048))
		return fmt.Errorf("select database %q failed: HTTP %d %s", name, resp.StatusCode, strings.TrimSpace(string(raw)))
	}
	return nil
}

func (c *benchClient) login(ctx context.Context, email, password string) error {
	body, _ := json.Marshal(map[string]string{"email": email, "password": password})
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, c.baseURL+"/auth/login", bytes.NewReader(body))
	if err != nil {
		return err
	}
	req.Header.Set("Content-Type", "application/json")
	resp, err := c.http.Do(req)
	if err != nil {
		return err
	}
	defer resp.Body.Close()
	if resp.StatusCode != http.StatusOK {
		raw, _ := io.ReadAll(io.LimitReader(resp.Body, 2048))
		return fmt.Errorf("login failed: HTTP %d %s", resp.StatusCode, strings.TrimSpace(string(raw)))
	}
	return nil
}

func (c *benchClient) gql(ctx context.Context, query string, variables map[string]any) (map[string]any, error) {
	payload := map[string]any{"query": query}
	if variables != nil {
		payload["variables"] = variables
	}
	body, _ := json.Marshal(payload)
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, c.baseURL+"/graphql", bytes.NewReader(body))
	if err != nil {
		return nil, err
	}
	req.Header.Set("Content-Type", "application/json")
	resp, err := c.http.Do(req)
	if err != nil {
		return nil, err
	}
	defer resp.Body.Close()
	raw, _ := io.ReadAll(io.LimitReader(resp.Body, 8<<20))
	if resp.StatusCode != http.StatusOK {
		return nil, fmt.Errorf("GraphQL HTTP %d: %s", resp.StatusCode, strings.TrimSpace(string(raw)))
	}
	var decoded struct {
		Data   map[string]any `json:"data"`
		Errors []struct {
			Message string `json:"message"`
		} `json:"errors"`
	}
	if err := json.Unmarshal(raw, &decoded); err != nil {
		return nil, fmt.Errorf("invalid GraphQL response: %w", err)
	}
	if len(decoded.Errors) > 0 {
		msgs := make([]string, len(decoded.Errors))
		for i, e := range decoded.Errors {
			msgs[i] = e.Message
		}
		return nil, fmt.Errorf("GraphQL errors: %s", strings.Join(msgs, "; "))
	}
	return decoded.Data, nil
}

type seedResult struct {
	OK     bool
	Output string
	Data   string
}

func (c *benchClient) seedDemo(ctx context.Context, scale string) (seedResult, error) {
	line := "demo seed --scale " + strings.TrimSpace(scale)
	data, err := c.gql(ctx,
		`mutation($line: String!) { platformShell(line: $line) { ok output data } }`,
		map[string]any{"line": line})
	if err != nil {
		return seedResult{}, err
	}
	raw, _ := data["platformShell"].(map[string]any)
	result := seedResult{}
	result.OK, _ = raw["ok"].(bool)
	result.Output, _ = raw["output"].(string)
	result.Data, _ = raw["data"].(string)
	if !result.OK {
		return result, fmt.Errorf("demo seed failed: %s", strings.TrimSpace(result.Output))
	}
	return result, nil
}

type usageTotals struct {
	InputTokens     int
	OutputTokens    int
	TotalTokens     int
	ReasoningTokens int
	CachedTokens    int
}

func (u *usageTotals) addMap(m map[string]any) {
	u.InputTokens += intField(m, "inputTokens")
	u.OutputTokens += intField(m, "outputTokens")
	u.TotalTokens += intField(m, "totalTokens")
	u.ReasoningTokens += intField(m, "reasoningTokens")
	u.CachedTokens += intField(m, "cachedInputTokens")
}

func intField(m map[string]any, key string) int {
	switch v := m[key].(type) {
	case float64:
		return int(v)
	case int:
		return v
	case json.Number:
		n, _ := v.Int64()
		return int(n)
	}
	return 0
}

type chatRun struct {
	OK              bool
	FinalText       string
	Reasoning       string
	UsedTools       []string
	ToolCalls       int
	ToolErrors      int
	Approvals       int
	Steps           int
	FinishReason    string
	Error           string
	DurationMS      int64
	TTFTMS          int64
	Usage           usageTotals
	EventCount      int
	ToolOutputChars int
	ToolInputs      []string
}

func (c *benchClient) chat(ctx context.Context, sessionID string, task Task) (chatRun, error) {
	userMessage := map[string]any{
		"id":   "user-1",
		"role": "user",
		"parts": []map[string]any{
			{"type": "text", "text": task.Prompt},
		},
	}
	messages := []map[string]any{userMessage}

	var (
		run        = chatRun{OK: true}
		text       strings.Builder
		reasoning  strings.Builder
		toolParts  []map[string]any
		partByCall = map[string]map[string]any{}
		start      = time.Now()
		firstToken = false
	)
	markFirst := func() {
		if !firstToken {
			firstToken = true
			run.TTFTMS = time.Since(start).Milliseconds()
		}
	}
	const maxApprovalResumes = 30

	for attempt := 0; attempt <= maxApprovalResumes; attempt++ {
		payload := map[string]any{
			"id":       sessionID,
			"messages": messages,
			"mode":     task.Mode,
		}
		if len(task.PageContext) > 0 {
			payload["pageContext"] = task.PageContext
		}
		body, _ := json.Marshal(payload)
		req, err := http.NewRequestWithContext(ctx, http.MethodPost, c.baseURL+"/api/ai/chat", bytes.NewReader(body))
		if err != nil {
			return chatRun{}, err
		}
		req.Header.Set("Content-Type", "application/json")
		resp, err := c.http.Do(req)
		if err != nil {
			return chatRun{}, fmt.Errorf("chat request: %w", err)
		}
		if resp.StatusCode != http.StatusOK {
			raw, _ := io.ReadAll(io.LimitReader(resp.Body, 4096))
			resp.Body.Close()
			return chatRun{}, fmt.Errorf("chat HTTP %d: %s", resp.StatusCode, strings.TrimSpace(string(raw)))
		}

		approvals := map[string]string{}
		scanner := bufio.NewScanner(resp.Body)
		scanner.Buffer(make([]byte, 0, 256*1024), 4*1024*1024)
		for scanner.Scan() {
			line := strings.TrimSpace(scanner.Text())
			if !strings.HasPrefix(line, "data: ") {
				continue
			}
			payload := strings.TrimSpace(strings.TrimPrefix(line, "data: "))
			if payload == "[DONE]" {
				break
			}
			var event map[string]any
			if err := json.Unmarshal([]byte(payload), &event); err != nil {
				continue
			}
			run.EventCount++
			eventType, _ := event["type"].(string)
			switch eventType {
			case "start-step":
				run.Steps++
			case "text-delta":
				if delta, _ := event["delta"].(string); delta != "" {
					markFirst()
					text.WriteString(delta)
				}
			case "reasoning-delta":
				if delta, _ := event["delta"].(string); delta != "" {
					markFirst()
					reasoning.WriteString(delta)
				}
			case "tool-input-available":
				markFirst()
				run.ToolCalls++
				name, _ := event["toolName"].(string)
				callID, _ := event["toolCallId"].(string)
				if name != "" {
					run.UsedTools = append(run.UsedTools, name)
				}
				input := event["input"]
				if raw, err := json.Marshal(input); err == nil {
					run.ToolInputs = append(run.ToolInputs, string(raw))
				}
				part := map[string]any{
					"type":       "tool-" + name,
					"toolName":   name,
					"toolCallId": callID,
					"state":      "input-available",
					"input":      input,
				}
				toolParts = append(toolParts, part)
				if callID != "" {
					partByCall[callID] = part
				}
			case "tool-output-available":
				if preliminary, _ := event["preliminary"].(bool); preliminary {
					continue
				}
				callID, _ := event["toolCallId"].(string)
				part := partByCall[callID]
				if part == nil {
					continue
				}
				output := event["output"]
				part["state"] = "output-available"
				part["output"] = output
				if outputMap, ok := output.(map[string]any); ok {
					if okVal, exists := outputMap["ok"].(bool); exists && !okVal {
						run.ToolErrors++
					}
					if raw, err := json.Marshal(outputMap); err == nil {
						run.ToolOutputChars += len(raw)
					}
				}
			case "tool-approval-request":
				run.Approvals++
				callID, _ := event["toolCallId"].(string)
				approvalID, _ := event["approvalId"].(string)
				approvals[callID] = approvalID
				if part := partByCall[callID]; part != nil {
					part["state"] = "approval-requested"
					part["approval"] = map[string]any{"id": approvalID}
				}
			case "message-metadata":
				if md, ok := event["messageMetadata"].(map[string]any); ok {
					if usage, ok := md["usage"].(map[string]any); ok {
						run.Usage.addMap(usage)
					}
				}
			case "finish":
				if reason, _ := event["finishReason"].(string); reason != "" {
					run.FinishReason = reason
				}
			case "error":
				if msg, _ := event["errorText"].(string); msg != "" {
					run.OK = false
					run.Error = msg
				}
			}
		}
		scanErr := scanner.Err()
		resp.Body.Close()
		if scanErr != nil {
			run.OK = false
			if run.Error == "" {
				run.Error = "stream read: " + scanErr.Error()
			}
			break
		}
		if len(approvals) == 0 {
			break
		}
		if !task.AutoApprove {
			run.OK = false
			if run.Error == "" {
				run.Error = "tool approval required, but task auto_approve is disabled"
			}
			break
		}
		if attempt == maxApprovalResumes {
			run.OK = false
			run.Error = "too many approval resume rounds"
			break
		}
		// Simulate the user approving every pending mutation in this turn.
		for callID, approvalID := range approvals {
			part := partByCall[callID]
			if part == nil {
				continue
			}
			part["state"] = "approval-responded"
			part["approval"] = map[string]any{"id": approvalID, "approved": true}
		}
		assistantParts := make([]map[string]any, 0, len(toolParts)+1)
		for _, part := range toolParts {
			assistantParts = append(assistantParts, part)
		}
		if text.Len() > 0 {
			assistantParts = append(assistantParts, map[string]any{"type": "text", "text": text.String()})
		}
		messages = []map[string]any{
			userMessage,
			{"id": "assistant-1", "role": "assistant", "parts": assistantParts},
		}
	}

	if !firstToken {
		run.TTFTMS = time.Since(start).Milliseconds()
	}
	run.DurationMS = time.Since(start).Milliseconds()
	run.FinalText = text.String()
	run.Reasoning = reasoning.String()
	return run, nil
}

func (c *benchClient) runShellLine(ctx context.Context, line string) (string, error) {
	data, err := c.gql(ctx,
		`mutation($line: String!) { platformShell(line: $line) { ok output data } }`,
		map[string]any{"line": line})
	if err != nil {
		return "", err
	}
	raw, _ := data["platformShell"].(map[string]any)
	ok, _ := raw["ok"].(bool)
	output, _ := raw["output"].(string)
	if !ok {
		msg := strings.TrimSpace(strings.TrimPrefix(strings.TrimSpace(output), "error:"))
		if msg == "" {
			msg = "verification command failed"
		}
		return "", fmt.Errorf("%s", msg)
	}
	return output, nil
}
