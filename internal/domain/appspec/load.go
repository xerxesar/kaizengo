package appspec

import (
	"fmt"
	"io/fs"
	"os"
	"path/filepath"
	"sort"
	"strings"

	"gopkg.in/yaml.v3"
)

// PageSuffix marks a React page under views/ as a menu-mountable page.
const PageSuffix = ".page.tsx"

type fileSpec struct {
	Name           string              `yaml:"name"`
	Title          string              `yaml:"title"`
	Summary        string              `yaml:"summary"`
	Icon           string              `yaml:"icon"`
	Color          string              `yaml:"color"`
	Categories     []string            `yaml:"categories"`
	Depends        []string            `yaml:"depends"`
	Provides       []string            `yaml:"provides"`
	Uses           []string            `yaml:"uses"`
	Extensions     *bool               `yaml:"extensions"`
	Schema         string              `yaml:"schema"`
	Resource       string              `yaml:"resource"`
	SPA            *bool               `yaml:"spa"`
	I18n           *bool               `yaml:"i18n"`
	AutoInstall    *bool               `yaml:"autoInstall"`
	Nav            NavSpec             `yaml:"nav"`
	Menus          []MenuSpec          `yaml:"menus"`
	Models         yaml.Node           `yaml:"models"`
	Queries        []fileCQRS          `yaml:"queries"`
	Commands       []fileCQRS          `yaml:"commands"`
	Jobs           []JobSpec           `yaml:"jobs"`
	Workflows      []WorkflowSpec      `yaml:"workflows"`
	Pages          []PageSpec          `yaml:"pages"`
	PageComponents []PageComponentSpec `yaml:"pageComponents"`
	Views          []ViewSpec          `yaml:"views"` // legacy; normalized into pages on load
	Locales        []fileLocale        `yaml:"locales"`
	Extends        []ExtendSpec        `yaml:"extends"`
	Exports        ExportSpec          `yaml:"exports"`
	Security       yaml.Node           `yaml:"security"` // list of relative security YAML paths, or an inline mapping
	Keymap         yaml.Node           `yaml:"keymap"`   // file list, or an inline mapping (dynamic domain documents)
	AI             AISpec              `yaml:"ai"`
}

type fileModel struct {
	Name     string             `yaml:"name"`
	Internal bool               `yaml:"internal"`
	Virtual  bool               `yaml:"virtual"`
	History  *bool              `yaml:"history,omitempty"`
	Fields   []FieldSpec        `yaml:"fields"`
	Search   *SearchSpec        `yaml:"search"`
	Filters  []FilterPresetSpec `yaml:"filters"`
	Charts   []ChartPresetSpec  `yaml:"charts"`
	Indexes  []IndexSpec        `yaml:"indexes"`
	Context  ContextSpec        `yaml:"context,omitempty"`
}

type fileCQRS struct {
	Name     string           `yaml:"name"`
	List     string           `yaml:"list"`
	Get      string           `yaml:"get"`
	Create   string           `yaml:"create"`
	Update   string           `yaml:"update"`
	Delete   string           `yaml:"delete"`
	Args     []FieldSpec      `yaml:"args"`
	Returns  string           `yaml:"returns"`
	Criteria WorkflowCriteria `yaml:"criteria,omitempty"`
}

type fileLocale struct {
	ID       string            `yaml:"id"`
	Name     string            `yaml:"name"`
	Dir      string            `yaml:"dir"`
	Messages map[string]string `yaml:"messages"`
}

// LoadFile reads and validates an app.yaml spec from disk, resolving
// relative model includes against the file's directory and discovering
// views/*.page.tsx pages.
func LoadFile(path string) (AppSpec, error) {
	abs, err := filepath.Abs(path)
	if err != nil {
		return AppSpec{}, err
	}
	b, err := os.ReadFile(abs)
	if err != nil {
		return AppSpec{}, err
	}
	return parse(b, filepath.Dir(abs), abs)
}

func isMainAppYAML(source string) bool {
	if source == "" {
		return false
	}
	switch strings.ToLower(filepath.Base(source)) {
	case "app.yaml", "app.yml":
		return true
	default:
		return false
	}
}

