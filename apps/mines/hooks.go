package mines

import (
	"context"
	"database/sql"
	"encoding/json"
	"fmt"
	"sort"
	"strconv"
	"strings"
	"time"

	"kaizengo/internal/platform/postgres"
	"kaizengo/internal/platform/sequence"
	"kaizengo/internal/runtime/engine"
)

type skipSyncKey struct{}
type bypassResultGuardKey struct{}

func withSkipSync(ctx context.Context) context.Context {
	return context.WithValue(ctx, skipSyncKey{}, true)
}

func skipSync(ctx context.Context) bool {
	v, _ := ctx.Value(skipSyncKey{}).(bool)
	return v
}

func writeCtx(ctx context.Context) context.Context {
	return engine.WithInternal(ctx)
}

func internalWriteCtx(ctx context.Context) context.Context {
	return withSkipSync(engine.WithInternal(ctx))
}

func withBypassResultGuard(ctx context.Context) context.Context {
	return context.WithValue(ctx, bypassResultGuardKey{}, true)
}

func bypassResultGuard(ctx context.Context) bool {
	v, _ := ctx.Value(bypassResultGuardKey{}).(bool)
	return v
}

func str(v any) string {
	if v == nil {
		return ""
	}
	s := strings.TrimSpace(fmt.Sprint(v))
	if s == "<nil>" {
		return ""
	}
	return s
}

func num(v any) float64 {
	switch n := v.(type) {
	case float64:
		return n
	case float32:
		return float64(n)
	case int:
		return float64(n)
	case int32:
		return float64(n)
	case int64:
		return float64(n)
	default:
		f, _ := strconv.ParseFloat(strings.TrimSpace(fmt.Sprint(v)), 64)
		return f
	}
}

func intVal(v any) int {
	return int(num(v))
}

func boolVal(v any) bool {
	switch b := v.(type) {
	case bool:
		return b
	case string:
		s := strings.ToLower(strings.TrimSpace(b))
		return s == "true" || s == "1" || s == "yes"
	default:
		return num(v) != 0
	}
}

func stringIDs(v any) []string {
	switch items := v.(type) {
	case []string:
		out := append([]string(nil), items...)
		sort.Strings(out)
		return out
	case []any:
		out := make([]string, 0, len(items))
		for _, item := range items {
			if id := str(item); id != "" {
				out = append(out, id)
			}
		}
		sort.Strings(out)
		return out
	default:
		return nil
	}
}

func containsID(ids []string, want string) bool {
	for _, id := range ids {
		if id == want {
			return true
		}
	}
	return false
}

func formatG(v float64) string {
	return strconv.FormatFloat(v, 'g', -1, 64)
}

func todayDate() string {
	return time.Now().Format("2006-01-02")
}

func dbFor(hc engine.HookContext) *postgres.DB {
	if db, ok := postgres.FromContext(hc.Context); ok {
		return db
	}
	if hc.Host != nil {
		if db, err := postgres.FromHost(hc.Host); err == nil {
			return db
		}
	}
	return nil
}

func qident(name string) string {
	return `"` + strings.ReplaceAll(name, `"`, `""`) + `"`
}

func schemaName(hc engine.HookContext) string {
	if s := strings.TrimSpace(hc.App.Schema); s != "" {
		return s
	}
	return "mines"
}

func qtable(hc engine.HookContext, table string) string {
	return qident(schemaName(hc)) + "." + qident(table)
}

func queryStrings(ctx context.Context, db *postgres.DB, sql string, args ...any) []string {
	if db == nil || db.Pool() == nil {
		return nil
	}
	rows, err := db.Query(ctx, sql, args...)
	if err != nil {
		return nil
	}
	defer rows.Close()
	var out []string
	for rows.Next() {
		var s string
		if err := rows.Scan(&s); err != nil {
			return out
		}
		out = append(out, s)
	}
	return out
}

func queryString(ctx context.Context, db *postgres.DB, sql string, args ...any) string {
	if db == nil || db.Pool() == nil {
		return ""
	}
	var s string
	if err := db.QueryRow(ctx, sql, args...).Scan(&s); err != nil {
		return ""
	}
	return s
}

func execSQL(ctx context.Context, db *postgres.DB, sql string, args ...any) {
	if db == nil || db.Pool() == nil {
		return
	}
	_, _ = db.Exec(ctx, sql, args...)
}

func catalogBeforeCreate(fillCode bool) func(engine.HookContext) error {
	return func(hc engine.HookContext) error {
		if hc.Models == nil {
			return nil
		}
		number := intVal(hc.Fields["number"])
		if number == 0 {
			records, err := hc.Models.ListAll(hc.Context, hc.Model.Name)
			if err == nil {
				maxNumber := 0
				for _, rec := range records {
					if n := intVal(rec["number"]); n > maxNumber {
						maxNumber = n
					}
				}
				number = maxNumber + 1
				hc.Fields["number"] = number
			}
		}
		if fillCode && str(hc.Fields["code"]) == "" && number > 0 {
			hc.Fields["code"] = strconv.Itoa(number)
		}
		if hc.Model.Name == "element" {
			if code := str(hc.Fields["code"]); code != "" {
				hc.Fields["code"] = strings.ToUpper(code)
			}
		}
		return nil
	}
}

func normalizeRockCode(hc engine.HookContext) error {
	if code := str(hc.Fields["code"]); code != "" {
		hc.Fields["code"] = strings.ToUpper(code)
	}
	return nil
}

// ---------------------------------------------------------------- Borehole

func boreholeHooks() engine.Hooks {
	return engine.Hooks{
		BeforeCreate: beforeCreateBorehole,
		Compute: map[string]func(engine.HookContext) (any, error){
			"diameterDisplay": computeBoreholeDiameterDisplay,
			"sampleCount":     computeBoreholeSampleCount,
			"showMap":         computeShowMap,
		},
	}
}

func beforeCreateBorehole(hc engine.HookContext) error {
	if num(hc.Fields["mapLatitude"]) == 0 {
		if lat := num(hc.Fields["latitude"]); lat >= -90 && lat <= 90 && lat != 0 {
			hc.Fields["mapLatitude"] = lat
		}
	}
	if num(hc.Fields["mapLongitude"]) == 0 {
		if lon := num(hc.Fields["longitude"]); lon >= -180 && lon <= 180 && lon != 0 {
			hc.Fields["mapLongitude"] = lon
		}
	}
	return nil
}

func computeBoreholeDiameterDisplay(hc engine.HookContext) (any, error) {
	switch str(hc.Fields["holeType"]) {
	case "core":
		return str(hc.Fields["coreDiameter"]), nil
	case "powder":
		if diameter := num(hc.Fields["diameterMm"]); diameter != 0 {
			return fmt.Sprintf("%s mm", formatG(diameter)), nil
		}
	}
	return "", nil
}

func computeShowMap(_ engine.HookContext) (any, error) {
	return true, nil
}

func computeBoreholeSampleCount(hc engine.HookContext) (any, error) {
	id := str(hc.Fields["id"])
	if id == "" {
		id = hc.RecordID
	}
	db := dbFor(hc)
	if db == nil || id == "" {
		return 0, nil
	}
	var count int
	if err := db.QueryRow(hc.Context,
		fmt.Sprintf(`SELECT COUNT(*) FROM %s WHERE org_id = $1 AND deleted = false AND borehole_id = $2`,
			qtable(hc, "samples")),
		hc.OrgID, id).Scan(&count); err != nil {
		return 0, nil
	}
	return count, nil
}

// ---------------------------------------------------------------- Drilling

func drillingHooks() engine.Hooks {
	return engine.Hooks{
		BeforeCreate: syncDrillingEquipment,
		BeforeUpdate: syncDrillingEquipment,
		Compute: map[string]func(engine.HookContext) (any, error){
			"usedLogIds":       computeDrillingUsedLogIds,
			"boreholeIds":      computeDrillingBoreholeIds,
			"coveredSampleIds": computeDrillingCoveredSampleIds,
			"holeCount":        computeDrillingHoleCount,
			"meters":           computeDrillingMeters,
			"sampleCount":      computeDrillingSampleCount,
			"stopCount":        computeDrillingStopCount,
			"stopHours":        computeDrillingStopHours,
			"stopCause":        computeDrillingStopCause,
		},
	}
}

func syncDrillingEquipment(hc engine.HookContext) error {
	if str(hc.Fields["equipmentId"]) == "" {
		if equipment := str(hc.Fields["equipment"]); equipment != "" {
			hc.Fields["equipmentId"] = equipment
		} else if equipment := str(hc.Record["equipment"]); equipment != "" {
			if _, changed := hc.Fields["equipment"]; changed {
				hc.Fields["equipmentId"] = equipment
			}
		}
	}
	return nil
}

func drillingID(hc engine.HookContext) string {
	if id := str(hc.Fields["id"]); id != "" {
		return id
	}
	return hc.RecordID
}

func computeDrillingUsedLogIds(hc engine.HookContext) (any, error) {
	db := dbFor(hc)
	id := drillingID(hc)
	if db == nil || id == "" {
		return []string{}, nil
	}
	rows := queryStrings(hc.Context, db, fmt.Sprintf(`
		SELECT DISTINCT r.right_id
		FROM %s r
		WHERE r.org_id = $1 AND r.left_id <> $2
		ORDER BY r.right_id`, qtable(hc, "drilling_log_ids_rel")), hc.OrgID, id)
	if rows == nil {
		rows = []string{}
	}
	return rows, nil
}

