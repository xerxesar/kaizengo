package appspec

import (
	"fmt"
	"regexp"
	"strings"
)

var nameRe = regexp.MustCompile(`^[a-z][a-z0-9_]*$`)
var fieldNameRe = regexp.MustCompile(`^[a-z][a-zA-Z0-9_]*$`)

// AppSpec is the declarative module contract for Odoo-like app scaffolding.
type AppSpec struct {
	Name             string
	Title            string
	Summary          string
	Icon             string   // Lucide icon name or app-relative PNG/SVG path
	Color            string   // Accent color for the app icon and menu entries
	Categories       []string // Apps menu groups (app-defined labels)
	Depends          []string
	Provides         []string
	Uses             []string
	EnableExtensions bool
	Schema           string // Postgres schema (default: Name)
	Resource         string // permissions resource (default: Name)
	EnableAuth       bool
	EnableI18n       bool
	EnableSPA        bool
	AutoInstall      bool // install on first boot; always loaded with the shell
	Nav              NavSpec
	Menus            []MenuSpec
	Models           []ModelSpec
	Queries          []QuerySpec
	Commands         []CommandSpec
	Jobs             []JobSpec
	Workflows        []WorkflowSpec
	Pages            []PageSpec          // yaml pages: screen chrome + component slots
	PageComponents   []PageComponentSpec // yaml pageComponents: reusable collection/form widgets
	Views            []ViewSpec          // expanded from pages (runtime / validation)
	Locales          []LocaleSpec
	Extends          []ExtendSpec
	Exports          ExportSpec
	Security         SecuritySpec // merged from security: file list
	Keymap           KeymapSpec   // merged from keymap: file list
	AI               AISpec       `yaml:"ai,omitempty"`
}

type ModelSpec struct {
	Name     string
	Internal bool // create/update/delete only via engine.WithInternal
	Virtual  bool // no Postgres table; list via RegisterModel (code-backed)
	Fields   []FieldSpec
	Search   *SearchSpec
	Filters  []FilterPresetSpec
	Charts   []ChartPresetSpec
	Indexes  []IndexSpec
	// History disables automatic history recording when explicitly false.
	History *bool `yaml:"history,omitempty"`
	// Context opts out of default context fields (see context.go):
	// createdAt, modifiedAt, organization, company, project, site.
	Context ContextSpec `yaml:"context,omitempty"`
}

// ContextSpec disables individual default context fields for a model,
// e.g. context: {disable: [company, project, site]} on a user model.
type ContextSpec struct {
	Disable []string `yaml:"disable,omitempty"`
}

// QuerySpec declares a named read on the public GraphQL surface.
// Use list/get shorthand for ModelRegistry reads, or omit them and register a Go handler.
type QuerySpec struct {
	Name    string
	List    string // model name → List
	Get     string // model name → Get by id
	Args    []FieldSpec
	Returns string // optional explicit return hint (model, model[], int, bool, string)
}

// CommandSpec declares a named write/intent on the public GraphQL surface.
// Use create/update/delete shorthand for ModelRegistry writes, or omit them and register a Go handler.
type CommandSpec struct {
	Name     string
	Create   string // model name → Create
	Update   string // model name → Update
	Delete   string // model name → Delete
	Args     []FieldSpec
	Returns  string
	Criteria WorkflowCriteria // current row must match before patch commands apply
}

// HasCQRS reports whether the app declares a command/query public API
// (GraphQL model CRUD is not registered in that mode).
func (s AppSpec) HasCQRS() bool {
	return len(s.Queries) > 0 || len(s.Commands) > 0
}

// SearchSpec declares a search collection for a model.
type SearchSpec struct {
	Collection string   `yaml:"collection"`
	Fields     []string `yaml:"fields"`
}

