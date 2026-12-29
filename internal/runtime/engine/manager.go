package engine

import (
	"context"
	"fmt"
	"sync"

	"kaizengo/internal/domain/appspec"
	"kaizengo/internal/host/module"
	"kaizengo/internal/runtime/extension"
	"kaizengo/internal/runtime/install"
)

// ManagerKey is the host bag key for the app install manager.
const ManagerKey = "module.apps"

// AppInfo is one compiled-in app and its install state.
type AppInfo struct {
	Name               string
	Title              string
	Summary            string
	Icon               string
	Color              string
	Categories         []string
	Version            string
	InstalledVersion   string
	Depends            []string
	Installed          bool
	Loaded             bool
	AutoInstall        bool
	Upgrade            bool
	PendingMigrations  int
	ConflictCount      int
	RebaseStatus       string // "", needs_rebase, conflict, migrate
	MigratePending     bool
	Conflicts          []appspec.Conflict
	MigrationConflicts []string
	// LoadError is the recorded boot Setup/Mount failure, if any. The app is
	// not loaded, but app management stays up so it can be upgraded.
	LoadError string
}

// UpgradeOptions controls an app-manager upgrade.
// Resolutions map a domain conflict path to "ours" (keep tip) or "theirs" (take code).
// Force takes code on every domain conflict. AcceptDrift records current migration
// file hashes without re-running SQL that was already applied.
type UpgradeOptions struct {
	Force       bool
	AcceptDrift bool
	Resolutions map[string]string
}

// Manager installs and upgrades compiled-in apps (migrations + Setup/Mount).
type Manager struct {
	host  *module.Host
	reg   *module.Registry
	store *app.InstalledStore
	mu    sync.Mutex
}

// NewManager wires the install store to the process registry.
func NewManager(host *module.Host, reg *module.Registry, store *app.InstalledStore) *Manager {
	if reg == nil {
		reg = module.Default
	}
	return &Manager{host: host, reg: reg, store: store}
}

// ManagerFromHost returns the install manager provided at process start.
func ManagerFromHost(host *module.Host) (*Manager, error) {
	if host == nil {
		return nil, fmt.Errorf("host is nil")
	}
	raw, ok := host.Lookup(ManagerKey)
	if !ok {
		return nil, fmt.Errorf("%s not registered", ManagerKey)
	}
	mgr, ok := raw.(*Manager)
	if !ok || mgr == nil {
		return nil, fmt.Errorf("%s has unexpected type %T", ManagerKey, raw)
	}
	return mgr, nil
}

// Wanted returns the app names to load. A non-empty env list wins (dev override).
// Otherwise: rows in installed_apps plus autoInstall specs.
// Apps that are no longer on disk (apps/<name>/app.yaml) are dropped from the
// install table; only compiled-in apps that still exist are loaded.
func (m *Manager) Wanted(ctx context.Context, envList []string) ([]string, error) {
	present, err := appspec.ListNames()
	if err != nil {
		return nil, err
	}
	presentSet := toSet(present)
	known := func(name string) bool {
		if _, ok := presentSet[name]; !ok {
			return false
		}
		_, ok := m.reg.Get(name)
		return ok
	}

	if len(envList) > 0 {
		seen := map[string]struct{}{}
		var out []string
		for _, name := range envList {
			if !known(name) {
				continue
			}
			if _, ok := seen[name]; ok {
				continue
			}
			seen[name] = struct{}{}
			out = append(out, name)
		}
		if len(out) == 0 {
			return nil, fmt.Errorf("none of the requested apps exist under apps/")
		}
		return out, nil
	}

	installed, err := m.store.List(ctx)
	if err != nil {
		return nil, err
	}
	var installedNames []string
	for _, rec := range installed {
		installedNames = append(installedNames, rec.Name)
	}
	// Uninstall cleanup: an installed row whose app is no longer present on
	// disk or no longer compiled-in (blank import removed) is dropped, not
	// kept forever. Subset boots (KaizenGo_APPS) do not reach this branch and
	// the registry still contains unloaded compiled apps, so their rows are
	// only dropped once the module itself is gone from the binary.
	knownSet := make(map[string]struct{}, len(presentSet))
	for _, name := range present {
		if _, ok := m.reg.Get(name); ok {
			knownSet[name] = struct{}{}
		}
	}
	keep, drop := splitInstalled(installedNames, knownSet)
	for _, name := range drop {
		if err := m.store.Delete(ctx, name); err != nil {
			return nil, err
		}
		if m.host != nil && m.host.Log != nil {
			m.host.Log.Info("removed uninstalled app from install list", "name", name)
		}
	}

	seen := map[string]struct{}{}
	var wanted []string
	add := func(name string) {
		if !known(name) {
			return
		}
		if _, ok := seen[name]; ok {
			return
		}
		seen[name] = struct{}{}
		wanted = append(wanted, name)
	}
	for _, name := range keep {
		add(name)
	}
	for _, name := range present {
		if specAutoInstall(name) {
			add(name)
		}
	}
	return wanted, nil
}