// mergeAppFragmentFiles stacks app-*.yaml in the app directory onto base (sorted by path).
func mergeAppFragmentFiles(base AppSpec, appRoot string) (AppSpec, error) {
	var paths []string
	for _, pattern := range []string{"app-*.yaml", "app-*.yml"} {
		matches, err := filepath.Glob(filepath.Join(appRoot, pattern))
		if err != nil {
			return AppSpec{}, fmt.Errorf("app fragments: %w", err)
		}
		paths = append(paths, matches...)
	}
	sort.Strings(paths)
	spec := base
	for _, path := range paths {
		b, err := os.ReadFile(path)
		if err != nil {
			return AppSpec{}, fmt.Errorf("app fragment %s: %w", displayPath(appRoot, path), err)
		}
		layer, err := parseAppFragment(b, spec.Name)
		if err != nil {
			return AppSpec{}, fmt.Errorf("app fragment %s: %w", displayPath(appRoot, path), err)
		}
		spec, err = Merge(spec, layer)
		if err != nil {
			return AppSpec{}, fmt.Errorf("app fragment %s: %w", displayPath(appRoot, path), err)
		}
	}
	return spec, nil
}

// LoadApp reads apps/<name>/app.yaml from the repo root.
func LoadApp(appName string) (AppSpec, error) {
	return LoadFile(filepath.Join("apps", appName, "app.yaml"))
}

// ListNames returns directory names under apps/ that contain app.yaml.
func ListNames() ([]string, error) {
	return ListNamesAt("apps")
}

// ListNamesAt returns app directory names under root that contain app.yaml.
func ListNamesAt(root string) ([]string, error) {
	entries, err := os.ReadDir(root)
	if err != nil {
		return nil, err
	}
	var names []string
	for _, e := range entries {
		if !e.IsDir() {
			continue
		}
		if _, err := os.Stat(filepath.Join(root, e.Name(), "app.yaml")); err != nil {
			continue
		}
		names = append(names, e.Name())
	}
	sort.Strings(names)
	return names, nil
}

// Parse decodes YAML bytes into a validated AppSpec.
// Model includes (string paths) require LoadFile.
func Parse(b []byte) (AppSpec, error) {
	return parse(b, "", "")
}

// DecodeDocument unmarshals a domain YAML document without validation.
// Use when replacing a whole section (e.g. workflows) before Validate on the merged result.
func DecodeDocument(b []byte) (AppSpec, error) {
	return decode(b, "", "")
}

func parse(b []byte, appRoot, source string) (AppSpec, error) {
	spec, err := decode(b, appRoot, source)
	if err != nil {
		return AppSpec{}, err
	}
	if appRoot != "" && isMainAppYAML(source) {
		spec, err = mergeAppFragmentFiles(spec, appRoot)
		if err != nil {
			return AppSpec{}, err
		}
	}
	spec, err = NormalizeAuthoring(spec)
	if err != nil {
		return AppSpec{}, err
	}
	if err := spec.validate(appRoot); err != nil {
		return AppSpec{}, err
	}
	return spec, nil
}

// parseAppFragment decodes app-*.yaml overlay bytes. name: is optional; when set
// it must match the app from app.yaml.
func parseAppFragment(b []byte, appName string) (AppSpec, error) {
	spec, err := decode(b, "", "")
	if err != nil {
		return AppSpec{}, err
	}
	if strings.TrimSpace(spec.Name) == "" {
		spec.Name = appName
	} else if spec.Name != appName {
		return AppSpec{}, fmt.Errorf("name %q does not match app %q", spec.Name, appName)
	}
	return spec, nil
}

// ParseLayer decodes a domain layer: an app.yaml document that may only add to
// a lower layer, so app-level checks (title, model references) are skipped.
// Merge the result onto its base and Validate the merged spec.
func ParseLayer(b []byte) (AppSpec, error) {
	spec, err := decode(b, "", "")
	if err != nil {
		return AppSpec{}, err
	}
	if !nameRe.MatchString(spec.Name) {
		return AppSpec{}, fmt.Errorf("invalid app name %q (must match %s)", spec.Name, nameRe.String())
	}
	return spec, nil
}

