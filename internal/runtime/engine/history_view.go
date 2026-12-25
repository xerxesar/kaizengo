package engine

import (
	"fmt"
	"strings"

	"kaizengo/internal/domain/appspec"
	"kaizengo/internal/domain/views"
)

const (
	autoHistoryLabel         = "History"
	autoHistoryLabelKey      = "k.history.title"
	autoHistoryDefaultSpan   = 2
	autoHistoryFormWeight    = 10
	viewKindRelations        = "relations"
	viewKindHistory          = "history"
	viewKindForm             = "form"
	historyComponentIDSuffix = "_history"
)

type layoutTrackShape struct {
	span int
	size string
}

func publishHistoryView(sc appspec.ViewSpec) views.View {
	return views.View{
		Name:     sc.Name,
		Kind:     views.HistoryView,
		Model:    sc.Model,
		Label:    sc.Label,
		LabelKey: sc.LabelKey,
	}
}

type historyInjection struct {
	screenName            string
	components            map[string]appspec.ViewComponentSpec
	explicitHistoryModels map[string]bool
	usedIDs               map[string]bool
	addedIDs              []string
	addedViews            []views.View
}

func newHistoryInjection(sc appspec.ViewSpec) *historyInjection {
	injection := &historyInjection{
		screenName:            sc.Name,
		components:            make(map[string]appspec.ViewComponentSpec, len(sc.Components)),
		explicitHistoryModels: make(map[string]bool),
		usedIDs:               make(map[string]bool, len(sc.Components)),
	}
	for _, component := range sc.Components {
		injection.components[component.ID] = component
		injection.usedIDs[component.ID] = true
		if strings.TrimSpace(component.Kind) == viewKindHistory {
			injection.explicitHistoryModels[strings.TrimSpace(component.Model)] = true
		}
	}
	return injection
}

func (h *historyInjection) shouldAddHistory(componentID string) bool {
	component, ok := h.components[strings.TrimSpace(componentID)]
	if !ok || strings.TrimSpace(component.Kind) != viewKindForm {
		return false
	}
	model := strings.TrimSpace(component.Model)
	if model == "" {
		return false
	}
	return !h.explicitHistoryModels[model]
}

func (h *historyInjection) relationsShape(siblings []views.LayoutNode) layoutTrackShape {
	for _, sibling := range siblings {
		component, ok := h.components[strings.TrimSpace(sibling.Component)]
		if !ok || strings.TrimSpace(component.Kind) != viewKindRelations {
			continue
		}
		if sibling.Span > 0 || strings.TrimSpace(sibling.Size) != "" {
			return layoutTrackShape{span: sibling.Span, size: strings.TrimSpace(sibling.Size)}
		}
	}
	return layoutTrackShape{span: autoHistoryDefaultSpan}
}

func (h *historyInjection) historyLeaf(component appspec.ViewComponentSpec, shape layoutTrackShape) views.LayoutNode {
	id := h.uniqueHistoryID(component.ID)
	h.usedIDs[id] = true
	h.addedIDs = append(h.addedIDs, id)
	h.addedViews = append(h.addedViews, views.View{
		Name:     h.screenName + "." + id,
		Kind:     views.HistoryView,
		Model:    component.Model,
		Label:    autoHistoryLabel,
		LabelKey: autoHistoryLabelKey,
	})
	return views.LayoutNode{
		Component: id,
		Span:      shape.span,
		Size:      shape.size,
	}
}

func (h *historyInjection) uniqueHistoryID(formID string) string {
	base := strings.TrimSpace(formID) + historyComponentIDSuffix
	if base == historyComponentIDSuffix {
		base = "form" + historyComponentIDSuffix
	}
	candidate := base
	for suffix := 2; h.usedIDs[candidate]; suffix++ {
		candidate = fmt.Sprintf("%s%d", base, suffix)
	}
	return candidate
}

func (h *historyInjection) expand(node views.LayoutNode, parentDirection string) []views.LayoutNode {
	if node.Component != "" && len(node.Items) == 0 {
		if !h.shouldAddHistory(node.Component) {
			return []views.LayoutNode{node}
		}
		return h.formWithHistory(node, parentDirection, layoutTrackShape{span: autoHistoryDefaultSpan})
	}
	if len(node.Items) == 0 {
		return []views.LayoutNode{node}
	}

	direction := strings.TrimSpace(node.Direction)
	if direction == "" {
		direction = "column"
	}
	shape := h.relationsShape(node.Items)
	items := make([]views.LayoutNode, 0, len(node.Items)+1)
	for _, child := range node.Items {
		if child.Component != "" && len(child.Items) == 0 && h.shouldAddHistory(child.Component) {
			items = append(items, h.formWithHistory(child, direction, shape)...)
			continue
		}
		items = append(items, h.expand(child, direction)...)
	}
	node.Items = items
	return []views.LayoutNode{node}
}

func (h *historyInjection) formWithHistory(
	formNode views.LayoutNode,
	parentDirection string,
	shape layoutTrackShape,
) []views.LayoutNode {
	component, ok := h.components[strings.TrimSpace(formNode.Component)]
	if !ok {
		return []views.LayoutNode{formNode}
	}
	historyNode := h.historyLeaf(component, shape)
	if parentDirection == "row" {
		return []views.LayoutNode{formNode, historyNode}
	}

	innerForm := formNode
	if innerForm.Span <= 0 && strings.TrimSpace(innerForm.Size) == "" {
		innerForm.Span = autoHistoryFormWeight
	}
	return []views.LayoutNode{{
		Direction: "row",
		Resizable: true,
		Size:      formNode.Size,
		Span:      formNode.Span,
		Items:     []views.LayoutNode{innerForm, historyNode},
	}}
}