// SyncLoaded records apps that loaded this boot.
// A missing row is inserted at the manifest version. An installed row whose
// manifest is newer is stamped when nothing is blocked (no domain conflict,
// data-migrate gate, or migration-file drift). Blocked apps keep the old
// stamp so an admin can resolve them in the web app.
func (m *Manager) SyncLoaded(ctx context.Context) error {
	for _, mf := range m.host.Loaded {
		rec, err := m.store.Get(ctx, mf.Name)
		if err != nil {
			return err
		}
		if rec == nil {
			if err := m.store.Upsert(ctx, mf.Name, mf.Version); err != nil {
				return err
			}
			continue
		}
		if err := m.stampIfClean(ctx, mf.Name); err != nil {
			return err
		}
	}
	return nil
}

// stampIfClean moves the installed label to the running manifest when this
// database is not blocked. The binary is already the new code.
func (m *Manager) stampIfClean(ctx context.Context, name string) error {
	if m == nil || m.store == nil {
		return nil
	}
	a, ok := m.reg.Get(name)
	if !ok {
		return nil
	}
	mf := a.Manifest()
	rec, err := m.store.Get(ctx, name)
	if err != nil || rec == nil {
		return err
	}
	if !module.VersionLess(rec.Version, mf.Version) {
		return nil
	}
	if m.stampBlocked(ctx, name) {
		if m.host != nil && m.host.Log != nil {
			m.host.Log.Info("app upgrade waiting", "app", name, "installed", rec.Version, "code", mf.Version)
		}
		return nil
	}
	if err := m.store.Upsert(ctx, name, mf.Version); err != nil {
		return err
	}
	if m.host != nil && m.host.Log != nil {
		m.host.Log.Info("app upgraded", "app", name, "from", rec.Version, "to", mf.Version)
	}
	return nil
}

func (m *Manager) stampBlocked(ctx context.Context, name string) bool {
	if doms, err := DomainsFromHost(m.host); err == nil && doms != nil {
		if info, err := doms.Get(ctx, name); err == nil && info != nil {
			if info.MigratePending || len(info.Conflicts) > 0 {
				return true
			}
			switch info.RebaseStatus {
			case "conflict", "needs_rebase", "migrate":
				return true
			}
		}
	}
	state, err := app.InspectMigrations(ctx, m.host, name)
	if err != nil {
		if m.host != nil && m.host.Log != nil {
			m.host.Log.Warn("app migrations not inspected", "app", name, "err", err)
		}
		return true
	}
	return len(state.Pending) > 0 || len(state.Drift) > 0
}