func decode(b []byte, appRoot, source string) (AppSpec, error) {
	var raw fileSpec
	if err := yaml.Unmarshal(b, &raw); err != nil {
		return AppSpec{}, fmt.Errorf("parse app spec: %w", err)
	}
	spec := AppSpec{
		Name:       raw.Name,
		Title:      raw.Title,
		Summary:    raw.Summary,
		Icon:       raw.Icon,
		Color:      NormalizeAppColor(raw.Color),
		Categories: NormalizeCategories(raw.Categories),
		Depends:    raw.Depends,
		Provides:   raw.Provides,
		Uses:       raw.Uses,
		Schema:     raw.Schema,
		Resource:   raw.Resource,
		EnableAuth: true,
		Nav:        raw.Nav,
		Menus:      raw.Menus,
	}
	if raw.Extensions != nil {
		spec.EnableExtensions = *raw.Extensions
	}
	spec.EnableSPA = true
	if raw.SPA != nil {
		spec.EnableSPA = *raw.SPA
	}
	// i18n only when the app declares locales (or sets i18n: explicitly).
	spec.EnableI18n = len(raw.Locales) > 0
	if raw.I18n != nil {
		spec.EnableI18n = *raw.I18n
	}
	if raw.AutoInstall != nil {
		spec.AutoInstall = *raw.AutoInstall
	}

	seen := map[string]struct{}{}
	if source != "" {
		seen[filepath.Clean(source)] = struct{}{}
	}
	models, err := resolveModels(&raw.Models, appRoot, source, seen)
	if err != nil {
		return AppSpec{}, err
	}
	for _, m := range models {
		spec.Models = append(spec.Models, ModelSpec{
			Name:     m.Name,
			Internal: m.Internal,
			Virtual:  m.Virtual,
			History:  m.History,
			Fields:   m.Fields,
			Search:   m.Search,
			Filters:  m.Filters,
			Charts:   m.Charts,
			Indexes:  m.Indexes,
			Context:  m.Context,
		})
	}
	for _, q := range raw.Queries {
		spec.Queries = append(spec.Queries, QuerySpec{
			Name: q.Name, List: q.List, Get: q.Get, Args: q.Args, Returns: q.Returns,
		})
	}
	for _, c := range raw.Commands {
		spec.Commands = append(spec.Commands, CommandSpec{
			Name: c.Name, Create: c.Create, Update: c.Update, Delete: c.Delete,
			Args: c.Args, Returns: c.Returns, Criteria: c.Criteria,
		})
	}
	spec.Jobs = append([]JobSpec(nil), raw.Jobs...)
	spec.Workflows = append([]WorkflowSpec(nil), raw.Workflows...)
	spec.PageComponents = append([]PageComponentSpec(nil), raw.PageComponents...)
	if len(raw.Views) > 0 && len(raw.Pages) > 0 {
		return AppSpec{}, fmt.Errorf("use pages or views, not both")
	}
	legacyViews := normalizeLegacyViews(raw.Views)
	if err := ingestLegacyViews(legacyViews, &spec.PageComponents); err != nil {
		return AppSpec{}, err
	}
	legacyPages := make([]PageSpec, 0, len(legacyViews))
	for _, v := range legacyViews {
		p, _, err := legacyViewToPage(v)
		if err != nil {
			return AppSpec{}, err
		}
		legacyPages = append(legacyPages, p)
	}
	authorPages := append([]PageSpec(nil), raw.Pages...)
	authorPages = append(authorPages, legacyPages...)
	var discovered []PageSpec
	if appRoot != "" {
		var err error
		discovered, err = discoverPageSpecs(appRoot)
		if err != nil {
			return AppSpec{}, err
		}
	}
	mergedPages, err := mergePages(appRoot, authorPages, nil, discovered)
	if err != nil {
		return AppSpec{}, err
	}
	spec.Pages = mergedPages
	if views, err := materializeViews(spec.Pages, spec.PageComponents); err != nil {
		// Fragments may declare pages and pageComponents in separate app-*.yaml files.
		spec.Views = nil
	} else {
		spec.Views = views
	}
	for _, l := range raw.Locales {
		spec.Locales = append(spec.Locales, LocaleSpec{
			ID: l.ID, Name: l.Name, Dir: l.Dir, Messages: l.Messages,
		})
	}
	spec.Extends = raw.Extends
	spec.Exports = raw.Exports
	sec, err := resolveSecurity(&raw.Security, appRoot, source)
	if err != nil {
		return AppSpec{}, err
	}
	spec.Security = sec
	km, err := resolveKeymap(&raw.Keymap, appRoot, source)
	if err != nil {
		return AppSpec{}, err
	}
	spec.Keymap = km
	spec.AI = raw.AI
	spec.ApplyDefaults()
	return spec, nil
}