type FieldSpec struct {
	Name       string         `yaml:"name"`
	Type       string         `yaml:"type"` // see CanonicalFieldType
	Required   bool           `yaml:"required"`
	Indexed    bool           `yaml:"indexed"`
	Unique     bool           `yaml:"unique,omitempty"`
	Readonly   bool           `yaml:"readonly"`
	Default    any            `yaml:"default"`
	Values     []string       `yaml:"values"`             // required when type is enum
	Relation   string         `yaml:"relation"`           // app.model or model (relation types)
	Inverse    string         `yaml:"inverse"`            // one2many: field name on the related model
	OnDelete   string         `yaml:"onDelete,omitempty"` // many2one: restrict | set null | cascade
	Compute    string         `yaml:"compute,omitempty"`  // expression, or "hook" for Hooks.Compute
	Related    string         `yaml:"related,omitempty"`  // many2one path, e.g. topicId.name
	Depends    []string       `yaml:"depends,omitempty"`  // fields that feed compute / related
	Store      *bool          `yaml:"store,omitempty"`    // computed fields default to stored
	Validate   ValidateSpec   `yaml:"validate"`
	Prefix     string         `yaml:"prefix,omitempty"`   // code: literal prefix before the number
	Padding    int            `yaml:"padding,omitempty"`  // code: zero-pad width (default 5)
	Sequence   string         `yaml:"sequence,omitempty"` // code: counter key (default app.model[.field])
	Lifecycle  *LifecycleSpec `yaml:"lifecycle,omitempty"`
	EditableIn []string       `yaml:"editableIn,omitempty,flow"`
	// History disables change tracking for this field when explicitly false.
	History *bool `yaml:"history,omitempty"`
}

// IsEnum reports whether the field is an enumeration.
func (f FieldSpec) IsEnum() bool {
	return strings.EqualFold(f.Type, "enum") || len(f.Values) > 0
}

// EnumTypeName returns the Go type name for an enum field (e.g. UserStatus).
func (f FieldSpec) EnumTypeName(model string) string {
	return pascal(model) + pascal(f.Name)
}

// ValidateSpec declares declarative field constraints (spec hooks).
type ValidateSpec struct {
	MinLength int    `yaml:"minLength"`
	MaxLength int    `yaml:"maxLength"`
	Pattern   string `yaml:"pattern"`
	Min       *int   `yaml:"min"`
	Max       *int   `yaml:"max"`
}

// ViewActionSpec is a CQRS command shortcut on a collection row or open form.
// Args values are literals or field names on the current record. Domain gates visibility.
type ViewActionSpec struct {
	ID       string         `yaml:"id,omitempty"`
	Label    string         `yaml:"label,omitempty"`
	LabelKey string         `yaml:"labelKey,omitempty"`
	Command  string         `yaml:"command"`
	Args     map[string]any `yaml:"args,omitempty"`
	Domain   any            `yaml:"domain,omitempty"`
	Variant  string         `yaml:"variant,omitempty"` // danger
}

// ViewComponentSpec is one collection or form placed on a screen.
// SpecScreen id matches ID. Span and size apply when layout is only a direction.
type ViewComponentSpec struct {
	ID              string              `yaml:"id"`
	Kind            string              `yaml:"kind"` // collection | table | kanban | chart | form | relations | history | duties | tasks | recent | map | overview
	Model           string              `yaml:"model"`
	Label           string              `yaml:"label,omitempty"`
	LabelKey        string              `yaml:"labelKey,omitempty"`
	DefaultView     string              `yaml:"defaultView,omitempty"`
	Views           []string            `yaml:"views,omitempty"`
	GroupBy         []string            `yaml:"groupBy,omitempty"`
	Columns         []ViewColumnSpec    `yaml:"columns,omitempty"`
	FormView        FormViewLayout      `yaml:"view,omitempty"`
	Filters         []FilterPresetSpec  `yaml:"filters,omitempty"`
	ItemClick       string              `yaml:"itemClick,omitempty"` // openForm | none (default openForm)
	ItemForm        string              `yaml:"itemForm,omitempty"`  // form component id or catalog view name
	ItemOpen        string              `yaml:"itemOpen,omitempty"`  // auto | inline | dialog | navigate
	Actions         []ViewActionSpec    `yaml:"actions,omitempty"`
	Use             string              `yaml:"use,omitempty"`         // app.componentId from depends
	ParentLink      string              `yaml:"parentLink,omitempty"`  // many2one on child filtered to parent form record
	LinesAddRow     string              `yaml:"linesAddRow,omitempty"` // embedded lines: add-row control start | end (default end)
	SourceApp       string              `yaml:"-"`                     // set when use: copies from another app
	SourceComponent string              `yaml:"-"`                     // component id in SourceApp (use: app.componentId)
	Map             *MapSpec            `yaml:"map,omitempty"`
	Calendar        *CalendarSpec       `yaml:"calendar,omitempty"`
	Overview        *OverviewSpec       `yaml:"overview,omitempty"`
	RelationsMode   string              `yaml:"relationsMode,omitempty"` // all | explicit
	Relations       []RelationGroupSpec `yaml:"relations,omitempty"`
	Depth           int                 `yaml:"depth,omitempty"`  // default hierarchy levels for relation groups
	Levels          int                 `yaml:"levels,omitempty"` // alias for depth
	Span            int                 `yaml:"span,omitempty"`
	Size            string              `yaml:"size,omitempty"`
}