// Apps lists every compiled-in app and its install state.
func (m *Manager) Apps(ctx context.Context) ([]AppInfo, error) {
	installed, err := m.store.List(ctx)
	if err != nil {
		return nil, err
	}
	byName := map[string]app.InstalledApp{}
	for _, rec := range installed {
		byName[rec.Name] = rec
	}
	present, err := appspec.ListNames()
	if err != nil {
		return nil, err
	}
	presentSet := toSet(present)
	domains := m.domainByApp(ctx)
	var out []AppInfo
	for _, name := range m.reg.Names() {
		if _, ok := presentSet[name]; !ok {
			continue
		}
		a, ok := m.reg.Get(name)
		if !ok {
			continue
		}
		mf := a.Manifest()
		title, summary := mf.Name, mf.Summary
		icon, color := "", ""
		var categories []string
		auto := false
		depends := mf.Depends
		if spec, err := appspec.LoadApp(name); err == nil {
			if spec.Title != "" {
				title = spec.Title
			}
			if spec.Summary != "" {
				summary = spec.Summary
			}
			icon = appspec.ResolveIconRef(name, spec.Icon)
			color = spec.Color
			categories = append([]string(nil), spec.Categories...)
			auto = spec.AutoInstall
			if len(spec.Depends) > 0 {
				depends = spec.Depends
			}
		}
		rec, ok := byName[name]
		info := AppInfo{
			Name:        name,
			Title:       title,
			Summary:     summary,
			Icon:        icon,
			Color:       color,
			Categories:  categories,
			Version:     mf.Version,
			Depends:     depends,
			Installed:   ok,
			Loaded:      m.loaded(name),
			AutoInstall: auto,
		}
		if ok {
			info.InstalledVersion = rec.Version
			if state, err := app.InspectMigrations(ctx, m.host, name); err != nil {
				if m.host != nil && m.host.Log != nil {
					m.host.Log.Warn("migration state", "app", name, "err", err)
				}
			} else {
				info.PendingMigrations = len(state.Pending)
				info.MigrationConflicts = state.Drift
			}
		}
		if m.host != nil {
			if msg, failed := m.host.Failure(name); failed {
				info.LoadError = msg
			}
		}
		if d, found := domains[name]; found {
			info.applyDomain(d)
		}
		info.markUpgrade(mf.Version)
		out = append(out, info)
	}
	return out, nil
}

func (m *Manager) domainByApp(ctx context.Context) map[string]DomainInfo {
	doms, err := DomainsFromHost(m.host)
	if err != nil {
		return nil
	}
	list, err := doms.List(ctx)
	if err != nil {
		if m.host != nil && m.host.Log != nil {
			m.host.Log.Warn("domain list", "err", err)
		}
		return nil
	}
	out := make(map[string]DomainInfo, len(list))
	for _, d := range list {
		out[d.App] = d
	}
	return out
}

// Install runs migrations, Setup, and Mount for name and its missing depends.
func (m *Manager) Install(ctx context.Context, name string) (*AppInfo, error) {
	m.mu.Lock()
	defer m.mu.Unlock()
	return m.installLocked(ctx, name)
}

// Upgrade applies pending migrations and stamps the code version.
func (m *Manager) Upgrade(ctx context.Context, name string) (*AppInfo, error) {
	return m.UpgradeWith(ctx, name, UpgradeOptions{})
}

// UpgradeWith applies pending SQL, rebases the domain tip onto the new code,
// and stamps the code version only when nothing is left in conflict.
// Domain conflicts and migration-file drift keep the previously installed version.
func (m *Manager) UpgradeWith(ctx context.Context, name string, opts UpgradeOptions) (*AppInfo, error) {
	m.mu.Lock()
	defer m.mu.Unlock()
	rec, err := m.store.Get(ctx, name)
	if err != nil {
		return nil, err
	}
	if rec == nil {
		return nil, fmt.Errorf("app %q is not installed", name)
	}
	startedLoaded := m.loaded(name)
	if !startedLoaded {
		// A boot-failed app (e.g. schema not yet upgraded) gets its pending
		// migrations applied first, then a fresh Setup/Mount retry — otherwise
		// upgrade could never repair the very failure blocking it.
		if _, failed := m.host.Failure(name); failed {
			if err := app.Migrate(m.host, name); err != nil {
				return nil, fmt.Errorf("migrate %s: %w", name, err)
			}
		}
		if _, err := m.installLocked(ctx, name); err != nil {
			return nil, err
		}
	}
	info, err := m.finishUpgrade(ctx, name, opts)
	if err != nil {
		if !startedLoaded {
			_ = m.store.Upsert(ctx, name, rec.Version)
		}
		return nil, err
	}
	if info != nil && info.blocked() && info.InstalledVersion != rec.Version {
		if err := m.store.Upsert(ctx, name, rec.Version); err != nil {
			return nil, err
		}
		return m.info(ctx, name)
	}
	return info, nil
}