func computeDrillingBoreholeIds(hc engine.HookContext) (any, error) {
	db := dbFor(hc)
	id := drillingID(hc)
	if db == nil || id == "" {
		return []string{}, nil
	}
	rows := queryStrings(hc.Context, db, fmt.Sprintf(`
		SELECT DISTINCT b.id FROM (
			SELECT l.borehole_id AS id
			FROM %s r
			JOIN %s l ON l.id = r.right_id
			WHERE r.org_id = $1 AND r.left_id = $2 AND l.deleted = false AND l.borehole_id <> ''
			UNION
			SELECT dl.borehole_id AS id
			FROM %s dl
			WHERE dl.org_id = $1 AND dl.drilling_id = $2 AND dl.deleted = false AND dl.borehole_id <> ''
		) b ORDER BY b.id`,
		qtable(hc, "drilling_log_ids_rel"), qtable(hc, "logs"), qtable(hc, "drilling_lines")), hc.OrgID, id)
	if rows == nil {
		rows = []string{}
	}
	return rows, nil
}

func computeDrillingCoveredSampleIds(hc engine.HookContext) (any, error) {
	db := dbFor(hc)
	id := drillingID(hc)
	if db == nil || id == "" {
		return []string{}, nil
	}
	rows := queryStrings(hc.Context, db, fmt.Sprintf(`
		SELECT DISTINCT s.id
		FROM %s s
		WHERE s.org_id = $1 AND s.deleted = false AND (
			s.log_id IN (SELECT right_id FROM %s WHERE org_id = $1 AND left_id = $2)
			OR s.borehole_id IN (
				SELECT l.borehole_id FROM %s r JOIN %s l ON l.id = r.right_id
				WHERE r.org_id = $1 AND r.left_id = $2
				UNION
				SELECT dl.borehole_id FROM %s dl WHERE dl.org_id = $1 AND dl.drilling_id = $2 AND dl.deleted = false
			)
		) ORDER BY s.id`,
		qtable(hc, "samples"), qtable(hc, "drilling_log_ids_rel"),
		qtable(hc, "drilling_log_ids_rel"), qtable(hc, "logs"), qtable(hc, "drilling_lines")), hc.OrgID, id)
	if rows == nil {
		rows = []string{}
	}
	return rows, nil
}

func computeDrillingHoleCount(hc engine.HookContext) (any, error) {
	ids, _ := computeDrillingBoreholeIds(hc)
	return len(ids.([]string)), nil
}

func computeDrillingSampleCount(hc engine.HookContext) (any, error) {
	ids, _ := computeDrillingCoveredSampleIds(hc)
	return len(ids.([]string)), nil
}

func computeDrillingMeters(hc engine.HookContext) (any, error) {
	db := dbFor(hc)
	id := drillingID(hc)
	if db == nil || id == "" {
		return 0.0, nil
	}
	var meters float64
	err := db.QueryRow(hc.Context, fmt.Sprintf(`
		SELECT COALESCE(SUM(CASE WHEN l.meter_to >= l.meter_from THEN l.meter_to - l.meter_from ELSE 0 END), 0)
		FROM %s r JOIN %s l ON l.id = r.right_id
		WHERE r.org_id = $1 AND r.left_id = $2 AND l.deleted = false`,
		qtable(hc, "drilling_log_ids_rel"), qtable(hc, "logs")), hc.OrgID, id).Scan(&meters)
	if err == nil && meters > 0 {
		return meters, nil
	}
	if err == nil {
		var count int
		_ = db.QueryRow(hc.Context,
			fmt.Sprintf(`SELECT COUNT(*) FROM %s WHERE org_id = $1 AND left_id = $2`, qtable(hc, "drilling_log_ids_rel")),
			hc.OrgID, id).Scan(&count)
		if count > 0 {
			return meters, nil
		}
	}
	var lineMeters float64
	_ = db.QueryRow(hc.Context, fmt.Sprintf(`
		SELECT COALESCE(SUM(CASE WHEN meter_end >= meter_start THEN meter_end - meter_start ELSE 0 END), 0)
		FROM %s WHERE org_id = $1 AND deleted = false AND drilling_id = $2`,
		qtable(hc, "drilling_lines")), hc.OrgID, id).Scan(&lineMeters)
	return lineMeters, nil
}

func computeDrillingStopCount(hc engine.HookContext) (any, error) {
	rows := queryStrings(hc.Context, dbFor(hc), fmt.Sprintf(
		`SELECT id FROM %s WHERE org_id = $1 AND deleted = false AND drilling_id = $2`,
		qtable(hc, "stops")), hc.OrgID, drillingID(hc))
	return len(rows), nil
}

func computeDrillingStopHours(hc engine.HookContext) (any, error) {
	db := dbFor(hc)
	if db == nil {
		return 0.0, nil
	}
	var hours float64
	_ = db.QueryRow(hc.Context, fmt.Sprintf(
		`SELECT COALESCE(SUM(duration), 0) FROM %s WHERE org_id = $1 AND deleted = false AND drilling_id = $2`,
		qtable(hc, "stops")), hc.OrgID, drillingID(hc)).Scan(&hours)
	return hours, nil
}

func computeDrillingStopCause(hc engine.HookContext) (any, error) {
	db := dbFor(hc)
	if db == nil {
		return "", nil
	}
	rows, err := db.Query(hc.Context, fmt.Sprintf(
		`SELECT stop_type, description FROM %s WHERE org_id = $1 AND deleted = false AND drilling_id = $2 ORDER BY created_at`,
		qtable(hc, "stops")), hc.OrgID, drillingID(hc))
	if err != nil {
		return "", nil
	}
	defer rows.Close()
	labels := map[string]string{
		"WEATHER_CONDITIONS": "شرایط جوی",
		"BLAST_OPERATION":    "عملیات آتشباری",
		"FUEL_SHORTAGE":      "نبود سوخت",
	}
	var parts []string
	for rows.Next() {
		var stopType, description string
		if err := rows.Scan(&stopType, &description); err != nil {
			continue
		}
		label := labels[stopType]
		if label == "" {
			label = stopType
		}
		if strings.TrimSpace(description) != "" {
			label = fmt.Sprintf("%s (%s)", label, strings.TrimSpace(description))
		}
		if label != "" && !containsID(parts, label) {
			parts = append(parts, label)
		}
	}
	return strings.Join(parts, "، "), nil
}

func drillingLineHooks() engine.Hooks {
	return engine.Hooks{
		Compute: map[string]func(engine.HookContext) (any, error){
			"meters": func(hc engine.HookContext) (any, error) {
				start, end := num(hc.Fields["meterStart"]), num(hc.Fields["meterEnd"])
				if end >= start {
					return end - start, nil
				}
				return 0.0, nil
			},
		},
	}
}

func stopHooks() engine.Hooks {
	return engine.Hooks{
		Compute: map[string]func(engine.HookContext) (any, error){
			"duration": func(hc engine.HookContext) (any, error) {
				start, end := num(hc.Fields["startTime"]), num(hc.Fields["endTime"])
				if start != 0 && end != 0 && end >= start {
					return end - start, nil
				}
				return 0.0, nil
			},
		},
	}
}

// ---------------------------------------------------------------- Log

func logHooks() engine.Hooks {
	return engine.Hooks{
		BeforeCreate: beforeCreateLog,
		AfterCreate:  syncLogMineralizationEntries,
		AfterUpdate:  syncLogMineralizationEntries,
		Compute: map[string]func(engine.HookContext) (any, error){
			"meterLength":           computeLogMeterLength,
			"analysisSummary":       computeLogAnalysisSummary,
			"mineralizationSummary": computeLogMineralizationSummary,
		},
	}
}

func beforeCreateLog(hc engine.HookContext) error {
	if hc.Models == nil || hc.RecordID == "" {
		return nil
	}
	boreholeID := str(hc.Fields["boreholeId"])
	if boreholeID != "" {
		if hole, err := hc.Models.Get(hc.Context, hc.OrgID, "borehole", boreholeID); err == nil {
			fillLogPeople(hc, hole)
		}
		// Carry forward the previous log row's values.
		if rows, err := hc.Models.ListBy(hc.Context, hc.OrgID, "log", "boreholeId", boreholeID); err == nil {
			var prev engine.Record
			for _, row := range rows {
				if str(row["id"]) == hc.RecordID {
					continue
				}
				if prev == nil || num(row["meterTo"]) > num(prev["meterTo"]) ||
					(num(row["meterTo"]) == num(prev["meterTo"]) && num(row["meterFrom"]) > num(prev["meterFrom"])) {
					prev = row
				}
			}
			if prev != nil {
				carryLogDefaults(hc, prev)
			}
		}
	}
	return nil
}

func fillLogPeople(hc engine.HookContext, hole engine.Record) {
	if str(hc.Fields["drillerId"]) == "" && str(hole["drillerId"]) != "" {
		hc.Fields["drillerId"] = str(hole["drillerId"])
	}
	if len(stringIDs(hc.Fields["assistantDrillerIds"])) == 0 && len(stringIDs(hole["assistantDrillerIds"])) > 0 {
		hc.Fields["assistantDrillerIds"] = stringIDs(hole["assistantDrillerIds"])
	}
	if len(stringIDs(hc.Fields["expertIds"])) == 0 && len(stringIDs(hole["expertIds"])) > 0 {
		hc.Fields["expertIds"] = stringIDs(hole["expertIds"])
	}
}

func carryLogDefaults(hc engine.HookContext, prev engine.Record) {
	if intVal(hc.Fields["run"]) == 0 {
		hc.Fields["run"] = intVal(prev["run"]) + 1
	}
	length := num(prev["meterTo"]) - num(prev["meterFrom"])
	if length < 0 {
		length = 0
	}
	if num(hc.Fields["meterFrom"]) == 0 && num(hc.Fields["meterTo"]) == 0 {
		hc.Fields["meterFrom"] = num(prev["meterTo"])
		if length > 0 {
			hc.Fields["meterTo"] = num(prev["meterTo"]) + length
		}
	}
	for _, key := range []string{"box", "drillingDate"} {
		if str(hc.Fields[key]) == "" && str(prev[key]) != "" {
			hc.Fields[key] = prev[key]
		}
	}
	for _, key := range []string{"rockIds", "veinletIds", "alterationIds", "colorIds", "mineralizationIds"} {
		if len(stringIDs(hc.Fields[key])) == 0 && len(stringIDs(prev[key])) > 0 {
			hc.Fields[key] = stringIDs(prev[key])
		}
	}
	entries := str(hc.Fields["mineralizationEntries"])
	prevEntries := str(prev["mineralizationEntries"])
	if (entries == "" || entries == "[]") && prevEntries != "" && prevEntries != "[]" {
		hc.Fields["mineralizationEntries"] = prevEntries
	}
	if num(hc.Fields["recovery"]) == 0 {
		hc.Fields["recovery"] = num(prev["recovery"])
	}
	if num(hc.Fields["rqd"]) == 0 {
		hc.Fields["rqd"] = num(prev["rqd"])
	}
}