// resolveKeymap accepts keymap: as a list of include paths or an inline mapping.
func resolveKeymap(node *yaml.Node, appRoot, source string) (KeymapSpec, error) {
	if node == nil || node.Kind == 0 || isNullNode(node) {
		return KeymapSpec{}, nil
	}
	switch node.Kind {
	case yaml.SequenceNode:
		var refs []string
		if err := node.Decode(&refs); err != nil {
			return KeymapSpec{}, fmt.Errorf("keymap: %w", err)
		}
		if len(refs) == 0 {
			return KeymapSpec{}, nil
		}
		return loadKeymapFiles(refs, appRoot, source)
	case yaml.MappingNode:
		var frag fileKeymap
		if err := node.Decode(&frag); err != nil {
			return KeymapSpec{}, fmt.Errorf("keymap: %w", err)
		}
		var merged KeymapSpec
		mergeKeymap(&merged, frag)
		return merged, nil
	default:
		return KeymapSpec{}, fmt.Errorf("keymap: expected a list of files or an inline mapping")
	}
}

func loadKeymapFiles(refs []string, appRoot, source string) (KeymapSpec, error) {
	if appRoot == "" || source == "" {
		return KeymapSpec{}, fmt.Errorf("keymap: includes require loading from a file")
	}
	var merged KeymapSpec
	seen := map[string]struct{}{}
	for i, ref := range refs {
		loc := fmt.Sprintf("keymap[%d]", i)
		ref = strings.TrimSpace(ref)
		if ref == "" {
			return KeymapSpec{}, fmt.Errorf("%s: empty path", loc)
		}
		abs, err := resolveSecurityPath(ref, source, appRoot)
		if err != nil {
			return KeymapSpec{}, fmt.Errorf("%s: %w", loc, err)
		}
		if _, ok := seen[abs]; ok {
			return KeymapSpec{}, fmt.Errorf("%s: duplicate include of %s", loc, displayPath(appRoot, abs))
		}
		seen[abs] = struct{}{}
		b, err := os.ReadFile(abs)
		if err != nil {
			return KeymapSpec{}, fmt.Errorf("%s: %w", loc, err)
		}
		var frag fileKeymap
		if err := yaml.Unmarshal(b, &frag); err != nil {
			return KeymapSpec{}, fmt.Errorf("%s: parse %s: %w", loc, displayPath(appRoot, abs), err)
		}
		mergeKeymap(&merged, frag)
	}
	return merged, nil
}

// resolveSecurity accepts security: as a list of include paths (file specs) or
// as an inline mapping (dynamic domain documents have no files).
func resolveSecurity(node *yaml.Node, appRoot, source string) (SecuritySpec, error) {
	if node == nil || node.Kind == 0 || isNullNode(node) {
		return SecuritySpec{}, nil
	}
	switch node.Kind {
	case yaml.SequenceNode:
		var refs []string
		if err := node.Decode(&refs); err != nil {
			return SecuritySpec{}, fmt.Errorf("security: %w", err)
		}
		if len(refs) == 0 {
			return SecuritySpec{}, nil
		}
		return loadSecurityFiles(refs, appRoot, source)
	case yaml.MappingNode:
		var frag fileSecurity
		if err := node.Decode(&frag); err != nil {
			return SecuritySpec{}, fmt.Errorf("security: %w", err)
		}
		var merged SecuritySpec
		mergeSecurity(&merged, frag)
		return merged, nil
	default:
		return SecuritySpec{}, fmt.Errorf("security: expected a list of files or an inline mapping")
	}
}

func loadSecurityFiles(refs []string, appRoot, source string) (SecuritySpec, error) {
	if appRoot == "" || source == "" {
		return SecuritySpec{}, fmt.Errorf("security: includes require loading from a file")
	}
	var merged SecuritySpec
	seen := map[string]struct{}{}
	for i, ref := range refs {
		loc := fmt.Sprintf("security[%d]", i)
		ref = strings.TrimSpace(ref)
		if ref == "" {
			return SecuritySpec{}, fmt.Errorf("%s: empty path", loc)
		}
		abs, err := resolveSecurityPath(ref, source, appRoot)
		if err != nil {
			return SecuritySpec{}, fmt.Errorf("%s: %w", loc, err)
		}
		if _, ok := seen[abs]; ok {
			return SecuritySpec{}, fmt.Errorf("%s: duplicate include of %s", loc, displayPath(appRoot, abs))
		}
		seen[abs] = struct{}{}
		b, err := os.ReadFile(abs)
		if err != nil {
			return SecuritySpec{}, fmt.Errorf("%s: %w", loc, err)
		}
		var frag fileSecurity
		if err := yaml.Unmarshal(b, &frag); err != nil {
			return SecuritySpec{}, fmt.Errorf("%s: parse %s: %w", loc, displayPath(appRoot, abs), err)
		}
		mergeSecurity(&merged, frag)
	}
	return merged, nil
}

