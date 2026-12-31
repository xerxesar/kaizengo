package ai

import (
	"context"
	"encoding/json"
	"fmt"
	"strings"
	"sync"

	"kaizengo/internal/runtime/progress"
	"kaizengo/internal/runtime/shell"
)

// platformCommandResult is the outcome of one CLI command inside a batch.
type platformCommandResult struct {
	Line    string `json:"line,omitempty"`
	OK      bool   `json:"ok"`
	Output  string `json:"output,omitempty"`
	Data    any    `json:"data,omitempty"`
	Error   string `json:"error,omitempty"`
	Changed bool   `json:"changed,omitempty"`
}

// platformCommandLines extracts the command lines from platform_shell input.
// The legacy single `line` argument is still accepted for saved sessions;
// new calls pass an array in `commands`.
func platformCommandLines(input map[string]any) ([]string, error) {
	line := ""
	if raw, ok := input["line"]; ok && raw != nil {
		value, ok := raw.(string)
		if !ok {
			return nil, fmt.Errorf("platform_shell `line` must be a string")
		}
		line = strings.TrimSpace(value)
	}

	var commands []string
	hasCommands := false
	if raw, ok := input["commands"]; ok && raw != nil {
		hasCommands = true
		switch values := raw.(type) {
		case []any:
			commands = make([]string, 0, len(values))
			for i, item := range values {
				value, ok := item.(string)
				if !ok {
					return nil, fmt.Errorf("platform_shell commands[%d] must be a string", i)
				}
				value = strings.TrimSpace(value)
				if value == "" {
					return nil, fmt.Errorf("platform_shell commands[%d] must not be empty", i)
				}
				commands = append(commands, value)
			}
		case []string:
			commands = make([]string, 0, len(values))
			for i, value := range values {
				value = strings.TrimSpace(value)
				if value == "" {
					return nil, fmt.Errorf("platform_shell commands[%d] must not be empty", i)
				}
				commands = append(commands, value)
			}
		default:
			return nil, fmt.Errorf("platform_shell `commands` must be an array of strings")
		}
	}

	if line != "" && hasCommands {
		return nil, fmt.Errorf("platform_shell: pass either `commands` or `line`, not both")
	}
	if hasCommands {
		if len(commands) == 0 {
			return nil, fmt.Errorf("platform_shell `commands` must not be empty")
		}
		if len(commands) > maxBatchCommands {
			return nil, fmt.Errorf("platform_shell supports at most %d commands per call (got %d)", maxBatchCommands, len(commands))
		}
		return commands, nil
	}
	if line == "" {
		return nil, fmt.Errorf("platform_shell requires a non-empty `commands` array")
	}
	return []string{line}, nil
}

func (s *Server) validatePlatformCall(ctx context.Context, name string, input map[string]any) error {
	if name != toolPlatformShell || s.validateShell == nil {
		return nil
	}

	lines, err := platformCommandLines(input)
	if err != nil {
		return err
	}

	for _, line := range lines {
		if !lineNeedsApproval(line) {
			continue
		}

		if err := s.validateShell(ctx, line); err != nil {
			return fmt.Errorf("%s: %w", line, err)
		}
	}

	return nil
}

func (s *Server) runPlatformLine(ctx context.Context, line string, outputBudget, dataBudget int) platformCommandResult {
	if err := shell.CheckLine(line); err != nil {
		message := err.Error()
		return platformCommandResult{Line: line, OK: false, Output: message, Error: message}
	}
	res := s.runShell(ctx, line)
	out := platformCommandResult{
		Line:    line,
		OK:      res.OK,
		Output:  truncateText(res.Output, outputBudget),
		Changed: res.OK && lineNeedsApproval(line),
	}
	if !res.OK {
		out.Error = strings.TrimSpace(strings.TrimPrefix(strings.TrimSpace(res.Output), "error:"))
		if out.Error == "" {
			out.Error = "command failed"
		}
	}
	if res.Data != nil {
		if b, err := json.Marshal(res.Data); err == nil {
			if len(b) <= dataBudget || hasShellAction(res.Data) {
				out.Data = res.Data
			} else {
				hint := "\n(data omitted: too large; use --fields, page/pageSize, `describe`, or `domain summary <app>` for a compact view)"
				if out.Output != "" {
					out.Output += hint
				} else {
					out.Output = strings.TrimPrefix(hint, "\n")
				}
			}
		}
	}
	return out
}

func (s *Server) execPlatformCommands(ctx context.Context, lines []string) toolOutput {
	session := toolProgressSessionFromContext(ctx)
	if session != nil {
		session.setCommandTotal(len(lines))
	}
	runLine := func(i, outputBudget, dataBudget int) platformCommandResult {
		line := lines[i]
		lineCtx := ctx
		if session != nil {
			session.commandStarted(i+1, line)
			lineCtx = progress.WithReporter(ctx, func(event progress.Event) {
				session.batchEvent(i+1, line, event)
			})
		}
		result := s.runPlatformLine(lineCtx, line, outputBudget, dataBudget)
		if session != nil {
			session.commandFinished(i + 1)
		}
		return result
	}
	if len(lines) == 1 {
		res := runLine(0, maxToolOutputChars, maxToolDataChars)
		return toolOutput{
			OK:      res.OK,
			Output:  res.Output,
			Data:    res.Data,
			Error:   res.Error,
			Changed: res.Changed,
		}
	}

	// Keep the JSON result inside the model tool-message budget even for a
	// full batch; the model consumes structured data while the human-formatted
	// output remains available to the UI.
	perItemBudget := (maxToolMessageChars * 3 / 4) / len(lines)
	dataBudget := perItemBudget * 2 / 3
	outputBudget := perItemBudget - dataBudget
	results := make([]platformCommandResult, len(lines))
	run := func(i int) {
		if err := ctx.Err(); err != nil {
			results[i] = platformCommandResult{Line: lines[i], OK: false, Output: "error: " + err.Error()}
			return
		}
		results[i] = runLine(i, outputBudget, dataBudget)
	}

	sequential := false
	for _, line := range lines {
		if lineNeedsApproval(line) {
			sequential = true
			break
		}
	}
	if sequential {
		for i := range lines {
			run(i)
		}
	} else {
		var wg sync.WaitGroup
		for i := range lines {
			wg.Add(1)
			go func(i int) {
				defer wg.Done()
				run(i)
			}(i)
		}
		wg.Wait()
	}

	out := toolOutput{OK: true, Results: results}
	failed := 0
	firstError := ""
	for _, result := range results {
		if result.Changed {
			out.Changed = true
		}
		if result.OK {
			continue
		}
		failed++
		if firstError == "" {
			firstError = strings.TrimSpace(result.Output)
			if firstError == "" {
				firstError = strings.TrimSpace(result.Error)
			}
		}
	}
	if failed > 0 {
		out.OK = false
		out.Error = fmt.Sprintf("%d of %d commands failed", failed, len(results))
		if firstError != "" {
			out.Error += ": " + firstError
		}
	}
	return out
}