// Layout is the catalog view for this component: "{page}.{id}".
func (c ViewComponentSpec) Layout(page string) ViewSpec {
	return ViewSpec{
		Name: page + "." + c.ID, Kind: c.Kind, Model: c.Model,
		Label: c.Label, LabelKey: c.LabelKey,
		DefaultView: c.DefaultView, Views: c.Views, GroupBy: c.GroupBy,
		Columns: c.EffectiveColumns(), FormView: c.FormView, Filters: c.Filters,
		ItemClick: c.ItemClick, ItemForm: c.ItemForm, ItemOpen: c.ItemOpen,
		Actions:       append([]ViewActionSpec(nil), c.Actions...),
		Map:           c.Map,
		Calendar:      c.Calendar,
		Overview:      c.Overview,
		RelationsMode: c.RelationsMode,
		Relations:     append([]RelationGroupSpec(nil), c.Relations...),
		Depth:         c.Depth,
		Levels:        c.Levels,
		LinesAddRow:   c.LinesAddRow,
	}
}

// ViewSpec is a menu-mountable view. Path mounts a compiled React page.
// Kind plus columns, view (form layout), filters, and groupBy is one editable layout.
// A page lists several of those under components; each SpecScreen id binds to one.
type ViewSpec struct {
	Name          string              `yaml:"name"`
	Path          string              `yaml:"path,omitempty"` // views/Name.page.tsx — compiled page
	Type          string              `yaml:"type,omitempty"` // page — discovered or path-backed
	Kind          string              `yaml:"kind,omitempty"` // collection | table | kanban | chart | form | relations | history | duties | tasks | recent | map | overview
	Model         string              `yaml:"model,omitempty"`
	Label         string              `yaml:"label,omitempty"`
	LabelKey      string              `yaml:"labelKey,omitempty"`
	DefaultView   string              `yaml:"defaultView,omitempty"`
	Views         []string            `yaml:"views,omitempty"` // collection modes: table | kanban | …
	GroupBy       []string            `yaml:"groupBy,omitempty"`
	Columns       []ViewColumnSpec    `yaml:"columns,omitempty"`
	FormView      FormViewLayout      `yaml:"-"`                   // yaml `view` on form-only views; screen chrome uses Layout
	Filters       []FilterPresetSpec  `yaml:"filters,omitempty"`   // when set, replaces the model's presets for this screen
	ItemClick     string              `yaml:"itemClick,omitempty"` // openForm | none (collections)
	ItemForm      string              `yaml:"itemForm,omitempty"`  // target form component or catalog view
	ItemOpen      string              `yaml:"itemOpen,omitempty"`  // auto | inline | dialog | navigate
	Actions       []ViewActionSpec    `yaml:"actions,omitempty"`
	Map           *MapSpec            `yaml:"map,omitempty"`
	Calendar      *CalendarSpec       `yaml:"calendar,omitempty"`
	Overview      *OverviewSpec       `yaml:"overview,omitempty"`
	RelationsMode string              `yaml:"relationsMode,omitempty"`
	Relations     []RelationGroupSpec `yaml:"relations,omitempty"`
	Depth         int                 `yaml:"depth,omitempty"`  // default hierarchy levels for relations views
	Levels        int                 `yaml:"levels,omitempty"` // alias for depth
	Layout        ViewLayoutSpec      `yaml:"-"`                // yaml `view` row/col tree on screens; legacy `layout` alias on unmarshal
	Components    []ViewComponentSpec `yaml:"components,omitempty"`
	LinesAddRow   string              `yaml:"linesAddRow,omitempty"` // embedded lines table: start | end
}