func resolveSecurityPath(ref, fromFile, appRoot string) (string, error) {
	ref = strings.TrimSpace(ref)
	if filepath.IsAbs(ref) {
		return "", fmt.Errorf("path must be relative: %s", ref)
	}
	abs := filepath.Clean(filepath.Join(filepath.Dir(fromFile), ref))
	if err := withinApp(appRoot, abs, ref); err != nil {
		return "", err
	}
	if !isSpecPath(abs) {
		return "", fmt.Errorf("path must be a .yaml file: %s", ref)
	}
	if _, err := os.Stat(abs); err != nil {
		return "", fmt.Errorf("include %q: %w", ref, err)
	}
	return abs, nil
}

func resolveModels(node *yaml.Node, appRoot, source string, seen map[string]struct{}) ([]fileModel, error) {
	if node == nil || node.Kind == 0 || isNullNode(node) {
		return nil, nil
	}
	if node.Kind != yaml.SequenceNode {
		return nil, fmt.Errorf("models: expected a list")
	}
	var models []fileModel
	for i, item := range node.Content {
		loc := fmt.Sprintf("models[%d]", i)
		ms, err := resolveModelItem(item, loc, appRoot, source, seen)
		if err != nil {
			return nil, err
		}
		models = append(models, ms...)
	}
	return models, nil
}

func resolveModelItem(node *yaml.Node, loc, appRoot, source string, seen map[string]struct{}) ([]fileModel, error) {
	if node == nil || isNullNode(node) {
		return nil, fmt.Errorf("%s: empty entry", loc)
	}
	if node.Kind == yaml.ScalarNode {
		ref := strings.TrimSpace(node.Value)
		if ref == "" {
			return nil, fmt.Errorf("%s: empty include path", loc)
		}
		return loadModelInclude(ref, loc, appRoot, source, seen)
	}
	if node.Kind != yaml.MappingNode {
		return nil, fmt.Errorf("%s: expected a model object or a spec path", loc)
	}
	var m fileModel
	if err := node.Decode(&m); err != nil {
		return nil, fmt.Errorf("%s: %w", loc, err)
	}
	if strings.TrimSpace(m.Name) == "" {
		return nil, fmt.Errorf("%s: model name is required", loc)
	}
	return []fileModel{m}, nil
}

func loadModelInclude(ref, loc, appRoot, source string, seen map[string]struct{}) ([]fileModel, error) {
	if appRoot == "" || source == "" {
		return nil, fmt.Errorf("%s: spec includes require loading from a file (got %q)", loc, ref)
	}
	abs, err := resolveIncludePath(ref, source, appRoot)
	if err != nil {
		return nil, fmt.Errorf("%s: %w", loc, err)
	}
	if _, ok := seen[abs]; ok {
		return nil, fmt.Errorf("%s: cyclic include of %s", loc, displayPath(appRoot, abs))
	}
	seen[abs] = struct{}{}

	b, err := os.ReadFile(abs)
	if err != nil {
		return nil, fmt.Errorf("%s: %w", loc, err)
	}
	var doc yaml.Node
	if err := yaml.Unmarshal(b, &doc); err != nil {
		return nil, fmt.Errorf("%s: parse %s: %w", loc, displayPath(appRoot, abs), err)
	}
	root := docRoot(&doc)
	if root == nil {
		return nil, nil
	}
	models, err := decodeModelFragment(root, appRoot, abs, seen)
	if err != nil {
		return nil, fmt.Errorf("%s: %s: %w", loc, displayPath(appRoot, abs), err)
	}
	return models, nil
}

func decodeModelFragment(root *yaml.Node, appRoot, source string, seen map[string]struct{}) ([]fileModel, error) {
	if root == nil || isNullNode(root) {
		return nil, nil
	}
	switch root.Kind {
	case yaml.SequenceNode:
		return resolveModels(root, appRoot, source, seen)
	case yaml.MappingNode:
		if modelsNode := mappingKey(root, "models"); modelsNode != nil {
			if extra := mappingKeysExcept(root, "models"); len(extra) > 0 {
				return nil, fmt.Errorf("fragment with models: may not contain %s", strings.Join(extra, ", "))
			}
			return resolveModels(modelsNode, appRoot, source, seen)
		}
		return resolveModelItem(root, "models[0]", appRoot, source, seen)
	default:
		return nil, fmt.Errorf("expected a list or mapping")
	}
}

