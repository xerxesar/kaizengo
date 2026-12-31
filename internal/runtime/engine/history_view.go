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
	viewKindDuties           = "duties"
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
	explicitDutiesModels   map[string]bool
	dutyTargetModels      map[string]bool
	usedIDs               map[string]bool
	addedIDs              []string
	addedViews            []views.View
}

func newHistoryInjection(sc appspec.ViewSpec, dutyTargets map[string]bool) *historyInjection {
	injection := &historyInjection{
		screenName:            sc.Name,
		components:            make(map[string]appspec.ViewComponentSpec, len(sc.Components)),
		explicitHistoryModels: make(map[string]bool),
		explicitDutiesModels:   make(map[string]bool),
		dutyTargetModels:      dutyTargets,
		usedIDs:               make(map[string]bool, len(sc.Components)),
	}
	if injection.dutyTargetModels == nil {
		injection.dutyTargetModels = map[string]bool{}
	}
	for _, component := range sc.Components {
		injection.components[component.ID] = component
		injection.usedIDs[component.ID] = true
		switch strings.TrimSpace(component.Kind) {
		case viewKindHistory:
			injection.explicitHistoryModels[strings.TrimSpace(component.Model)] = true
		case viewKindDuties:
			injection.explicitDutiesModels[strings.TrimSpace(component.Model)] = true
		}
	}
	return injection
}

func (h *historyInjection) formComponent(componentID string) (appspec.ViewComponentSpec, bool) {
	component, ok := h.components[strings.TrimSpace(componentID)]
	if !ok || strings.TrimSpace(component.Kind) != viewKindForm {
		return appspec.ViewComponentSpec{}, false
	}
	if strings.TrimSpace(component.Model) == "" {
		return appspec.ViewComponentSpec{}, false
	}
	return component, true
}

func (h *historyInjection) shouldAddHistory(componentID string) bool {
	component, ok := h.formComponent(componentID)
	return ok && !h.explicitHistoryModels[strings.TrimSpace(component.Model)]
}

func (h *historyInjection) shouldAddDuties(componentID string) bool {
	component, ok := h.formComponent(componentID)
	if !ok {
		return false
	}
	model := strings.TrimSpace(component.Model)
	return h.dutyTargetModels[model] && !h.explicitDutiesModels[model]
}

func (h *historyInjection) shouldAddSidePanel(componentID string) bool {
	return h.shouldAddHistory(componentID) || h.shouldAddDuties(componentID)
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
	id := h.uniqueSideID(component.ID, historyComponentIDSuffix)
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

func (h *historyInjection) dutiesLeaf(component appspec.ViewComponentSpec, shape layoutTrackShape) views.LayoutNode {
	id := h.uniqueSideID(component.ID, dutyComponentSuffix)
	h.usedIDs[id] = true
	h.addedIDs = append(h.addedIDs, id)
	h.addedViews = append(h.addedViews, views.View{
		Name:     h.screenName + "." + id,
		Kind:     views.DutiesView,
		Model:    component.Model,
		Label:    autoDutiesLabel,
		LabelKey: autoDutiesLabelKey,
	})
	return views.LayoutNode{
		Component: id,
		Span:      shape.span,
		Size:      shape.size,
	}
}

func (h *historyInjection) uniqueSideID(formID, suffix string) string {
	base := strings.TrimSpace(formID) + suffix
	if base == suffix {
		base = "form" + suffix
	}
	candidate := base
	for suffix := 2; h.usedIDs[candidate]; suffix++ {
		candidate = fmt.Sprintf("%s%d", base, suffix)
	}
	return candidate
}

func (h *historyInjection) expand(node views.LayoutNode, parentDirection string) []views.LayoutNode {
	if node.Component != "" && len(node.Items) == 0 {
		if !h.shouldAddSidePanel(node.Component) {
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
		if child.Component != "" && len(child.Items) == 0 && h.shouldAddSidePanel(child.Component) {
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
	var leaves []views.LayoutNode
	if h.shouldAddHistory(component.ID) {
		leaves = append(leaves, h.historyLeaf(component, shape))
	}
	if h.shouldAddDuties(component.ID) {
		leaves = append(leaves, h.dutiesLeaf(component, shape))
	}
	if len(leaves) == 0 {
		return []views.LayoutNode{formNode}
	}
	if parentDirection == "row" {
		return append([]views.LayoutNode{formNode}, leaves...)
	}

	innerForm := formNode
	if innerForm.Span <= 0 && strings.TrimSpace(innerForm.Size) == "" {
		innerForm.Span = autoHistoryFormWeight
	}
	items := append([]views.LayoutNode{innerForm}, leaves...)
	return []views.LayoutNode{{
		Direction: "row",
		Resizable: true,
		Size:      formNode.Size,
		Span:      formNode.Span,
		Items:     items,
	}}
}