func (m *Manager) finishUpgrade(ctx context.Context, name string, opts UpgradeOptions) (*AppInfo, error) {
	if opts.AcceptDrift {
		if err := app.AcceptMigrationDrift(ctx, m.host, name); err != nil {
			return nil, fmt.Errorf("accept migration drift %s: %w", name, err)
		}
	}
	if err := app.Migrate(m.host, name); err != nil {
		return nil, fmt.Errorf("migrate %s: %w", name, err)
	}
	if err := m.reconcileDomain(ctx, name, opts); err != nil {
		return nil, err
	}
	info, err := m.info(ctx, name)
	if err != nil {
		return nil, err
	}
	if info.blocked() {
		if m.host != nil && m.host.Log != nil {
			m.host.Log.Warn("upgrade blocked", "name", name, "rebase", info.RebaseStatus, "conflicts", info.ConflictCount, "drift", len(info.MigrationConflicts), "migrate", info.MigratePending)
		}
		return info, nil
	}
	mf := mustManifest(m.reg, name)
	if err := m.store.Upsert(ctx, name, mf.Version); err != nil {
		return nil, err
	}
	if m.host != nil && m.host.Log != nil {
		m.host.Log.Info("upgrade app", "name", name, "version", mf.Version)
	}
	return m.info(ctx, name)
}

// reconcileDomain rebases a runtime tip onto the new code when an upgrade needs it.
// Existing conflicts stay put until the caller sends resolutions or force.
func (m *Manager) reconcileDomain(ctx context.Context, name string, opts UpgradeOptions) error {
	doms, err := DomainsFromHost(m.host)
	if err != nil {
		return nil
	}
	d, err := doms.Get(ctx, name)
	if err != nil || d == nil {
		return nil
	}
	hasChoice := opts.Force || len(opts.Resolutions) > 0
	if d.RebaseStatus == "conflict" && !hasChoice {
		return nil
	}
	if d.RebaseStatus == "" && !hasChoice {
		return nil
	}
	res, err := doms.RebaseWith(ctx, name, RebaseOptions{
		Force: opts.Force, Resolutions: opts.Resolutions,
	})
	if err != nil {
		return fmt.Errorf("rebase %s: %w", name, err)
	}
	if res != nil && res.MigrateRequired && m.host != nil && m.host.Log != nil {
		m.host.Log.Info("upgrade needs data migration", "name", name)
	}
	return nil
}

func (m *Manager) installLocked(ctx context.Context, name string) (*AppInfo, error) {
	if _, ok := m.reg.Get(name); !ok {
		return nil, fmt.Errorf("app %q is not compiled in", name)
	}
	if m.loaded(name) {
		mf := mustManifest(m.reg, name)
		if err := m.store.Upsert(ctx, name, mf.Version); err != nil {
			return nil, err
		}
		return m.info(ctx, name)
	}
	apps, err := m.reg.Resolve([]string{name})
	if err != nil {
		return nil, err
	}
	var names []string
	for _, a := range apps {
		names = append(names, a.Manifest().Name)
	}
	for _, mf := range m.host.Loaded {
		names = append(names, mf.Name)
	}
	if err := appspec.ValidateLoadedCapabilities(unique(names)); err != nil {
		return nil, err
	}
	for _, a := range apps {
		mf := a.Manifest()
		if m.loaded(mf.Name) {
			continue
		}
		spec, err := appspec.LoadApp(mf.Name)
		if err == nil {
			extension.ApplyExports(spec)
			if err := extension.ApplyExtends(spec); err != nil {
				return nil, err
			}
		}
		m.host.Log.Info("install app", "name", mf.Name, "version", mf.Version)
		if err := a.Setup(m.host); err != nil {
			m.host.RecordFailure(mf.Name, fmt.Errorf("setup %s: %w", mf.Name, err))
			if mf.Name == name {
				return nil, fmt.Errorf("setup %s: %w", mf.Name, err)
			}
			continue // a broken dependency must not block the target app
		}
		if err := a.Mount(m.host); err != nil {
			m.host.RecordFailure(mf.Name, fmt.Errorf("mount %s: %w", mf.Name, err))
			if mf.Name == name {
				return nil, fmt.Errorf("mount %s: %w", mf.Name, err)
			}
			continue
		}
		m.host.ClearFailure(mf.Name)
		m.host.Loaded = append(m.host.Loaded, mf)
		if err := m.store.Upsert(ctx, mf.Name, mf.Version); err != nil {
			return nil, err
		}
	}
	m.host.GQL.Invalidate()
	return m.info(ctx, name)
}