// ViewLayoutSpec places components. A scalar (`column` or `row`) stacks every
// component. A mapping nests rows and columns; each node is a component or a region.
type ViewLayoutSpec struct {
	Direction string           `yaml:"direction,omitempty"` // column | row
	Component string           `yaml:"component,omitempty"` // components[].id
	Size      string           `yaml:"size,omitempty"`      // track size: 1fr, 2fr, 20rem, 40%
	Span      int              `yaml:"span,omitempty"`      // track weight when size is empty
	Resizable bool             `yaml:"resizable,omitempty"` // drag handles between child tracks
	Items     []ViewLayoutSpec `yaml:"items,omitempty"`
}

// NavSpec configures the shell apps dropdown entry for this module.
type NavSpec struct {
	Label    string `yaml:"label,omitempty"`
	LabelKey string `yaml:"labelKey,omitempty"`
	Route    string `yaml:"route,omitempty"`
	Order    int    `yaml:"order,omitempty"`
}

// MenuSpec declares in-app navigation (Odoo-style menuitems).
type MenuSpec struct {
	ID       string     `yaml:"id"`
	Label    string     `yaml:"label,omitempty"`
	LabelKey string     `yaml:"labelKey,omitempty"`
	View     string     `yaml:"view,omitempty"`  // views: entry (path page or dynamic layout)
	Model    string     `yaml:"model,omitempty"` // generated list for this model (no views: entry)
	Route    string     `yaml:"route,omitempty"`
	Order    int        `yaml:"order,omitempty"`
	Children []MenuSpec `yaml:"children,omitempty"`
	// Placeholder marks a group that is intentionally empty for now (the shell
	// renders it disabled). Without it a menu must set view, model, or children.
	Placeholder bool `yaml:"placeholder,omitempty"`
}

type LocaleSpec struct {
	ID       string            `yaml:"id"`
	Name     string            `yaml:"name,omitempty"`
	Dir      string            `yaml:"dir,omitempty"` // ltr|rtl
	Messages map[string]string `yaml:"messages,omitempty"`
}

func (s AppSpec) Validate() error {
	return s.validate("")
}