func computeLogMeterLength(hc engine.HookContext) (any, error) {
	length := num(hc.Fields["meterTo"]) - num(hc.Fields["meterFrom"])
	if length < 0 {
		length = 0
	}
	return length, nil
}

func computeLogAnalysisSummary(hc engine.HookContext) (any, error) {
	db := dbFor(hc)
	id := str(hc.Fields["id"])
	if id == "" {
		id = hc.RecordID
	}
	if db == nil || id == "" {
		return "", nil
	}
	rows, err := db.Query(hc.Context, fmt.Sprintf(
		`SELECT id, code FROM %s WHERE org_id = $1 AND deleted = false AND log_id = $2 AND state = 'completed' ORDER BY id`,
		qtable(hc, "samples")), hc.OrgID, id)
	if err != nil {
		return "", nil
	}
	defer rows.Close()
	type analyzedSample struct{ code, summary string }
	var analyzed []analyzedSample
	for rows.Next() {
		var sampleID, code string
		if err := rows.Scan(&sampleID, &code); err != nil {
			continue
		}
		summary := resultSummarySQL(hc, sampleID)
		if summary == "" {
			continue
		}
		analyzed = append(analyzed, analyzedSample{code: code, summary: summary})
	}
	var parts []string
	for _, item := range analyzed {
		text := item.summary
		if len(analyzed) > 1 {
			text = item.code + ": " + text
		}
		parts = append(parts, text)
	}
	return strings.Join(parts, " | "), nil
}

// Mineralization levels in display/summary order: v (vein) → h (host).
var mineralizationLevelOrder = []string{"v", "v-l", "l", "l-h", "h"}

type mineralizationEntry struct {
	MineralID string `json:"mineralId"`
	Level     string `json:"level"`
}

func normalizeMineralizationLevel(raw string) string {
	value := strings.ToLower(strings.TrimSpace(raw))
	for _, level := range mineralizationLevelOrder {
		if value == level {
			return value
		}
	}
	return "v"
}

func parseMineralizationEntries(raw any) []mineralizationEntry {
	if raw == nil {
		return nil
	}
	text := ""
	switch value := raw.(type) {
	case string:
		text = strings.TrimSpace(value)
	default:
		data, err := json.Marshal(value)
		if err != nil {
			return nil
		}
		text = strings.TrimSpace(string(data))
	}
	if text == "" || text == "null" {
		return nil
	}
	var items []map[string]any
	if err := json.Unmarshal([]byte(text), &items); err != nil {
		return nil
	}
	out := make([]mineralizationEntry, 0, len(items))
	seen := map[string]struct{}{}
	for _, item := range items {
		mineralID := str(item["mineralId"])
		if mineralID == "" {
			mineralID = str(item["mineral_id"])
		}
		if mineralID == "" {
			continue
		}
		if _, dup := seen[mineralID]; dup {
			continue
		}
		level := ""
		for _, key := range []string{"level", "observationLevel", "observation_level"} {
			if value := str(item[key]); value != "" {
				level = value
				break
			}
		}
		seen[mineralID] = struct{}{}
		out = append(out, mineralizationEntry{
			MineralID: mineralID,
			Level:     normalizeMineralizationLevel(level),
		})
	}
	return out
}

// syncLogMineralizationEntries keeps log_mineralization lines in sync with
// the inline JSON entries edited in the logsheet.
func syncLogMineralizationEntries(hc engine.HookContext) error {
	if hc.Models == nil {
		return nil
	}
	if _, ok := hc.Fields["mineralizationEntries"]; !ok {
		return nil
	}
	logID := str(hc.RecordID)
	if logID == "" {
		logID = str(hc.Record["id"])
	}
	if logID == "" {
		return nil
	}
	entries := parseMineralizationEntries(hc.Fields["mineralizationEntries"])
	desired := make(map[string]string, len(entries))
	for _, entry := range entries {
		desired[entry.MineralID] = entry.Level
	}
	existing, err := hc.Models.ListBy(hc.Context, hc.OrgID, "log_mineralization", "logId", logID)
	if err != nil {
		return err
	}
	ctx := writeCtx(hc.Context)
	present := map[string]bool{}
	for _, line := range existing {
		lineID := str(line["id"])
		mineralID := str(line["mineralId"])
		if lineID == "" || mineralID == "" {
			continue
		}
		level, keep := desired[mineralID]
		if !keep {
			if err := hc.Models.Delete(ctx, hc.OrgID, "log_mineralization", lineID); err != nil {
				return err
			}
			continue
		}
		present[mineralID] = true
		if normalizeMineralizationLevel(str(line["observationLevel"])) != level {
			if _, err := hc.Models.Update(ctx, hc.OrgID, "log_mineralization", lineID, map[string]any{
				"observationLevel": level,
			}); err != nil {
				return err
			}
		}
	}
	for _, entry := range entries {
		if present[entry.MineralID] {
			continue
		}
		if _, err := hc.Models.Create(ctx, hc.OrgID, hc.UserID, "log_mineralization", map[string]any{
			"logId":            logID,
			"mineralId":        entry.MineralID,
			"observationLevel": entry.Level,
		}); err != nil {
			return err
		}
	}
	if hc.Record != nil {
		hc.Record["mineralizationSummary"] = mineralizationSummary(hc, logID)
		ids := make([]string, 0, len(entries))
		for _, entry := range entries {
			ids = append(ids, entry.MineralID)
		}
		hc.Record["mineralizationIds"] = ids
	}
	return nil
}

func mineralizationSummary(hc engine.HookContext, logID string) string {
	db := dbFor(hc)
	if db == nil || logID == "" {
		return ""
	}
	rows, err := db.Query(hc.Context, fmt.Sprintf(`
		SELECT m.code, m.name, lm.observation_level
		FROM %s lm
		LEFT JOIN %s m ON m.id = lm.mineral_id
		WHERE lm.org_id = $1 AND lm.deleted = false AND lm.log_id = $2
		ORDER BY lm.created_at, lm.id`,
		qtable(hc, "log_mineralizations"), qtable(hc, "minerals")), hc.OrgID, logID)
	if err != nil {
		return ""
	}
	defer rows.Close()

	groups := map[string][]string{}
	for rows.Next() {
		var code, name, level sql.NullString
		if err := rows.Scan(&code, &name, &level); err != nil {
			continue
		}
		label := strings.TrimSpace(code.String)
		if label == "" {
			label = strings.TrimSpace(name.String)
		}
		if label == "" {
			continue
		}
		key := normalizeMineralizationLevel(level.String)
		groups[key] = append(groups[key], label)
	}

	parts := make([]string, 0, len(groups))
	for _, level := range mineralizationLevelOrder {
		labels := groups[level]
		if len(labels) == 0 {
			continue
		}
		parts = append(parts, fmt.Sprintf("%s(%s)", level, strings.Join(labels, ",")))
	}
	return strings.Join(parts, ", ")
}

func computeLogMineralizationSummary(hc engine.HookContext) (any, error) {
	id := str(hc.Fields["id"])
	if id == "" {
		id = hc.RecordID
	}
	return mineralizationSummary(hc, id), nil
}

// ---------------------------------------------------------------- Log mineralization

func logMineralizationHooks() engine.Hooks {
	return engine.Hooks{
		AfterCreate: syncLogMineralizationIds,
		AfterUpdate: syncLogMineralizationIds,
		AfterDelete: syncLogMineralizationIds,
	}
}

func syncLogMineralizationIds(hc engine.HookContext) error {
	db := dbFor(hc)
	if db == nil {
		return nil
	}
	logID := str(hc.Record["logId"])
	if logID == "" {
		return nil
	}
	execSQL(hc.Context, db, fmt.Sprintf(
		`DELETE FROM %s WHERE org_id = $1 AND left_id = $2`, qtable(hc, "log_mineralization_ids_rel")),
		hc.OrgID, logID)
	execSQL(hc.Context, db, fmt.Sprintf(`
		INSERT INTO %s (org_id, left_id, right_id)
		SELECT DISTINCT $1, $2, mineral_id FROM %s
		WHERE org_id = $1 AND deleted = false AND log_id = $2 AND mineral_id IS NOT NULL
		ON CONFLICT DO NOTHING`,
		qtable(hc, "log_mineralization_ids_rel"), qtable(hc, "log_mineralizations")), hc.OrgID, logID)
	return nil
}

// ---------------------------------------------------------------- Sample

func sampleHooks() engine.Hooks {
	return engine.Hooks{
		BeforeCreate: beforeCreateSample,
		BeforeUpdate: beforeUpdateSample,
		AfterCreate:  afterCreateSample,
		AfterUpdate:  afterUpdateSample,
		AfterDelete:  afterDeleteSample,
		Compute: map[string]func(engine.HookContext) (any, error){
			"mapLatitude":       computeSampleMapLatitude,
			"mapLongitude":      computeSampleMapLongitude,
			"lithology":         computeSampleLithology,
			"color":             computeSampleColor,
			"alteration":        computeSampleAlteration,
			"mineralization":    computeSampleMineralization,
			"recoveredLength":   computeSampleRecoveredLength,
			"intervalLength":    computeSampleIntervalLength,
			"recovery":          computeSampleRecovery,
			"resultSummary":     computeSampleResultSummary,
			"resultByBatchHtml": computeSampleResultByBatch,
			"batchCount":        computeSampleBatchCount,
			"showMap":           computeShowMap,
		},
	}
}