func (m *Manager) loaded(name string) bool {
	for _, mf := range m.host.Loaded {
		if mf.Name == name {
			return true
		}
	}
	return false
}

func (m *Manager) info(ctx context.Context, name string) (*AppInfo, error) {
	all, err := m.Apps(ctx)
	if err != nil {
		return nil, err
	}
	for i := range all {
		if all[i].Name == name {
			return &all[i], nil
		}
	}
	return nil, fmt.Errorf("unknown app %q", name)
}

func (info *AppInfo) applyDomain(d DomainInfo) {
	info.RebaseStatus = d.RebaseStatus
	info.MigratePending = d.MigratePending
	info.ConflictCount = len(d.Conflicts)
	info.Conflicts = append([]appspec.Conflict(nil), d.Conflicts...)
	if info.MigratePending && info.RebaseStatus == "" {
		info.RebaseStatus = "migrate"
	}
}

func (info *AppInfo) markUpgrade(codeVersion string) {
	if !info.Installed {
		info.Upgrade = false
		return
	}
	info.Upgrade = module.VersionLess(info.InstalledVersion, codeVersion) || info.PendingMigrations > 0 || info.blocked()
}

// blocked reports whether the installed version must stay put.
// Domain conflicts, a pending data migration, migration-file drift, and an
// unfinished rebase all hold the stamp.
func (info AppInfo) blocked() bool {
	if !info.Installed {
		return false
	}
	if info.LoadError != "" {
		return true
	}
	if info.MigratePending || info.ConflictCount > 0 || len(info.MigrationConflicts) > 0 {
		return true
	}
	switch info.RebaseStatus {
	case "conflict", "needs_rebase", "migrate":
		return true
	default:
		return false
	}
}

// Lane is the App Manager column for this app.
// A platform app with a newer version is "upgrade", not "system".
func (info AppInfo) Lane() string {
	if info.LoadError != "" {
		return "conflict"
	}
	if info.Installed && (info.ConflictCount > 0 || info.MigratePending || len(info.MigrationConflicts) > 0 || info.RebaseStatus == "conflict" || info.RebaseStatus == "migrate") {
		return "conflict"
	}
	if info.Upgrade || (info.Installed && info.RebaseStatus == "needs_rebase") {
		return "upgrade"
	}
	if info.AutoInstall {
		return "system"
	}
	if info.Installed {
		return "installed"
	}
	return "available"
}

func specAutoInstall(name string) bool {
	spec, err := appspec.LoadApp(name)
	return err == nil && spec.AutoInstall
}

func mustManifest(reg *module.Registry, name string) module.Manifest {
	a, ok := reg.Get(name)
	if !ok {
		return module.Manifest{Name: name, Version: "0.0.0"}
	}
	return a.Manifest()
}

func unique(in []string) []string {
	seen := map[string]struct{}{}
	var out []string
	for _, s := range in {
		if _, ok := seen[s]; ok {
			continue
		}
		seen[s] = struct{}{}
		out = append(out, s)
	}
	return out
}

func toSet(names []string) map[string]struct{} {
	out := make(map[string]struct{}, len(names))
	for _, name := range names {
		out[name] = struct{}{}
	}
	return out
}

// splitInstalled keeps install rows whose apps still exist on disk.
// splitInstalled partitions installed rows into keep (known: present on disk
// and compiled-in) and drop (removed/renamed/unwired apps).
func splitInstalled(installed []string, known map[string]struct{}) (keep, drop []string) {
	for _, name := range installed {
		if _, ok := known[name]; ok {
			keep = append(keep, name)
			continue
		}
		drop = append(drop, name)
	}
	return keep, drop
}
