package views

type Kind string

const (
	ListView      Kind = "list"
	FormView      Kind = "form"
	KanbanView    Kind = "kanban"
	MapView       Kind = "map"
	OverviewView  Kind = "overview"
	ScreenView    Kind = "screen"
	RelationsView Kind = "relations"
	HistoryView   Kind = "history"
	TasksView     Kind = "tasks"
	DutiesView    Kind = "duties"
)

type Column struct {
	Key                string
	Label              string
	Width              string
	MinWidth           string
	MaxWidth           string
	Align              string
	Hidden             bool
	VisibleWhen        string
	Widget             string
	Autocomplete       bool
	CandidateMode      string
	AutoCompleteFields []string
	Span               int
	Order              int
	Group              string
}

type Field struct {
	Key                string
	Label              string
	Type               string
	Required           bool
	Readonly           bool
	Relation           string
	Inverse            string
	Values             []string
	Default            string
	EditableIn         []string
	Span               int
	Widget             string
	Autocomplete       bool
	CandidateMode      string
	AutoCompleteFields []string
	Group              string
	Order              int
	Width              string
	Align              string
	Hidden             bool
	// Validate carries declarative field constraints (from model validate:).
	Validate *FieldValidate
}

// FieldValidate mirrors appspec.ValidateSpec for client-side form validation.
type FieldValidate struct {
	MinLength int
	MaxLength int
	Pattern   string
	Min       *int
	Max       *int
}

// ViewGroup is one form section from a spec screen.
// FormItem is one node in a spec form group layout (field, line break, or wrapper box).
type FormItem struct {
	Kind          string // field | html | box | row | col | group | notebook | tab | component
	FieldKey      string
	Label         string
	LabelKey      string
	FullWidth     bool
	HTML          string
	Tag           string
	Class         string
	Span          int
	SpanTrack     string
	Order         int
	Columns       int
	Children      []FormItem
	Component     string // pageComponent id on the owning page
	Use           string // app.componentId (authoring)
	ComponentApp  string // app that owns the catalog view
	ComponentView string // catalog view name e.g. CatalogList.list
	ParentLink    string // child many2one field filtered to parent record id
}

type ViewGroup struct {
	ID       string
	Label    string
	LabelKey string
	Columns  int
	Order    int
	Layout   string // col = flex column tree; "" = grid
	Items    []FormItem
}

type FilterPreset struct {
	ID       string
	Label    string
	LabelKey string
	Domain   string
	Q        string
	SearchIn []string
	GroupBy  []string
}

// ChartPreset is a named chart config from app.yaml models[].charts.
type ChartPreset struct {
	ID          string
	Label       string
	LabelKey    string
	Type        string
	Types       []string
	XField      string
	YField      string
	SeriesField string
	Measure     string
}

// Calendar binds a collection calendar view to date/title fields.
type Calendar struct {
	StartField    string
	EndField      string
	TitleField    string
	AllDayField   string
	SubtitleField string
	ColorField    string
}

// Map is a kind: map component configuration (center, zoom, tile source, layers).
type Map struct {
	Center      []float64
	Zoom        int
	Height      string
	TileURL     string
	Attribution string
	Layers      []MapLayer
}

// Overview is a kind: overview component configuration.
// Kind selects the widget: stats, chart, recent, or map.
type Overview struct {
	Kind        string
	Model       string
	Query       string
	ChartID     string
	XField      string
	YField      string
	SeriesField string
	Measure     string
	Type        string
	Types       []string
	Height      string
	Limit       int
	Items       []OverviewStat
	Map         *Map
}

// OverviewStat is one statistic card in a stats overview widget.
type OverviewStat struct {
	ID        string
	Label     string
	LabelKey  string
	Hint      string
	HintKey   string
	Model     string
	Query     string
	Domain    string
	View      string
	Href      string
	Aggregate string
	Field     string
}

// MapLayer binds map markers to one model and coordinate fields.
type MapLayer struct {
	ID          string
	Label       string
	LabelKey    string
	Model       string
	Query       string
	LatField    string
	LonField    string
	LabelField  string
	TitleField  string
	PopupFields []string
	Color       string
	Shape       string
	Visible     bool
	Domain      string
}

// ViewAction is a command button on a list row or form action bar.
// RelationGroup is one expandable branch on a relations panel.
type RelationGroup struct {
	ID          string
	Label       string
	LabelKey    string
	Field       string
	Kind        string // one2many | many2one | many2many | query | scalar
	TargetApp   string
	TargetModel string
	ListQuery   string
	GetQuery    string
	Domain      string
	ParentLink  string
	LabelField  string
	ItemForm    string
	ItemList    string
	ItemOpen    string
	OpenMode    string
	Depth       int // hierarchy levels shown (1 = direct records only)
	DefaultOpen bool
}

type ViewAction struct {
	ID       string
	Label    string
	LabelKey string
	Command  string
	Resource string
	Args     map[string]any
	Domain   string
	Variant  string
}

type View struct {
	Name          string
	Model         string
	Kind          Kind
	Label         string
	LabelKey      string
	Columns       []Column
	Fields        []Field
	FilterPresets []FilterPreset
	ChartPresets  []ChartPreset
	ListQuery     string
	GetQuery      string
	CreateCommand string
	UpdateCommand string
	DeleteCommand string
	DefaultView   string
	Views         []string
	GroupBy       []string
	// ItemClick is row/card behavior: openForm (default) or none.
	ItemClick string
	// ItemForm is a sibling component id or catalog form view name when opening a form.
	ItemForm string
	// ItemOpen is how openForm presents: auto | inline | dialog | navigate.
	ItemOpen       string
	Actions        []ViewAction
	LifecycleField string // model enum field driving lifecycle state, if any
	ParentLink     string // embedded collection: filter rows by parent record id
	LinesAddRow    string // embedded lines: add-row row position start | end
	RelationGroups []RelationGroup
	Groups         []ViewGroup
	Map            *Map
	Calendar       *Calendar
	Overview       *Overview
	// Layout is the nested region tree for a screen view.
	Layout *LayoutNode
	// Components are ids of child layouts ("{screen}.{id}") on a screen view.
	Components []string
}

// LayoutNode is one region: a component, or a row/column of nested regions.
type LayoutNode struct {
	Direction string
	Component string
	Size      string
	Span      int
	Resizable bool
	Items     []LayoutNode
}