func mappingKey(root *yaml.Node, name string) *yaml.Node {
	for i := 0; i+1 < len(root.Content); i += 2 {
		if strings.TrimSpace(root.Content[i].Value) == name {
			return root.Content[i+1]
		}
	}
	return nil
}

func mappingKeysExcept(root *yaml.Node, keep string) []string {
	var extra []string
	for i := 0; i+1 < len(root.Content); i += 2 {
		key := strings.TrimSpace(root.Content[i].Value)
		if key != "" && key != keep {
			extra = append(extra, key)
		}
	}
	return extra
}

func resolveIncludePath(ref, fromFile, appRoot string) (string, error) {
	ref = strings.TrimSpace(ref)
	if ref == "" {
		return "", fmt.Errorf("empty include path")
	}
	if filepath.IsAbs(ref) {
		return "", fmt.Errorf("include path must be relative: %s", ref)
	}
	abs := filepath.Clean(filepath.Join(filepath.Dir(fromFile), ref))
	if err := withinApp(appRoot, abs, ref); err != nil {
		return "", err
	}
	info, err := os.Stat(abs)
	if err != nil {
		if isSpecPath(ref) {
			return abs, nil
		}
		return "", fmt.Errorf("include %q: %w", ref, err)
	}
	if info.IsDir() {
		for _, name := range []string{"spec.yaml", "spec.yml", filepath.Base(abs) + ".yaml"} {
			candidate := filepath.Join(abs, name)
			if st, err := os.Stat(candidate); err == nil && !st.IsDir() {
				return candidate, nil
			}
		}
		return "", fmt.Errorf("directory %q has no spec.yaml", ref)
	}
	if !isSpecPath(abs) {
		return "", fmt.Errorf("include path must be a .yaml file or a model directory: %s", ref)
	}
	return abs, nil
}

func withinApp(appRoot, abs, ref string) error {
	rel, err := filepath.Rel(appRoot, abs)
	if err != nil || rel == ".." || strings.HasPrefix(rel, ".."+string(filepath.Separator)) {
		return fmt.Errorf("include %q escapes app directory", ref)
	}
	return nil
}

func discoverPages(appRoot string) ([]ViewSpec, error) {
	viewsDir := filepath.Join(appRoot, "views")
	info, err := os.Stat(viewsDir)
	if err != nil {
		if os.IsNotExist(err) {
			return nil, nil
		}
		return nil, err
	}
	if !info.IsDir() {
		return nil, nil
	}
	seen := map[string]string{}
	var pages []ViewSpec
	err = filepath.WalkDir(viewsDir, func(path string, d fs.DirEntry, err error) error {
		if err != nil {
			return err
		}
		if d.IsDir() {
			return nil
		}
		name := d.Name()
		if !strings.HasSuffix(name, PageSuffix) {
			return nil
		}
		viewName := strings.TrimSuffix(name, PageSuffix)
		if viewName == "" {
			return fmt.Errorf("invalid page file %s", displayPath(appRoot, path))
		}
		if prev, ok := seen[viewName]; ok {
			return fmt.Errorf("duplicate page %q (%s and %s)", viewName, prev, displayPath(appRoot, path))
		}
		seen[viewName] = displayPath(appRoot, path)
		rel := filepath.ToSlash(displayPath(appRoot, path))
		pages = append(pages, ViewSpec{Name: viewName, Type: "page", Path: rel})
		return nil
	})
	if err != nil {
		return nil, err
	}
	sort.Slice(pages, func(i, j int) bool { return pages[i].Name < pages[j].Name })
	return pages, nil
}

func isSpecPath(s string) bool {
	lower := strings.ToLower(strings.TrimSpace(s))
	return strings.HasSuffix(lower, ".yaml") || strings.HasSuffix(lower, ".yml")
}

func isNullNode(n *yaml.Node) bool {
	if n == nil {
		return true
	}
	return n.Tag == "!!null" || (n.Kind == yaml.ScalarNode && (n.Value == "" || n.Value == "null"))
}

func docRoot(doc *yaml.Node) *yaml.Node {
	if doc == nil {
		return nil
	}
	if doc.Kind == yaml.DocumentNode && len(doc.Content) > 0 {
		return doc.Content[0]
	}
	if doc.Kind == yaml.MappingNode || doc.Kind == yaml.SequenceNode {
		return doc
	}
	return nil
}

func displayPath(appRoot, abs string) string {
	rel, err := filepath.Rel(appRoot, abs)
	if err != nil {
		return abs
	}
	return filepath.ToSlash(rel)
}