func (s AppSpec) validate(appRoot string) error {
	pagesFromDisk := appRoot != ""
	if !nameRe.MatchString(s.Name) {
		return fmt.Errorf("invalid app name %q (must match %s)", s.Name, nameRe.String())
	}
	if strings.TrimSpace(s.Title) == "" {
		return fmt.Errorf("title is required")
	}
	if strings.TrimSpace(s.Summary) == "" {
		return fmt.Errorf("summary is required")
	}
	if err := ValidateIcon(appRoot, s.Icon); err != nil {
		return err
	}
	if err := ValidateAppColor(s.Color); err != nil {
		return err
	}
	if err := ValidateCategories(s.Categories); err != nil {
		return err
	}
	models := map[string]struct{}{}
	for _, m := range s.Models {
		if !nameRe.MatchString(m.Name) {
			return fmt.Errorf("invalid model name %q", m.Name)
		}
		if _, ok := models[m.Name]; ok {
			return fmt.Errorf("duplicate model name %q", m.Name)
		}
		models[m.Name] = struct{}{}
		if err := m.ValidateContext(); err != nil {
			return err
		}
		fieldSet := map[string]struct{}{}
		fieldSpecs := map[string]FieldSpec{}
		for _, f := range m.Fields {
			fieldSet[f.Name] = struct{}{}
			fieldSpecs[f.Name] = f
			if !fieldNameRe.MatchString(f.Name) {
				return fmt.Errorf("model %q has invalid field %q", m.Name, f.Name)
			}
			canon := f.CanonicalType()
			if _, ok := fieldTypeAliases[canon]; !ok && canon != TypeEnum {
				return fmt.Errorf("model %q field %q has unsupported type %q", m.Name, f.Name, f.Type)
			}
			if canon == TypeCode && f.Computed() {
				return fmt.Errorf("model %q field %q (code) cannot be computed", m.Name, f.Name)
			}
			if canon == TypeEnum && len(f.Values) == 0 {
				return fmt.Errorf("model %q field %q (enum) requires values:", m.Name, f.Name)
			}
			if f.IsRelation() {
				if strings.TrimSpace(f.Relation) == "" {
					return fmt.Errorf("model %q field %q (%s) requires relation:", m.Name, f.Name, canon)
				}
				if _, ok := ParseRelation(f.Relation); !ok {
					return fmt.Errorf("model %q field %q has invalid relation %q (use model or app.model)", m.Name, f.Name, f.Relation)
				}
				if canon == TypeOne2Many && strings.TrimSpace(f.Inverse) == "" {
					return fmt.Errorf("model %q field %q (one2many) requires inverse:", m.Name, f.Name)
				}
			}
			if len(f.Values) > 0 {
				seen := map[string]struct{}{}
				for _, v := range f.Values {
					if strings.TrimSpace(v) == "" {
						return fmt.Errorf("model %q field %q has empty enum value", m.Name, f.Name)
					}
					if _, ok := seen[v]; ok {
						return fmt.Errorf("model %q field %q has duplicate enum value %q", m.Name, f.Name, v)
					}
					seen[v] = struct{}{}
				}
				if f.Default != nil {
					def := fmt.Sprint(f.Default)
					if _, ok := seen[def]; !ok {
						return fmt.Errorf("model %q field %q default %q is not in values", m.Name, f.Name, def)
					}
				}
			}
			if f.Readonly && f.Required && f.Default == nil && !f.Computed() {
				return fmt.Errorf("model %q field %q is readonly+required but has no default", m.Name, f.Name)
			}
			if err := validateFieldStorage(m.Name, f); err != nil {
				return err
			}
		}
		if err := validateModelLifecycle(m); err != nil {
			return err
		}
		if err := validateComputes(s, m, fieldSpecs); err != nil {
			return err
		}
		if err := validateFilterPresets(m.Name, m.Filters, fieldSet); err != nil {
			return err
		}
		if err := validateChartPresets(m.Name, m.Charts, fieldSet); err != nil {
			return err
		}
		if err := validateIndexes(m.Name, m.Indexes, fieldSpecs); err != nil {
			return err
		}
	}
	if err := validateInverses(s); err != nil {
		return err
	}
	viewModelSpecs := map[string]ModelSpec{}
	for _, m := range s.Models {
		viewModelSpecs[m.Name] = m
	}
	if err := validateViews(s.Views, viewModelSpecs, appRoot); err != nil {
		return err
	}
	modelSpecs := map[string]ModelSpec{}
	for _, m := range s.Models {
		modelSpecs[m.Name] = m
	}
	if err := validateQueriesCommands(s, models, modelSpecs); err != nil {
		return err
	}
	if err := validateLifecycleCommands(s, modelSpecs); err != nil {
		return err
	}
	if err := validateJobs(s); err != nil {
		return err
	}
	if err := validateWorkflows(s); err != nil {
		return err
	}
	for _, l := range s.Locales {
		if l.ID == "" {
			return fmt.Errorf("locale id is required")
		}
		if l.Dir != "" && l.Dir != "ltr" && l.Dir != "rtl" {
			return fmt.Errorf("locale %q has invalid dir %q", l.ID, l.Dir)
		}
	}
	if err := validateMenus(s.Menus, viewNames(s.Views), pageViewNames(s.Views), models, map[string]struct{}{}, pagesFromDisk); err != nil {
		return err
	}
	if err := validateCapabilityNames("provides", s.Provides); err != nil {
		return err
	}
	if err := validateCapabilityNames("uses", s.Uses); err != nil {
		return err
	}
	if err := validateExtends(s.Extends); err != nil {
		return err
	}
	if err := validateExports(s.Exports); err != nil {
		return err
	}
	if err := s.Security.validate(); err != nil {
		return err
	}
	if err := s.Keymap.validate(s.Name); err != nil {
		return err
	}
	return nil
}