func beforeCreateSample(hc engine.HookContext) error {
	logID := str(hc.Fields["logId"])
	if logID != "" && hc.Models != nil {
		if log, err := hc.Models.Get(hc.Context, hc.OrgID, "log", logID); err == nil {
			if date := str(log["drillingDate"]); date != "" {
				hc.Fields["reportDate"] = date
			}
			if str(hc.Fields["boreholeId"]) == "" && str(log["boreholeId"]) != "" {
				hc.Fields["boreholeId"] = str(log["boreholeId"])
			}
			if num(hc.Fields["depthFrom"]) == 0 {
				hc.Fields["depthFrom"] = num(log["meterFrom"])
			}
			if num(hc.Fields["depthTo"]) == 0 {
				hc.Fields["depthTo"] = num(log["meterTo"])
			}
		}
	}
	if str(hc.Fields["reportDate"]) == "" {
		hc.Fields["reportDate"] = todayDate()
	}
	if str(hc.Fields["samplingTypeId"]) == "" && hc.Models != nil {
		types, _ := hc.Models.List(hc.Context, hc.OrgID, "sampling_type")
		want := "surface"
		if str(hc.Fields["logId"]) != "" {
			want = "drilling"
		}
		for _, typ := range types {
			if str(typ["category"]) != want {
				continue
			}
			hc.Fields["samplingTypeId"] = str(typ["id"])
			break
		}
	}
	syncSampleSampling(hc, true)
	if str(hc.Fields["code"]) == "" {
		code, err := generateSampleCode(hc, hc.RecordID)
		if err != nil {
			return err
		}
		hc.Fields["code"] = code
	}
	return nil
}

func beforeUpdateSample(hc engine.HookContext) error {
	syncSampleSampling(hc, false)
	if logTouched := hasAny(hc.Fields, "logId", "samplingTypeId", "depthFrom", "depthTo"); logTouched {
		if logID := effectiveString(hc, "logId"); logID != "" && hc.Models != nil {
			if log, err := hc.Models.Get(hc.Context, hc.OrgID, "log", logID); err == nil {
				if _, ok := hc.Fields["boreholeId"]; !ok || str(hc.Fields["boreholeId"]) == "" {
					hc.Fields["boreholeId"] = str(log["boreholeId"])
				}
				if _, ok := hc.Fields["depthFrom"]; !ok {
					// keep existing depth range unless the log changed
					if _, changed := hc.Fields["logId"]; changed {
						hc.Fields["depthFrom"] = num(log["meterFrom"])
					}
				}
				if _, ok := hc.Fields["depthTo"]; !ok {
					if _, changed := hc.Fields["logId"]; changed {
						hc.Fields["depthTo"] = num(log["meterTo"])
					}
				}
			}
		}
		regen := false
		if hasAny(hc.Fields, "samplingTypeId") {
			regen = true
		}
		if str(hc.Record["code"]) == "" {
			regen = true
		}
		if hasAny(hc.Fields, "logId", "depthFrom", "depthTo") && sampleIsDrilling(hc) {
			regen = true
		}
		if regen {
			code, err := generateSampleCode(hc, hc.RecordID)
			if err == nil && code != "" {
				hc.Fields["code"] = code
			}
		}
	}
	if state, ok := hc.Fields["state"]; ok {
		target := str(state)
		if target == "submitted" {
			code := str(hc.Fields["code"])
			if code == "" {
				code = str(hc.Record["code"])
			}
			if code == "" {
				return fmt.Errorf("sample code is required before submitting")
			}
			isDrilling := boolVal(hc.Record["isDrilling"])
			if st, ok := hc.Fields["samplingTypeId"]; ok && hc.Models != nil {
				if typ, err := hc.Models.Get(hc.Context, hc.OrgID, "sampling_type", str(st)); err == nil {
					isDrilling = str(typ["category"]) == "drilling"
				}
			}
			if isDrilling && effectiveString(hc, "logId") == "" {
				return fmt.Errorf("drilling samples require a log row")
			}
			if !isDrilling && effectiveString(hc, "originId") == "" {
				return fmt.Errorf("surface samples require a sample origin")
			}
		}
	}
	return nil
}

func hasAny(fields map[string]any, keys ...string) bool {
	for _, key := range keys {
		if _, ok := fields[key]; ok {
			return true
		}
	}
	return false
}

func effectiveString(hc engine.HookContext, key string) string {
	if v, ok := hc.Fields[key]; ok {
		return str(v)
	}
	return str(hc.Record[key])
}

func syncSampleSampling(hc engine.HookContext, create bool) {
	if hc.Models == nil {
		return
	}
	typeID := effectiveString(hc, "samplingTypeId")
	if create {
		typeID = str(hc.Fields["samplingTypeId"])
	}
	if typeID == "" {
		return
	}
	touched := create || hasAny(hc.Fields, "samplingTypeId", "logId")
	if !touched {
		return
	}
	typ, err := hc.Models.Get(hc.Context, hc.OrgID, "sampling_type", typeID)
	if err != nil {
		return
	}
	if str(typ["category"]) != "drilling" {
		hc.Fields["logId"] = nil
		hc.Fields["boreholeId"] = nil
		hc.Fields["depthFrom"] = 0.0
		hc.Fields["depthTo"] = 0.0
	} else {
		hc.Fields["originId"] = nil
	}
}

func sampleIsDrilling(hc engine.HookContext) bool {
	if hc.Models == nil {
		return boolVal(hc.Record["isDrilling"])
	}
	typeID := effectiveString(hc, "samplingTypeId")
	if typeID == "" {
		return boolVal(hc.Record["isDrilling"])
	}
	typ, err := hc.Models.Get(hc.Context, hc.OrgID, "sampling_type", typeID)
	if err != nil {
		return boolVal(hc.Record["isDrilling"])
	}
	return str(typ["category"]) == "drilling"
}

func generateSampleCode(hc engine.HookContext, excludeID string) (string, error) {
	if hc.Models == nil {
		return "", nil
	}
	typeID := effectiveString(hc, "samplingTypeId")
	if typeID == "" {
		return "", nil
	}
	typ, err := hc.Models.Get(hc.Context, hc.OrgID, "sampling_type", typeID)
	if err != nil {
		return "", nil
	}
	if str(typ["category"]) == "drilling" {
		logID := effectiveString(hc, "logId")
		if logID == "" {
			return "", nil
		}
		log, err := hc.Models.Get(hc.Context, hc.OrgID, "log", logID)
		if err != nil {
			return "", nil
		}
		boreholeID := str(log["boreholeId"])
		holeName := ""
		if hole, err := hc.Models.Get(hc.Context, hc.OrgID, "borehole", boreholeID); err == nil {
			holeName = str(hole["name"])
			if holeName == "" {
				holeName = str(hole["code"])
			}
		}
		depthFrom := num(hc.Fields["depthFrom"])
		if depthFrom == 0 {
			depthFrom = num(hc.Record["depthFrom"])
		}
		depthTo := num(hc.Fields["depthTo"])
		if depthTo == 0 {
			depthTo = num(hc.Record["depthTo"])
		}
		if holeName == "" || depthTo <= depthFrom {
			return "", nil
		}
		base := fmt.Sprintf("%s-%s-%s", holeName, formatG(depthFrom), formatG(depthTo))
		return disambiguateSampleCode(hc, base, excludeID), nil
	}
	codePrefix := strings.ToUpper(strings.TrimSpace(str(typ["code"])))
	if codePrefix == "" {
		return "", fmt.Errorf("sampling type %q requires a code prefix for surface samples", str(typ["name"]))
	}
	key := "mines.sampling_type." + typeID
	if db := dbFor(hc); db != nil {
		code, err := sequence.Next(hc.Context, db.Pool(), hc.OrgID, key, codePrefix+"-", 4)
		if err == nil {
			return code, nil
		}
	}
	existing := countSampleCodes(hc, codePrefix+"-")
	return fmt.Sprintf("%s-%04d", codePrefix, existing+1), nil
}

func disambiguateSampleCode(hc engine.HookContext, base, excludeID string) string {
	candidate := base
	for i := 2; ; i++ {
		rows, err := hc.Models.ListBy(hc.Context, hc.OrgID, "sample", "code", candidate)
		found := false
		if err == nil {
			for _, row := range rows {
				if str(row["id"]) != excludeID {
					found = true
					break
				}
			}
		}
		if !found {
			return candidate
		}
		candidate = fmt.Sprintf("%s-%d", base, i)
	}
}

func countSampleCodes(hc engine.HookContext, prefix string) int {
	db := dbFor(hc)
	if db == nil {
		return 0
	}
	var n int
	_ = db.QueryRow(hc.Context,
		fmt.Sprintf(`SELECT COUNT(*) FROM %s WHERE org_id = $1 AND deleted = false AND code LIKE $2`, qtable(hc, "samples")),
		hc.OrgID, prefix+"%").Scan(&n)
	return n
}

func afterCreateSample(hc engine.HookContext) error {
	return sampleAfterWrite(hc, true)
}

func afterUpdateSample(hc engine.HookContext) error {
	return sampleAfterWrite(hc, false)
}

func sampleAfterWrite(hc engine.HookContext, created bool) error {
	if skipSync(hc.Context) {
		return nil
	}
	ctx := withSkipSync(hc.Context)
	_ = ctx
	if created || hasAny(hc.Fields, "batchIds", "elementIds") {
		if err := syncBatchesForSample(hc); err != nil {
			return err
		}
	}
	return nil
}

