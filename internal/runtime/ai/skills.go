package ai

import (
	"context"
	"embed"
	"fmt"
	"io/fs"
	"sort"
	"strings"

	"kaizengo/internal/domain/appspec"
	"kaizengo/internal/host/module"
)

//go:embed skills/*.md
var skillFiles embed.FS

type skillInfo struct {
	Name         string
	Description  string
	When         string
	Instructions string
	App          string
}

var builtinSkills = loadBuiltinSkills()

func loadBuiltinSkills() []skillInfo {
	entries, err := fs.ReadDir(skillFiles, "skills")
	if err != nil {
		return nil
	}
	out := make([]skillInfo, 0, len(entries))
	for _, entry := range entries {
		if entry.IsDir() || !strings.HasSuffix(entry.Name(), ".md") {
			continue
		}
		raw, err := skillFiles.ReadFile("skills/" + entry.Name())
		if err != nil {
			continue
		}
		skill, err := parseSkillFile(string(raw))
		if err != nil {
			continue
		}
		out = append(out, skill)
	}
	sort.Slice(out, func(i, j int) bool { return out[i].Name < out[j].Name })
	return out
}

func parseSkillFile(raw string) (skillInfo, error) {
	raw = strings.TrimSpace(raw)
	if !strings.HasPrefix(raw, "---") {
		return skillInfo{}, fmt.Errorf("skill missing frontmatter")
	}
	parts := strings.SplitN(strings.TrimPrefix(raw, "---"), "---", 2)
	if len(parts) != 2 {
		return skillInfo{}, fmt.Errorf("skill frontmatter not closed")
	}
	skill := skillInfo{Instructions: strings.TrimSpace(parts[1])}
	for _, line := range strings.Split(parts[0], "\n") {
		key, value, ok := strings.Cut(strings.TrimSpace(line), ":")
		if !ok {
			continue
		}
		value = strings.TrimSpace(value)
		switch strings.ToLower(strings.TrimSpace(key)) {
		case "name":
			skill.Name = value
		case "description":
			skill.Description = value
		case "when":
			skill.When = value
		}
	}
	if skill.Name == "" {
		return skillInfo{}, fmt.Errorf("skill missing name")
	}
	return skill, nil
}

func catalogSkills(data runtimeContextData) []skillInfo {
	byName := map[string]skillInfo{}
	for _, skill := range builtinSkills {
		byName[skill.Name] = skill
	}

	appNames := make([]string, 0, len(data.apps))
	for name := range data.apps {
		appNames = append(appNames, name)
	}
	sort.Strings(appNames)
	for _, appName := range appNames {
		info := data.apps[appName]
		if !info.hasSpec {
			continue
		}
		for _, skill := range info.spec.AI.Skills {
			name := strings.TrimSpace(skill.Name)
			if name == "" {
				continue
			}
			byName[name] = skillInfo{
				Name:         name,
				Description:  strings.TrimSpace(skill.Description),
				When:         strings.TrimSpace(skill.When),
				Instructions: strings.TrimSpace(skill.Instructions),
				App:          appName,
			}
		}
	}

	out := make([]skillInfo, 0, len(byName))
	for _, skill := range byName {
		out = append(out, skill)
	}
	sort.Slice(out, func(i, j int) bool { return out[i].Name < out[j].Name })
	return out
}

func findSkill(data runtimeContextData, name string) (skillInfo, bool) {
	want := strings.ToLower(strings.TrimSpace(name))
	for _, skill := range catalogSkills(data) {
		if strings.ToLower(skill.Name) == want {
			return skill, true
		}
	}
	return skillInfo{}, false
}

func loadSkillTool(ctx context.Context, host *module.Host, name string) toolOutput {
	trimmed := strings.TrimSpace(name)
	if trimmed == "" {
		return toolError("skill_load requires a non-empty `name`")
	}
	data := collectRuntimeContext(ctx, host, "")
	skill, ok := findSkill(data, trimmed)
	if !ok {
		available := make([]string, 0, len(catalogSkills(data)))
		for _, item := range catalogSkills(data) {
			available = append(available, item.Name)
		}
		return toolError(fmt.Sprintf("unknown skill %q; available: %s", trimmed, strings.Join(available, ", ")))
	}

	var b strings.Builder
	b.WriteString("Skill: ")
	b.WriteString(skill.Name)
	if skill.App != "" {
		b.WriteString(" (app ")
		b.WriteString(skill.App)
		b.WriteString(")")
	}
	b.WriteString("\n")
	if skill.Description != "" {
		b.WriteString("Description: ")
		b.WriteString(skill.Description)
		b.WriteString("\n")
	}
	if skill.When != "" {
		b.WriteString("When: ")
		b.WriteString(skill.When)
		b.WriteString("\n")
	}
	b.WriteString("\n")
	b.WriteString(skill.Instructions)
	return toolOutput{OK: true, Output: b.String()}
}

func appAISpecFor(data runtimeContextData, app string) appspec.AISpec {
	info, ok := data.apps[app]
	if !ok || !info.hasSpec {
		return appspec.AISpec{}
	}
	return info.spec.AI
}
