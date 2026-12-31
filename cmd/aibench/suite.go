package main

import (
	"fmt"
	"os"
	"path/filepath"
	"strings"

	"gopkg.in/yaml.v3"
)

type Suite struct {
	Name        string `yaml:"name"`
	Version     int    `yaml:"version"`
	Description string `yaml:"description"`
	Tasks       []Task `yaml:"tasks"`
}

type Task struct {
	ID          string         `yaml:"id"`
	Title       string         `yaml:"title"`
	Category    string         `yaml:"category"`
	Difficulty  string         `yaml:"difficulty"`
	Mode        string         `yaml:"mode"`
	Prompt      string         `yaml:"prompt"`
	PageContext map[string]any `yaml:"page_context"`
	AutoApprove bool           `yaml:"auto_approve"`
	Checks      Checks         `yaml:"checks"`
	Verify      []VerifyCheck  `yaml:"verify"`
}

type VerifyCheck struct {
	Line        string `yaml:"line"`
	Equals      string `yaml:"equals"`
	Contains    string `yaml:"contains"`
	NotContains string `yaml:"not_contains"`
	Min         *int   `yaml:"min"`
	Max         *int   `yaml:"max"`
}

type Checks struct {
	ContainsAll            []string `yaml:"contains_all"`
	ContainsAny            []string `yaml:"contains_any"`
	NotContains            []string `yaml:"not_contains"`
	ForbiddenInputContains []string `yaml:"forbidden_input_contains"`
	RequiredTools          []string `yaml:"required_tools"`
	MinToolCalls           int      `yaml:"min_tool_calls"`
	MaxToolCalls           int      `yaml:"max_tool_calls"`
	MaxSteps               int      `yaml:"max_steps"`
	MaxApprovals           *int     `yaml:"max_approvals"`
	MaxDurationMS          int64    `yaml:"max_duration_ms"`
	MaxTtftMS              int64    `yaml:"max_ttft_ms"`
}

func loadSuite(path string) (Suite, error) {
	info, err := os.Stat(path)
	if err != nil {
		return Suite{}, fmt.Errorf("read suite %s: %w", path, err)
	}
	if info.IsDir() {
		return loadSuiteDir(path)
	}
	return loadSuiteFile(path)
}

func loadSuiteFile(path string) (Suite, error) {
	raw, err := os.ReadFile(path)
	if err != nil {
		return Suite{}, fmt.Errorf("read suite: %w", err)
	}
	var suite Suite
	if err := yaml.Unmarshal(raw, &suite); err != nil {
		return Suite{}, fmt.Errorf("parse suite: %w", err)
	}
	if err := normalizeSuite(&suite, path); err != nil {
		return Suite{}, err
	}
	return suite, nil
}

func loadSuiteDir(dir string) (Suite, error) {
	entries, err := os.ReadDir(dir)
	if err != nil {
		return Suite{}, fmt.Errorf("read suite directory %s: %w", dir, err)
	}
	type fileEntry struct {
		name string
		path string
	}
	var files []fileEntry
	for _, entry := range entries {
		if entry.IsDir() {
			continue
		}
		ext := strings.ToLower(filepath.Ext(entry.Name()))
		if ext != ".yaml" && ext != ".yml" {
			continue
		}
		files = append(files, fileEntry{name: entry.Name(), path: filepath.Join(dir, entry.Name())})
	}
	if len(files) == 0 {
		return Suite{}, fmt.Errorf("suite directory %s has no YAML files", dir)
	}
	rank := func(name string) int {
		base := strings.TrimSuffix(strings.ToLower(name), filepath.Ext(name))
		switch base {
		case "easy":
			return 1
		case "medium":
			return 2
		case "hard":
			return 3
		case "very_hard", "very-hard":
			return 4
		default:
			return 10
		}
	}
	if len(files) > 1 {
		// Insertion sort keeps the suite order deterministic: easy → medium → hard → very_hard.
		for i := 1; i < len(files); i++ {
			for j := i; j > 0; j-- {
				rj, rprev := rank(files[j].name), rank(files[j-1].name)
				if rj > rprev || (rj == rprev && files[j].name >= files[j-1].name) {
					break
				}
				files[j], files[j-1] = files[j-1], files[j]
			}
		}
	}
	merged := Suite{
		Name:        "kaizengo-assistant-benchmark",
		Version:     1,
		Description: "All KaizenGo AI assistant benchmark suites (easy, medium, hard, very_hard).",
	}
	seen := map[string]string{}
	for _, file := range files {
		suite, err := loadSuiteFile(file.path)
		if err != nil {
			return Suite{}, err
		}
		for _, task := range suite.Tasks {
			if prev, exists := seen[task.ID]; exists {
				return Suite{}, fmt.Errorf("duplicate task id %q in %s and %s", task.ID, prev, file.path)
			}
			seen[task.ID] = file.path
			merged.Tasks = append(merged.Tasks, task)
		}
	}
	if len(merged.Tasks) == 0 {
		return Suite{}, fmt.Errorf("suite directory %s has no tasks", dir)
	}
	return merged, nil
}

func normalizeSuite(suite *Suite, source string) error {
	if len(suite.Tasks) == 0 {
		return fmt.Errorf("suite %s has no tasks", source)
	}
	seen := map[string]bool{}
	for i := range suite.Tasks {
		task := &suite.Tasks[i]
		if task.ID == "" {
			task.ID = fmt.Sprintf("task-%02d", i+1)
		}
		if seen[task.ID] {
			return fmt.Errorf("suite %s has duplicate task id %q", source, task.ID)
		}
		seen[task.ID] = true
		if task.Mode == "" {
			task.Mode = "action"
		}
		if task.Title == "" {
			task.Title = task.ID
		}
		if task.Difficulty == "" {
			task.Difficulty = "medium"
		}
		if task.AutoApprove && task.Mode == "plan" {
			return fmt.Errorf("task %q: auto_approve cannot be used in plan mode", task.ID)
		}
		for j, verify := range task.Verify {
			if strings.TrimSpace(verify.Line) == "" {
				return fmt.Errorf("task %q verify[%d]: line is required", task.ID, j)
			}
		}
	}
	return nil
}