func afterDeleteSample(hc engine.HookContext) error {
	db := dbFor(hc)
	if db == nil {
		return nil
	}
	execSQL(hc.Context, db, fmt.Sprintf(
		`DELETE FROM %s WHERE org_id = $1 AND right_id = $2`, qtable(hc, "batch_sample_ids_rel")),
		hc.OrgID, hc.RecordID)
	execSQL(hc.Context, db, fmt.Sprintf(
		`DELETE FROM %s WHERE org_id = $1 AND left_id = $2`, qtable(hc, "sample_batch_ids_rel")),
		hc.OrgID, hc.RecordID)
	execSQL(hc.Context, db, fmt.Sprintf(
		`UPDATE %s SET deleted = true, updated_at = NOW() WHERE org_id = $1 AND sample_id = $2 AND deleted = false`,
		qtable(hc, "sample_results")),
		hc.OrgID, hc.RecordID)
	syncSampleStates(hc, "")
	return nil
}

func syncBatchesForSample(hc engine.HookContext) error {
	db := dbFor(hc)
	if db == nil || hc.Models == nil {
		return nil
	}
	sampleID := hc.RecordID
	// Mirror sample_batch_ids_rel → batch_sample_ids_rel for this sample.
	execSQL(hc.Context, db, fmt.Sprintf(`DELETE FROM %s WHERE org_id = $1 AND right_id = $2`, qtable(hc, "batch_sample_ids_rel")), hc.OrgID, sampleID)
	execSQL(hc.Context, db, fmt.Sprintf(`
		INSERT INTO %s (org_id, left_id, right_id)
		SELECT $1, r.right_id, $2 FROM %s r
		WHERE r.org_id = $1 AND r.left_id = $2
		ON CONFLICT DO NOTHING`,
		qtable(hc, "batch_sample_ids_rel"), qtable(hc, "sample_batch_ids_rel")), hc.OrgID, sampleID)

	// Give a sample without its own elements the batch defaults.
	batchIDs := stringIDs(hc.Record["batchIds"])
	if len(batchIDs) == 0 {
		batchIDs = queryStrings(hc.Context, db, fmt.Sprintf(
			`SELECT right_id FROM %s WHERE org_id = $1 AND left_id = $2`, qtable(hc, "sample_batch_ids_rel")), hc.OrgID, sampleID)
	}
	if len(batchIDs) > 0 {
		sampleElements := queryStrings(hc.Context, db, fmt.Sprintf(
			`SELECT right_id FROM %s WHERE org_id = $1 AND left_id = $2`, qtable(hc, "sample_element_ids_rel")), hc.OrgID, sampleID)
		if len(sampleElements) == 0 {
			for _, batchID := range batchIDs {
				elements := queryStrings(hc.Context, db, fmt.Sprintf(
					`SELECT right_id FROM %s WHERE org_id = $1 AND left_id = $2`, qtable(hc, "batch_element_ids_rel")), hc.OrgID, batchID)
				for _, elementID := range elements {
					execSQL(hc.Context, db, fmt.Sprintf(
						`INSERT INTO %s (org_id, left_id, right_id) VALUES ($1, $2, $3) ON CONFLICT DO NOTHING`,
						qtable(hc, "sample_element_ids_rel")), hc.OrgID, sampleID, elementID)
				}
			}
		}
		for _, batchID := range batchIDs {
			state := queryString(hc.Context, db,
				fmt.Sprintf(`SELECT state FROM %s WHERE org_id = $1 AND id = $2 AND deleted = false`, qtable(hc, "batches")),
				hc.OrgID, batchID)
			if state != "" && state != "completed" {
				_ = prepareResultsForBatch(ctxWithSkip(hc), batchID)
			}
		}
	}
	syncSampleStates(ctxWithSkip(hc), "")
	return nil
}

func ctxWithSkip(hc engine.HookContext) engine.HookContext {
	hc.Context = withSkipSync(hc.Context)
	return hc
}

func computeSampleMapLatitude(hc engine.HookContext) (any, error) {
	if lat := num(hc.Fields["latitude"]); lat != 0 && lat >= -90 && lat <= 90 {
		return lat, nil
	}
	return sampleBoreholeCoord(hc, "latitude"), nil
}

func computeSampleMapLongitude(hc engine.HookContext) (any, error) {
	if lon := num(hc.Fields["longitude"]); lon != 0 && lon >= -180 && lon <= 180 {
		return lon, nil
	}
	return sampleBoreholeCoord(hc, "longitude"), nil
}

func sampleBoreholeCoord(hc engine.HookContext, column string) float64 {
	db := dbFor(hc)
	boreholeID := effectiveString(hc, "boreholeId")
	if db == nil || boreholeID == "" {
		return 0
	}
	var v float64
	_ = db.QueryRow(hc.Context,
		fmt.Sprintf(`SELECT %s FROM %s WHERE org_id = $1 AND id = $2 AND deleted = false`, qident(column), qtable(hc, "boreholes")),
		hc.OrgID, boreholeID).Scan(&v)
	return v
}

func sampleLogID(hc engine.HookContext) string {
	return effectiveString(hc, "logId")
}

func computeSampleLithology(hc engine.HookContext) (any, error) {
	return sampleLogNameList(hc, "log_rock_ids_rel", "rocks", "name")
}

func computeSampleColor(hc engine.HookContext) (any, error) {
	return sampleLogNameList(hc, "log_color_ids_rel", "colors", "name")
}

func computeSampleAlteration(hc engine.HookContext) (any, error) {
	return sampleLogNameList(hc, "log_alteration_ids_rel", "alterations", "name")
}

func sampleLogNameList(hc engine.HookContext, junction, table, column string) (any, error) {
	db := dbFor(hc)
	logID := sampleLogID(hc)
	if db == nil || logID == "" {
		return "", nil
	}
	rows := queryStrings(hc.Context, db, fmt.Sprintf(`
		SELECT t.%s FROM %s r JOIN %s t ON t.id = r.right_id
		WHERE r.org_id = $1 AND r.left_id = $2 AND t.deleted = false ORDER BY t.sequence, t.id`,
		qident(column), qtable(hc, junction), qtable(hc, table)), hc.OrgID, logID)
	return strings.Join(rows, "، "), nil
}

func computeSampleMineralization(hc engine.HookContext) (any, error) {
	return mineralizationSummary(hc, sampleLogID(hc)), nil
}

func computeSampleIntervalLength(hc engine.HookContext) (any, error) {
	from, to := num(hc.Fields["depthFrom"]), num(hc.Fields["depthTo"])
	if to > from {
		return to - from, nil
	}
	return 0.0, nil
}

func computeSampleRecoveredLength(hc engine.HookContext) (any, error) {
	db := dbFor(hc)
	logID := sampleLogID(hc)
	if db == nil || logID == "" {
		return 0.0, nil
	}
	var recovery float64
	if err := db.QueryRow(hc.Context,
		fmt.Sprintf(`SELECT recovery FROM %s WHERE org_id = $1 AND id = $2 AND deleted = false`, qtable(hc, "logs")),
		hc.OrgID, logID).Scan(&recovery); err != nil {
		return 0.0, nil
	}
	from, to := num(hc.Fields["depthFrom"]), num(hc.Fields["depthTo"])
	if to <= from {
		return 0.0, nil
	}
	return (to - from) * recovery / 100.0, nil
}

func computeSampleRecovery(hc engine.HookContext) (any, error) {
	interval := num(hc.Fields["intervalLength"])
	if interval <= 0 {
		return 0.0, nil
	}
	return num(hc.Fields["recoveredLength"]) / interval * 100.0, nil
}

func computeSampleResultSummary(hc engine.HookContext) (any, error) {
	id := str(hc.Fields["id"])
	if id == "" {
		id = hc.RecordID
	}
	return resultSummarySQL(hc, id), nil
}

func computeSampleResultByBatch(hc engine.HookContext) (any, error) {
	return computeSampleResultSummary(hc)
}

func computeSampleBatchCount(hc engine.HookContext) (any, error) {
	return len(stringIDs(hc.Fields["batchIds"])), nil
}

func resultSummarySQL(hc engine.HookContext, sampleID string) string {
	db := dbFor(hc)
	if db == nil || sampleID == "" {
		return ""
	}
	rows, err := db.Query(hc.Context, fmt.Sprintf(`
		SELECT sr.batch_id, b.code, e.code, sr.value, u.name
		FROM %s sr
		LEFT JOIN %s b ON b.id = sr.batch_id
		LEFT JOIN %s e ON e.id = sr.element_id
		LEFT JOIN %s u ON u.id = sr.unit_id
		WHERE sr.org_id = $1 AND sr.deleted = false AND sr.sample_id = $2
		ORDER BY sr.batch_id NULLS FIRST, e.sequence, sr.id`,
		qtable(hc, "sample_results"), qtable(hc, "batches"), qtable(hc, "elements"), qtable(hc, "units")),
		hc.OrgID, sampleID)
	if err != nil {
		return ""
	}
	defer rows.Close()
	var plain []string
	var batchOrder []string
	batchParts := map[string][]string{}
	batchCodes := map[string]string{}
	for rows.Next() {
		var batchID, batchCode, elementCode, unitName sql.NullString
		var value float64
		if err := rows.Scan(&batchID, &batchCode, &elementCode, &value, &unitName); err != nil {
			continue
		}
		if !elementCode.Valid || strings.TrimSpace(elementCode.String) == "" || value == 0 {
			continue
		}
		text := fmt.Sprintf("%s: %s", strings.TrimSpace(elementCode.String), formatG(value))
		if unitName.Valid && strings.TrimSpace(unitName.String) != "" {
			text += " " + strings.TrimSpace(unitName.String)
		}
		if !batchID.Valid || strings.TrimSpace(batchID.String) == "" {
			plain = append(plain, text)
			continue
		}
		key := strings.TrimSpace(batchID.String)
		if _, ok := batchParts[key]; !ok {
			batchOrder = append(batchOrder, key)
		}
		batchParts[key] = append(batchParts[key], text)
		if batchCode.Valid {
			batchCodes[key] = strings.TrimSpace(batchCode.String)
		}
	}
	var parts []string
	if len(batchOrder) > 0 {
		multi := len(batchOrder) > 1
		for _, key := range batchOrder {
			if len(batchParts[key]) == 0 {
				continue
			}
			text := strings.Join(batchParts[key], "، ")
			if multi && batchCodes[key] != "" {
				text = batchCodes[key] + ": " + text
			}
			parts = append(parts, text)
		}
	}
	if len(plain) > 0 {
		parts = append(parts, strings.Join(plain, "، "))
	}
	return strings.Join(parts, " | ")
}