func validateQueriesCommands(s AppSpec, models map[string]struct{}, modelSpecs map[string]ModelSpec) error {
	seen := map[string]struct{}{}
	checkName := func(kind, name string) error {
		name = strings.TrimSpace(name)
		if name == "" {
			return fmt.Errorf("%s: name is required", kind)
		}
		if !fieldNameRe.MatchString(name) {
			return fmt.Errorf("%s %q: invalid name", kind, name)
		}
		key := strings.ToLower(name)
		if _, ok := seen[key]; ok {
			return fmt.Errorf("duplicate query/command name %q", name)
		}
		seen[key] = struct{}{}
		return nil
	}
	for _, q := range s.Queries {
		if err := checkName("query", q.Name); err != nil {
			return err
		}
		shorthands := 0
		if strings.TrimSpace(q.List) != "" {
			shorthands++
			if _, ok := models[q.List]; !ok {
				return fmt.Errorf("query %q list: unknown model %q", q.Name, q.List)
			}
		}
		if strings.TrimSpace(q.Get) != "" {
			shorthands++
			if _, ok := models[q.Get]; !ok {
				return fmt.Errorf("query %q get: unknown model %q", q.Name, q.Get)
			}
		}
		if shorthands > 1 {
			return fmt.Errorf("query %q: set only one of list/get", q.Name)
		}
		for _, f := range q.Args {
			if !fieldNameRe.MatchString(f.Name) {
				return fmt.Errorf("query %q has invalid arg %q", q.Name, f.Name)
			}
		}
	}
	for _, c := range s.Commands {
		if err := checkName("command", c.Name); err != nil {
			return err
		}
		shorthands := 0
		if strings.TrimSpace(c.Create) != "" {
			shorthands++
			if _, ok := models[c.Create]; !ok {
				return fmt.Errorf("command %q create: unknown model %q", c.Name, c.Create)
			}
		}
		if strings.TrimSpace(c.Update) != "" {
			shorthands++
			if _, ok := models[c.Update]; !ok {
				return fmt.Errorf("command %q update: unknown model %q", c.Name, c.Update)
			}
		}
		if strings.TrimSpace(c.Delete) != "" {
			shorthands++
			if _, ok := models[c.Delete]; !ok {
				return fmt.Errorf("command %q delete: unknown model %q", c.Name, c.Delete)
			}
		}
		if shorthands > 1 {
			return fmt.Errorf("command %q: set only one of create/update/delete", c.Name)
		}
		for _, f := range c.Args {
			if !fieldNameRe.MatchString(f.Name) {
				return fmt.Errorf("command %q has invalid arg %q", c.Name, f.Name)
			}
		}
		if err := validateCommandCriteria(c.Name, c.Criteria); err != nil {
			return err
		}
		if patchModel, ok := c.PatchModel(models); ok {
			if err := validateCommandPatchArgs(c, modelSpecs[patchModel]); err != nil {
				return err
			}
		}
	}
	return nil
}

func validateMenus(items []MenuSpec, views, pages, models, seen map[string]struct{}, requirePages bool) error {
	for _, m := range items {
		if !nameRe.MatchString(m.ID) {
			return fmt.Errorf("menu %q has invalid id (must match %s)", m.ID, nameRe.String())
		}
		if _, ok := seen[m.ID]; ok {
			return fmt.Errorf("duplicate menu id %q", m.ID)
		}
		seen[m.ID] = struct{}{}
		if strings.TrimSpace(m.Label) == "" && strings.TrimSpace(m.LabelKey) == "" {
			return fmt.Errorf("menu %q requires label or labelKey", m.ID)
		}
		if m.View != "" {
			if _, ok := views[m.View]; !ok {
				return fmt.Errorf("menu %q references unknown view %q", m.ID, m.View)
			}
			if requirePages {
				if _, ok := pages[m.View]; ok {
					// path / discovered page — file already validated when loading
				} else if _, ok := views[m.View]; !ok {
					return fmt.Errorf("menu %q references unknown page %q (expected views/%s%s)", m.ID, m.View, m.View, PageSuffix)
				}
			}
		}
		if m.Model != "" {
			if !nameRe.MatchString(m.Model) {
				return fmt.Errorf("menu %q has invalid model %q", m.ID, m.Model)
			}
			if _, ok := models[m.Model]; !ok {
				return fmt.Errorf("menu %q references unknown model %q", m.ID, m.Model)
			}
		}
		targets := 0
		if m.View != "" {
			targets++
		}
		if m.Model != "" {
			targets++
		}
		if targets > 1 {
			return fmt.Errorf("menu %q must set only one of view or model", m.ID)
		}
		if targets == 0 && len(m.Children) == 0 && !m.Placeholder {
			return fmt.Errorf("menu %q must set view, model, children, or placeholder", m.ID)
		}
		if m.Placeholder && (targets > 0 || len(m.Children) > 0) {
			return fmt.Errorf("placeholder menu %q must not set view, model, or children", m.ID)
		}
		if err := validateMenus(m.Children, views, pages, models, seen, requirePages); err != nil {
			return err
		}
	}
	return nil
}

// ApplyDefaults fills schema, resource, and field defaults when omitted.
func (s *AppSpec) ApplyDefaults() {
	if s.Schema == "" {
		s.Schema = s.Name
	}
	if s.Resource == "" {
		s.Resource = s.Name
	}
	// if s.Nav.LabelKey == "" && s.Nav.Label == "" {
	// 	s.Nav.LabelKey = "nav." + s.Name
	// }
	// if s.Nav.Label == "" && s.Nav.LabelKey == "nav."+s.Name {
	// 	s.Nav.Label = s.Title
	// }
	// if s.Nav.Route == "" {
	// 	s.Nav.Route = s.Name
	// }
	for i := range s.Models {
		m := &s.Models[i]
		m.applyContextDefaults()
		for j := range m.Fields {
			f := &m.Fields[j]
			if f.Type == "" {
				if len(f.Values) > 0 {
					f.Type = TypeEnum
				} else if strings.TrimSpace(f.Relation) != "" {
					f.Type = TypeMany2One
				} else {
					f.Type = TypeString
				}
			} else {
				f.Type = CanonicalFieldType(f.Type)
			}
			if f.Type == TypeEnum && f.Default == nil && len(f.Values) > 0 && !f.Required {
				f.Default = f.Values[0]
			}
			if strings.TrimSpace(f.OnDelete) != "" {
				f.OnDelete = canonicalOnDelete(f.OnDelete)
			}
			f.Compute = strings.TrimSpace(f.Compute)
			f.Related = strings.TrimSpace(f.Related)
			if f.Computed() && f.Store == nil {
				stored := true
				f.Store = &stored
			}
			if len(f.Depends) == 0 {
				f.Depends = inferDepends(*f)
			}
		}
		m.fillIndexes()
	}
	for i := range s.Queries {
		for j := range s.Queries[i].Args {
			f := &s.Queries[i].Args[j]
			if f.Type == "" {
				f.Type = TypeString
			} else {
				f.Type = CanonicalFieldType(f.Type)
			}
		}
	}
	for i := range s.Commands {
		for j := range s.Commands[i].Args {
			f := &s.Commands[i].Args[j]
			if f.Type == "" {
				f.Type = TypeString
			} else {
				f.Type = CanonicalFieldType(f.Type)
			}
		}
	}
}

func pascal(s string) string {
	parts := strings.Split(s, "_")
	for i, p := range parts {
		if p == "" {
			continue
		}
		parts[i] = strings.ToUpper(p[:1]) + p[1:]
	}
	return strings.Join(parts, "")
}