// ---------------------------------------------------------------- Batch

func batchHooks() engine.Hooks {
	return engine.Hooks{
		BeforeCreate: beforeCreateBatch,
		BeforeUpdate: beforeUpdateBatch,
		AfterCreate:  afterCreateBatch,
		AfterUpdate:  afterUpdateBatch,
		BeforeDelete: beforeDeleteBatch,
		AfterDelete:  afterDeleteBatch,
		Compute: map[string]func(engine.HookContext) (any, error){
			"sampleCount": func(hc engine.HookContext) (any, error) {
				return len(stringIDs(hc.Fields["sampleIds"])), nil
			},
			"showMap": func(hc engine.HookContext) (any, error) {
				return true, nil
			},
		},
	}
}

func beforeCreateBatch(hc engine.HookContext) error {
	if code := str(hc.Fields["code"]); code == "" || code == "/" {
		code, err := nextBatchCode(hc)
		if err != nil {
			return err
		}
		hc.Fields["code"] = code
	}
	return nil
}

func beforeUpdateBatch(hc engine.HookContext) error {
	if state, ok := hc.Fields["state"]; ok {
		target := str(state)
		if target == "submitted" || target == "sent" {
			sampleIDs := stringIDs(hc.Record["sampleIds"])
			if len(sampleIDs) == 0 {
				return fmt.Errorf("a batch requires at least one sample")
			}
			elements := stringIDs(hc.Record["elementIds"])
			if len(elements) == 0 && hc.Models != nil {
				for _, sampleID := range sampleIDs {
					if sample, err := hc.Models.Get(hc.Context, hc.OrgID, "sample", sampleID); err == nil {
						elements = append(elements, stringIDs(sample["elementIds"])...)
					}
				}
			}
			if len(elements) == 0 {
				return fmt.Errorf("requested analysis elements are required")
			}
			// Prepare assay rows only on forward transitions; unwinding a batch
			// (received → sent → submitted) must not recreate deleted results.
			prev := str(hc.Record["state"])
			forward := (target == "submitted" && prev == "draft") ||
				(target == "sent" && (prev == "draft" || prev == "submitted"))
			if forward && hc.Models != nil {
				if err := prepareResultsForBatch(hc, hc.RecordID); err != nil {
					return err
				}
			}
		}
	}
	return nil
}

func beforeDeleteBatch(hc engine.HookContext) error {
	if str(hc.Record["state"]) == "completed" {
		return fmt.Errorf("a completed batch cannot be deleted; rewind it first with returnBatchToReceived (report the lock to the user and ask permission before rewinding)")
	}
	return nil
}

func afterDeleteBatch(hc engine.HookContext) error {
	db := dbFor(hc)
	if db == nil {
		return nil
	}
	execSQL(hc.Context, db, fmt.Sprintf(
		`DELETE FROM %s WHERE org_id = $1 AND left_id = $2`, qtable(hc, "batch_sample_ids_rel")),
		hc.OrgID, hc.RecordID)
	execSQL(hc.Context, db, fmt.Sprintf(
		`DELETE FROM %s WHERE org_id = $1 AND right_id = $2`, qtable(hc, "sample_batch_ids_rel")),
		hc.OrgID, hc.RecordID)
	execSQL(hc.Context, db, fmt.Sprintf(
		`UPDATE %s SET deleted = true, updated_at = NOW() WHERE org_id = $1 AND batch_id = $2 AND deleted = false`,
		qtable(hc, "sample_results")),
		hc.OrgID, hc.RecordID)
	syncSampleStates(hc, "")
	return nil
}

func nextBatchCode(hc engine.HookContext) (string, error) {
	reportDate := str(hc.Fields["reportDate"])
	if reportDate == "" {
		reportDate = todayDate()
	}
	date, err := time.Parse("2006-01-02", reportDate)
	if err != nil {
		date = time.Now()
	}
	jy, jm, jd := gregorianToJalali(date.Year(), int(date.Month()), date.Day())
	prefix := fmt.Sprintf("ANA-%04d%02d%02d-", jy, jm, jd)
	suffixMax := 0
	if hc.Models != nil {
		if batches, err := hc.Models.List(hc.Context, hc.OrgID, "batch"); err == nil {
			for _, batch := range batches {
				code := str(batch["code"])
				if !strings.HasPrefix(code, prefix) {
					continue
				}
				if n, err := strconv.Atoi(strings.TrimPrefix(code, prefix)); err == nil && n > suffixMax {
					suffixMax = n
				}
			}
		}
	}
	return fmt.Sprintf("%s%03d", prefix, suffixMax+1), nil
}

func gregorianToJalali(gy, gm, gd int) (int, int, int) {
	gDM := []int{0, 31, 59, 90, 120, 151, 181, 212, 243, 273, 304, 334}
	jy := 0
	if gy > 1600 {
		jy = 979
		gy -= 1600
	} else {
		gy -= 621
	}
	gy2 := gy
	if gm > 2 {
		gy2 = gy + 1
	}
	days := 365*gy + (gy2+3)/4 - (gy2+99)/100 + (gy2+399)/400 - 80 + gd + gDM[gm-1]
	jy += 33 * (days / 12053)
	days %= 12053
	jy += 4 * (days / 1461)
	days %= 1461
	if days > 365 {
		jy += (days - 1) / 365
		days = (days - 1) % 365
	}
	var jm, jd int
	if days < 186 {
		jm = 1 + days/31
		jd = 1 + days%31
	} else {
		jm = 7 + (days-186)/30
		jd = 1 + (days-186)%30
	}
	return jy, jm, jd
}

func afterCreateBatch(hc engine.HookContext) error {
	if skipSync(hc.Context) {
		return nil
	}
	return batchAfterWrite(hc)
}

func afterUpdateBatch(hc engine.HookContext) error {
	if skipSync(hc.Context) {
		return nil
	}
	if hasAny(hc.Fields, "sampleIds", "elementIds", "state") {
		return batchAfterWrite(hc)
	}
	return nil
}

func batchAfterWrite(hc engine.HookContext) error {
	db := dbFor(hc)
	if db == nil || hc.Models == nil {
		return nil
	}
	batchID := hc.RecordID
	hc.Context = withSkipSync(hc.Context)

	// Mirror batch_sample_ids_rel → sample_batch_ids_rel for this batch.
	execSQL(hc.Context, db, fmt.Sprintf(`DELETE FROM %s WHERE org_id = $1 AND right_id = $2`, qtable(hc, "sample_batch_ids_rel")), hc.OrgID, batchID)
	execSQL(hc.Context, db, fmt.Sprintf(`
		INSERT INTO %s (org_id, left_id, right_id)
		SELECT $1, r.right_id, $2 FROM %s r
		WHERE r.org_id = $1 AND r.left_id = $2
		ON CONFLICT DO NOTHING`,
		qtable(hc, "sample_batch_ids_rel"), qtable(hc, "batch_sample_ids_rel")), hc.OrgID, batchID)

	sampleIDs := queryStrings(hc.Context, db, fmt.Sprintf(
		`SELECT right_id FROM %s WHERE org_id = $1 AND left_id = $2`, qtable(hc, "batch_sample_ids_rel")), hc.OrgID, batchID)
	batchElements := queryStrings(hc.Context, db, fmt.Sprintf(
		`SELECT right_id FROM %s WHERE org_id = $1 AND left_id = $2`, qtable(hc, "batch_element_ids_rel")), hc.OrgID, batchID)

	for _, sampleID := range sampleIDs {
		sampleElements := queryStrings(hc.Context, db, fmt.Sprintf(
			`SELECT right_id FROM %s WHERE org_id = $1 AND left_id = $2`, qtable(hc, "sample_element_ids_rel")), hc.OrgID, sampleID)
		if len(sampleElements) == 0 && len(batchElements) > 0 {
			for _, elementID := range batchElements {
				execSQL(hc.Context, db, fmt.Sprintf(
					`INSERT INTO %s (org_id, left_id, right_id) VALUES ($1, $2, $3) ON CONFLICT DO NOTHING`,
					qtable(hc, "sample_element_ids_rel")), hc.OrgID, sampleID, elementID)
			}
		}
	}
	// Only (re)build assay rows when attachments changed or on forward state
	// transitions, never while unwinding a batch to draft.
	prevState := str(hc.Record["state"])
	nextState := prevState
	if v, ok := hc.Fields["state"]; ok {
		nextState = str(v)
	}
	forwardState := (nextState == "submitted" && prevState == "draft") ||
		(nextState == "sent" && (prevState == "draft" || prevState == "submitted")) ||
		(nextState == "received" && prevState == "sent")
	attachmentsChanged := hasAny(hc.Fields, "sampleIds", "elementIds")
	if nextState != "completed" && (attachmentsChanged || forwardState) {
		if err := prepareResultsForBatch(hc, batchID); err != nil {
			return err
		}
	}
	syncSampleStates(hc, batchID)
	return nil
}

func syncSampleStates(hc engine.HookContext, _ string) {
	db := dbFor(hc)
	if db == nil {
		return
	}
	execSQL(hc.Context, db, fmt.Sprintf(`
		UPDATE %s s SET state = 'in_process', updated_at = NOW()
		WHERE s.org_id = $1 AND s.deleted = false AND s.state NOT IN ('in_process', 'completed')
		  AND EXISTS (SELECT 1 FROM %s sb WHERE sb.org_id = $1 AND sb.left_id = s.id)`,
		qtable(hc, "samples"), qtable(hc, "sample_batch_ids_rel")), hc.OrgID)
	execSQL(hc.Context, db, fmt.Sprintf(`
		UPDATE %s s SET state = 'submitted', updated_at = NOW()
		WHERE s.org_id = $1 AND s.deleted = false AND s.state = 'in_process'
		  AND NOT EXISTS (SELECT 1 FROM %s sb WHERE sb.org_id = $1 AND sb.left_id = s.id)`,
		qtable(hc, "samples"), qtable(hc, "sample_batch_ids_rel")), hc.OrgID)
}

func _ensureSampleElements(hc engine.HookContext, batchID string) {
	db := dbFor(hc)
	if db == nil {
		return
	}
	rows := queryStrings(hc.Context, db, fmt.Sprintf(
		`SELECT right_id FROM %s WHERE org_id = $1 AND left_id = $2`, qtable(hc, "batch_sample_ids_rel")), hc.OrgID, batchID)
	elements := queryStrings(hc.Context, db, fmt.Sprintf(
		`SELECT right_id FROM %s WHERE org_id = $1 AND left_id = $2`, qtable(hc, "batch_element_ids_rel")), hc.OrgID, batchID)
	for _, sampleID := range rows {
		existing := queryStrings(hc.Context, db, fmt.Sprintf(
			`SELECT right_id FROM %s WHERE org_id = $1 AND left_id = $2`, qtable(hc, "sample_element_ids_rel")), hc.OrgID, sampleID)
		if len(existing) > 0 {
			continue
		}
		for _, elementID := range elements {
			execSQL(hc.Context, db, fmt.Sprintf(
				`INSERT INTO %s (org_id, left_id, right_id) VALUES ($1, $2, $3) ON CONFLICT DO NOTHING`,
				qtable(hc, "sample_element_ids_rel")), hc.OrgID, sampleID, elementID)
		}
	}
}

func resultExists(hc engine.HookContext, sampleID, batchID, elementID string) bool {
	db := dbFor(hc)
	if db == nil {
		return false
	}
	var count int
	err := db.QueryRow(hc.Context, fmt.Sprintf(`
		SELECT COUNT(*) FROM %s
		WHERE org_id = $1 AND deleted = false AND sample_id = $2 AND COALESCE(batch_id, '') = $3 AND element_id = $4`,
		qtable(hc, "sample_results")), hc.OrgID, sampleID, batchID, elementID).Scan(&count)
	return err == nil && count > 0
}

func defaultUnitForElement(hc engine.HookContext, elementID string) string {
	db := dbFor(hc)
	if db == nil {
		return ""
	}
	var unitID sql.NullString
	_ = db.QueryRow(hc.Context,
		fmt.Sprintf(`SELECT default_unit_id FROM %s WHERE org_id = $1 AND id = $2 AND deleted = false`, qtable(hc, "elements")),
		hc.OrgID, elementID).Scan(&unitID)
	if !unitID.Valid {
		return ""
	}
	return strings.TrimSpace(unitID.String)
}

func sampleElementIDs(hc engine.HookContext, sampleID string) []string {
	db := dbFor(hc)
	if db == nil {
		return nil
	}
	return queryStrings(hc.Context, db, fmt.Sprintf(
		`SELECT right_id FROM %s WHERE org_id = $1 AND left_id = $2`, qtable(hc, "sample_element_ids_rel")), hc.OrgID, sampleID)
}

func batchElementIDs(hc engine.HookContext, batchID string) []string {
	db := dbFor(hc)
	if db == nil {
		return nil
	}
	return queryStrings(hc.Context, db, fmt.Sprintf(
		`SELECT right_id FROM %s WHERE org_id = $1 AND left_id = $2`, qtable(hc, "batch_element_ids_rel")), hc.OrgID, batchID)
}

func batchElementsForSample(hc engine.HookContext, sampleID, batchID string) []string {
	db := dbFor(hc)
	if db != nil {
		var n int
		_ = db.QueryRow(hc.Context,
			fmt.Sprintf(`SELECT COUNT(*) FROM %s WHERE org_id = $1 AND left_id = $2`, qtable(hc, "sample_batch_ids_rel")),
			hc.OrgID, sampleID).Scan(&n)
		batchEls := batchElementIDs(hc, batchID)
		sampleEls := sampleElementIDs(hc, sampleID)
		if n <= 1 {
			if len(sampleEls) > 0 {
				return sampleEls
			}
			return batchEls
		}
		if len(batchEls) > 0 {
			return batchEls
		}
		return sampleEls
	}
	return sampleElementIDs(hc, sampleID)
}

func prepareResultsForBatch(hc engine.HookContext, batchID string) error {
	if hc.Models == nil {
		return nil
	}
	db := dbFor(hc)
	if db == nil {
		return nil
	}
	sampleIDs := queryStrings(hc.Context, db, fmt.Sprintf(
		`SELECT right_id FROM %s WHERE org_id = $1 AND left_id = $2`, qtable(hc, "batch_sample_ids_rel")), hc.OrgID, batchID)
	ctx := withBypassResultGuard(withSkipSync(hc.Context))
	for _, sampleID := range sampleIDs {
		sampleState := queryString(hc.Context, db,
			fmt.Sprintf(`SELECT state FROM %s WHERE org_id = $1 AND id = $2 AND deleted = false`, qtable(hc, "samples")),
			hc.OrgID, sampleID)
		if sampleState == "completed" {
			continue
		}
		for _, elementID := range batchElementsForSample(hc, sampleID, batchID) {
			if resultExists(hc, sampleID, batchID, elementID) {
				continue
			}
			_, err := hc.Models.Create(writeCtx(ctx), hc.OrgID, hc.UserID, "sample_result", map[string]any{
				"sampleId":  sampleID,
				"batchId":   batchID,
				"elementId": elementID,
				"unitId":    defaultUnitForElement(hc, elementID),
			})
			if err != nil {
				return err
			}
		}
	}
	return nil
}

// ---------------------------------------------------------------- Sample result

func sampleResultHooks() engine.Hooks {
	return engine.Hooks{
		BeforeCreate: beforeWriteSampleResult,
		BeforeUpdate: beforeWriteSampleResult,
		BeforeDelete: beforeDeleteSampleResult,
	}
}

func beforeWriteSampleResult(hc engine.HookContext) error {
	if !bypassResultGuard(hc.Context) {
		if err := guardResultMutation(hc); err != nil {
			return err
		}
	}
	if str(hc.Fields["unitId"]) == "" && hc.Models != nil {
		elementID := str(hc.Fields["elementId"])
		if elementID == "" {
			elementID = str(hc.Record["elementId"])
		}
		if elementID != "" {
			if element, err := hc.Models.Get(hc.Context, hc.OrgID, "element", elementID); err == nil {
				if unitID := str(element["defaultUnitId"]); unitID != "" {
					hc.Fields["unitId"] = unitID
				}
			}
		}
	}
	return nil
}

func beforeDeleteSampleResult(hc engine.HookContext) error {
	if bypassResultGuard(hc.Context) {
		return nil
	}
	if resultParentMissing(hc) {
		// Orphaned results (deleted/missing batch or sample) must stay cleanable.
		return nil
	}
	return guardResultDeletion(hc)
}

// guardResultDeletion locks deleted results only once their parent batch or
// sample is completed. Results on draft/unwound batches stay deletable so a
// wipe can clear stale assay rows before deleting samples.
func guardResultDeletion(hc engine.HookContext) error {
	db := dbFor(hc)
	if db == nil {
		return nil
	}
	batchID := str(hc.Fields["batchId"])
	if batchID == "" {
		batchID = str(hc.Record["batchId"])
	}
	if batchID != "" {
		state := queryString(hc.Context, db,
			fmt.Sprintf(`SELECT state FROM %s WHERE org_id = $1 AND id = $2 AND deleted = false`, qtable(hc, "batches")),
			hc.OrgID, batchID)
		if state == "completed" {
			return fmt.Errorf("analysis results cannot be deleted after the batch is completed; rewind the batch first with returnBatchToReceived (report the lock to the user and ask permission before rewinding)")
		}
	}
	sampleID := str(hc.Fields["sampleId"])
	if sampleID == "" {
		sampleID = str(hc.Record["sampleId"])
	}
	if sampleID != "" {
		state := queryString(hc.Context, db,
			fmt.Sprintf(`SELECT state FROM %s WHERE org_id = $1 AND id = $2 AND deleted = false`, qtable(hc, "samples")),
			hc.OrgID, sampleID)
		if state == "completed" {
			return fmt.Errorf("analysis results cannot be deleted after the sample is completed; rewind the sample first with returnSampleToInProcess (report the lock to the user and ask permission before rewinding)")
		}
	}
	return nil
}

func resultParentMissing(hc engine.HookContext) bool {
	db := dbFor(hc)
	if db == nil {
		return false
	}
	batchID := str(hc.Fields["batchId"])
	if batchID == "" {
		batchID = str(hc.Record["batchId"])
	}
	if batchID != "" {
		state := queryString(hc.Context, db,
			fmt.Sprintf(`SELECT state FROM %s WHERE org_id = $1 AND id = $2 AND deleted = false`, qtable(hc, "batches")),
			hc.OrgID, batchID)
		if state == "" {
			return true
		}
	}
	sampleID := str(hc.Fields["sampleId"])
	if sampleID == "" {
		sampleID = str(hc.Record["sampleId"])
	}
	if sampleID != "" {
		state := queryString(hc.Context, db,
			fmt.Sprintf(`SELECT state FROM %s WHERE org_id = $1 AND id = $2 AND deleted = false`, qtable(hc, "samples")),
			hc.OrgID, sampleID)
		if state == "" {
			return true
		}
	}
	return false
}

func guardResultMutation(hc engine.HookContext) error {
	db := dbFor(hc)
	if db == nil {
		return nil
	}
	batchID := str(hc.Fields["batchId"])
	if batchID == "" {
		batchID = str(hc.Record["batchId"])
	}
	sampleID := str(hc.Fields["sampleId"])
	if sampleID == "" {
		sampleID = str(hc.Record["sampleId"])
	}
	if batchID != "" {
		state := queryString(hc.Context, db,
			fmt.Sprintf(`SELECT state FROM %s WHERE org_id = $1 AND id = $2 AND deleted = false`, qtable(hc, "batches")),
			hc.OrgID, batchID)
		if state == "completed" {
			return fmt.Errorf("analysis results cannot be edited after the batch is completed; rewind the batch first with returnBatchToReceived (report the lock to the user and ask permission before rewinding)")
		}
		if state != "received" {
			return fmt.Errorf("analysis results can only be edited after the batch is received from the laboratory")
		}
		return nil
	}
	if sampleID != "" {
		state := queryString(hc.Context, db,
			fmt.Sprintf(`SELECT state FROM %s WHERE org_id = $1 AND id = $2 AND deleted = false`, qtable(hc, "samples")),
			hc.OrgID, sampleID)
		if state == "completed" {
			return fmt.Errorf("analysis results cannot be edited after the sample is completed; rewind the sample first with returnSampleToInProcess (report the lock to the user and ask permission before rewinding)")
		}
		if state == "in_process" {
			return nil
		}
		received := queryStrings(hc.Context, db, fmt.Sprintf(`
			SELECT 1 FROM %s sb JOIN %s b ON b.id = sb.right_id
			WHERE sb.org_id = $1 AND sb.left_id = $2 AND b.deleted = false AND b.state = 'received' LIMIT 1`,
			qtable(hc, "sample_batch_ids_rel"), qtable(hc, "batches")), hc.OrgID, sampleID)
		if len(received) > 0 {
			return nil
		}
		return fmt.Errorf("analysis results can only be edited after receiving the sample from the laboratory")
	}
	return nil
}

// ---------------------------------------------------------------- Result handlers

func prepareSampleResultsHandler(c engine.HandlerCtx, args map[string]any) (any, error) {
	id := str(args["id"])
	if id == "" {
		return nil, fmt.Errorf("id is required")
	}
	if err := prepareResultsForSample(c, id); err != nil {
		return nil, err
	}
	return c.Models.Get(writeCtx(c.Context), c.OrgID, "sample", id)
}

func prepareBatchResultsHandler(c engine.HandlerCtx, args map[string]any) (any, error) {
	id := str(args["id"])
	if id == "" {
		return nil, fmt.Errorf("id is required")
	}
	hc := engine.HookContext{Context: c.Context, App: c.Spec, OrgID: c.OrgID, UserID: c.UserID, RecordID: id, Models: c.Models, Host: c.Host}
	if err := prepareResultsForBatch(hc, id); err != nil {
		return nil, err
	}
	return c.Models.Get(engine.WithInternal(c.Context), c.OrgID, "batch", id)
}

func prepareResultsForSample(c engine.HandlerCtx, sampleID string) error {
	db := dbFor(engine.HookContext{Context: c.Context, Host: c.Host})
	if db == nil {
		return nil
	}
	hc := engine.HookContext{Context: c.Context, App: c.Spec, OrgID: c.OrgID, UserID: c.UserID, RecordID: sampleID, Models: c.Models, Host: c.Host}
	state := queryString(c.Context, db,
		fmt.Sprintf(`SELECT state FROM %s WHERE org_id = $1 AND id = $2 AND deleted = false`, qtable(hc, "samples")),
		c.OrgID, sampleID)
	if state == "completed" {
		return fmt.Errorf("analysis results cannot be changed after the sample is completed; rewind the sample first with returnSampleToInProcess (report the lock to the user and ask permission before rewinding)")
	}
	ctx := withBypassResultGuard(withSkipSync(c.Context))
	batchIDs := queryStrings(c.Context, db,
		fmt.Sprintf(`SELECT right_id FROM %s WHERE org_id = $1 AND left_id = $2`, qtable(hc, "sample_batch_ids_rel")),
		c.OrgID, sampleID)
	if len(batchIDs) > 0 {
		for _, batchID := range batchIDs {
			batchState := queryString(c.Context, db,
				fmt.Sprintf(`SELECT state FROM %s WHERE org_id = $1 AND id = $2 AND deleted = false`, qtable(hc, "batches")),
				c.OrgID, batchID)
			if batchState == "completed" {
				continue
			}
			for _, elementID := range batchElementsForSample(hc, sampleID, batchID) {
				if resultExists(hc, sampleID, batchID, elementID) {
					continue
				}
				if _, err := c.Models.Create(writeCtx(ctx), c.OrgID, c.UserID, "sample_result", map[string]any{
					"sampleId":  sampleID,
					"batchId":   batchID,
					"elementId": elementID,
					"unitId":    defaultUnitForElement(hc, elementID),
				}); err != nil {
					return err
				}
			}
		}
		return nil
	}
	for _, elementID := range sampleElementIDs(hc, sampleID) {
		if resultExists(hc, sampleID, "", elementID) {
			continue
		}
		if _, err := c.Models.Create(writeCtx(ctx), c.OrgID, c.UserID, "sample_result", map[string]any{
			"sampleId":  sampleID,
			"elementId": elementID,
			"unitId":    defaultUnitForElement(hc, elementID),
		}); err != nil {
			return err
		}
	}
	return nil
}

func sendSamplesForAnalysisHandler(c engine.HandlerCtx, args map[string]any) (any, error) {
	sampleIDs := stringIDs(args["sampleIds"])
	if len(sampleIDs) == 0 {
		return nil, fmt.Errorf("select at least one sample")
	}
	elementIDs := stringIDs(args["elementIds"])
	if len(elementIDs) == 0 {
		return nil, fmt.Errorf("select requested analysis elements")
	}
	ctx := writeCtx(c.Context)
	for _, id := range sampleIDs {
		sample, err := c.Models.Get(ctx, c.OrgID, "sample", id)
		if err != nil {
			return nil, err
		}
		state := str(sample["state"])
		if state != "submitted" && state != "in_process" {
			label := str(sample["code"])
			if label == "" {
				label = id
			}
			switch state {
			case "draft":
				return nil, fmt.Errorf("sample %s is draft; submit it first with submitSample (only submitted or in-process samples can be sent for analysis)", label)
			case "completed":
				return nil, fmt.Errorf("sample %s is completed; rewind it first with returnSampleToInProcess (only submitted or in-process samples can be sent for analysis)", label)
			default:
				return nil, fmt.Errorf("sample %s is %q; only submitted or in-process samples can be sent for analysis", label, state)
			}
		}
	}
	fields := map[string]any{
		"reportDate": args["reportDate"],
		"laboratory": args["laboratory"],
		"notes":      args["notes"],
		"state":      "sent",
		"sampleIds":  sampleIDs,
		"elementIds": elementIDs,
	}
	batch, err := c.Models.Create(ctx, c.OrgID, c.UserID, "batch", fields)
	if err != nil {
		return nil, err
	}
	batchID := str(batch["id"])
	for _, id := range sampleIDs {
		if _, err := c.Models.Update(ctx, c.OrgID, "sample", id, map[string]any{
			"elementIds": elementIDs,
			"state":      "in_process",
		}); err != nil {
			return nil, err
		}
	}
	// Ensure results exist after sample elements are synchronized.
	hc := engine.HookContext{Context: withBypassResultGuard(ctx), App: c.Spec, OrgID: c.OrgID, UserID: c.UserID, RecordID: batchID, Models: c.Models, Host: c.Host}
	if err := prepareResultsForBatch(hc, batchID); err != nil {
		return nil, err
	}
	return c.Models.Get(writeCtx(c.Context), c.OrgID, "batch", batchID)
}

// ---------------------------------------------------------------- Reset draft handlers

func resetSampleDraftHandler(c engine.HandlerCtx, args map[string]any) (any, error) {
	id := str(args["id"])
	sample, err := c.Models.Get(writeCtx(c.Context), c.OrgID, "sample", id)
	if err != nil {
		return nil, err
	}
	state := str(sample["state"])
	if state != "submitted" {
		label := str(sample["code"])
		if label == "" {
			label = id
		}
		return nil, fmt.Errorf("sample %s is %q; only submitted samples can be reset to draft (use returnSampleToInProcess for completed or returnSampleToSubmitted for in_process first)", label, state)
	}
	if len(stringIDs(sample["batchIds"])) > 0 {
		return nil, fmt.Errorf("sample %s is attached to an analysis batch; remove or delete the batch before resetting it to draft", str(sample["code"]))
	}
	return c.Models.Update(writeCtx(c.Context), c.OrgID, "sample", id, map[string]any{"state": "draft"})
}

func returnSampleToDraftHandler(c engine.HandlerCtx, args map[string]any) (any, error) {
	id := str(args["id"])
	sample, err := c.Models.Get(writeCtx(c.Context), c.OrgID, "sample", id)
	if err != nil {
		return nil, err
	}
	state := str(sample["state"])
	if state != "submitted" {
		label := str(sample["code"])
		if label == "" {
			label = id
		}
		return nil, fmt.Errorf("sample %s is %q; only submitted samples can be returned to draft (use returnSampleToInProcess then returnSampleToSubmitted first)", label, state)
	}
	return c.Models.Update(writeCtx(c.Context), c.OrgID, "sample", id, map[string]any{
		"state":    "draft",
		"batchIds": []string{},
	})
}
