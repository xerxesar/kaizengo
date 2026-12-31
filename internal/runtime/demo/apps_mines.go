package demo

import "fmt"

func demoBoreholeKey(i int) string { return fmt.Sprintf("borehole-%03d", i) }
func demoBoreholeID(e *env, i int) string {
	return e.id("mines", "borehole", demoBoreholeKey(i))
}
func demoLogKey(i int) string { return fmt.Sprintf("log-%03d", i) }
func demoDrillingKey(i int) string {
	return fmt.Sprintf("drilling-%03d", i)
}
func demoSampleKey(i int) string { return fmt.Sprintf("sample-%03d", i) }
func demoBatchKey(i int) string  { return fmt.Sprintf("batch-%03d", i) }

func seedMines(e *env) error {
	// Catalogs.
	unitNames := []string{"grams", "percent", "ppm", "ppb", "kilograms", "tonnes"}
	unitIDs := make([]string, 0, len(unitNames))
	for i, name := range unitNames {
		id, err := e.ensure("mines", "unit", fmt.Sprintf("unit-%03d", i), map[string]any{
			"name": fmt.Sprintf("Demo %s %02d", name, i+1), "sequence": i + 1, "active": true,
		})
		if err != nil {
			return err
		}
		unitIDs = append(unitIDs, id)
	}

	elementNames := []string{"Copper", "Gold", "Silver", "Zinc", "Lead", "Molybdenum", "Nickel", "Cobalt", "Iron", "Manganese", "Arsenic", "Sulfur"}
	elementSymbols := []string{"Cu", "Au", "Ag", "Zn", "Pb", "Mo", "Ni", "Co", "Fe", "Mn", "As", "S"}
	elementCount := e.count(6)
	elementIDs := make([]string, 0, elementCount)
	for i := 0; i < elementCount; i++ {
		id, err := e.ensure("mines", "element", fmt.Sprintf("element-%03d", i), map[string]any{
			"code":          fmt.Sprintf("DEMO-%s-EL-%02d", e.orgTag, i+1),
			"name":          fmt.Sprintf("Demo %s %02d", e.pick(elementNames, i), i+1),
			"defaultUnitId": unitIDs[i%len(unitIDs)],
			"sequence":      i + 1,
			"active":        true,
		})
		if err != nil {
			return err
		}
		elementIDs = append(elementIDs, id)
	}
	_ = elementSymbols

	samplingTypeCount := e.count(2)
	samplingTypeIDs := make([]string, 0, samplingTypeCount)
	drillingTypeID, surfaceTypeID := "", ""
	for i := 0; i < samplingTypeCount; i++ {
		category := "drilling"
		if i%2 == 1 {
			category = "surface"
		}
		id, err := e.ensure("mines", "sampling_type", fmt.Sprintf("sampling-type-%03d", i), map[string]any{
			"name":     fmt.Sprintf("Demo %s Sampling %02d", category, i+1),
			"category": category,
			"code":     fmt.Sprintf("DEMO-%s-ST-%02d", e.orgTag, i+1),
			"sequence": i + 1,
			"active":   true,
		})
		if err != nil {
			return err
		}
		samplingTypeIDs = append(samplingTypeIDs, id)
		if category == "drilling" && drillingTypeID == "" {
			drillingTypeID = id
		}
		if category == "surface" && surfaceTypeID == "" {
			surfaceTypeID = id
		}
	}
	if drillingTypeID == "" {
		drillingTypeID = samplingTypeIDs[0]
	}
	if surfaceTypeID == "" {
		surfaceTypeID = samplingTypeIDs[0]
	}

	originCount := e.count(2)
	originIDs := make([]string, 0, originCount)
	for i := 0; i < originCount; i++ {
		id, err := e.ensure("mines", "sample_origin", fmt.Sprintf("sample-origin-%03d", i), map[string]any{
			"name": fmt.Sprintf("Demo Sample Origin %02d", i+1), "sequence": i + 1, "active": true,
		})
		if err != nil {
			return err
		}
		originIDs = append(originIDs, id)
	}

	rockCount := e.count(8)
	rockIDs := make([]string, 0, rockCount)
	rockNames := []string{"Granite", "Basalt", "Andesite", "Dacite", "Limestone", "Sandstone", "Quartzite", "Schist"}
	for i := 0; i < rockCount; i++ {
		id, err := e.ensure("mines", "rock", fmt.Sprintf("rock-%03d", i), map[string]any{
			"code":   fmt.Sprintf("DEMO-%s-RK-%02d", e.orgTag, i+1),
			"name":   fmt.Sprintf("Demo %s %02d", e.pick(rockNames, i), i+1),
			"active": true,
		})
		if err != nil {
			return err
		}
		rockIDs = append(rockIDs, id)
	}

	veinletCount := e.count(5)
	veinletIDs := make([]string, 0, veinletCount)
	for i := 0; i < veinletCount; i++ {
		id, err := e.ensure("mines", "veinlet", fmt.Sprintf("veinlet-%03d", i), map[string]any{
			"name": fmt.Sprintf("Demo Veinlet %02d", i+1), "shortName": fmt.Sprintf("DV-%02d", i+1), "active": true,
		})
		if err != nil {
			return err
		}
		veinletIDs = append(veinletIDs, id)
	}

	alterationCount := e.count(5)
	alterationIDs := make([]string, 0, alterationCount)
	for i := 0; i < alterationCount; i++ {
		id, err := e.ensure("mines", "alteration", fmt.Sprintf("alteration-%03d", i), map[string]any{
			"name": fmt.Sprintf("Demo Alteration %02d", i+1), "shortName": fmt.Sprintf("DA-%02d", i+1), "active": true,
		})
		if err != nil {
			return err
		}
		alterationIDs = append(alterationIDs, id)
	}

	mineralCount := e.count(8)
	mineralIDs := make([]string, 0, mineralCount)
	mineralNames := []string{"Chalcopyrite", "Pyrite", "Galena", "Sphalerite", "Bornite", "Molybdenite", "Magnetite", "Hematite"}
	for i := 0; i < mineralCount; i++ {
		id, err := e.ensure("mines", "mineral", fmt.Sprintf("mineral-%03d", i), map[string]any{
			"code":   fmt.Sprintf("DEMO-%s-MN-%02d", e.orgTag, i+1),
			"name":   fmt.Sprintf("Demo %s %02d", e.pick(mineralNames, i), i+1),
			"active": true,
		})
		if err != nil {
			return err
		}
		mineralIDs = append(mineralIDs, id)
	}

	colorCount := e.count(5)
	colorIDs := make([]string, 0, colorCount)
	for i := 0; i < colorCount; i++ {
		id, err := e.ensure("mines", "color", fmt.Sprintf("color-%03d", i), map[string]any{
			"name": fmt.Sprintf("Demo Color %02d", i+1), "shortName": fmt.Sprintf("DC-%02d", i+1), "active": true,
		})
		if err != nil {
			return err
		}
		colorIDs = append(colorIDs, id)
	}

	// Boreholes.
	boreholeCount := e.count(20)
	boreholeIDs := make([]string, 0, boreholeCount)
	boreholeStates := []string{"draft", "draft", "submitted", "in_progress", "completed", "completed", "draft", "in_progress"}
	holeTypes := []string{"core", "powder"}
	coreDiameters := []string{"NQ", "HQ", "PQ"}
	coordSystems := []string{"32639", "32638", "32640"}
	userCount := e.count(8)
	for i := 0; i < boreholeCount; i++ {
		driller := demoUserID(e, i%userCount)
		helpers := []string{demoUserID(e, (i+1)%userCount), demoUserID(e, (i+2)%userCount)}
		experts := []string{demoUserID(e, (i+3)%userCount)}
		capacity := 25 + (i%10)*10
		depth := float64(60 + (i%12)*20)
		lat := 35.20 + float64(i%20)*0.03
		lon := 51.00 + float64(i%20)*0.04
		fields := map[string]any{
			"code":                fmt.Sprintf("DEMO-%s-BH-%04d", e.orgTag, i+1),
			"name":                fmt.Sprintf("DEMO-%s-BHN-%04d", e.orgTag, i+1),
			"holeType":            e.pick(holeTypes, i),
			"drillerId":           driller,
			"assistantDrillerIds": helpers,
			"expertIds":           experts,
			"showPeople":          i%4 == 0,
			"coordFormat":         e.pick([]string{"latlon", "utm"}, i),
			"coordSystem":         e.pick(coordSystems, i),
			"latitude":            lat,
			"longitude":           lon,
			"xCollar":             500000 + i*125,
			"yCollar":             3950000 + i*220,
			"zCollar":             1200 + i*12,
			"mapLatitude":         lat,
			"mapLongitude":        lon,
			"dateStart":           e.date(i * 2),
			"dateEnd":             e.date(i*2 + capacity/10),
			"depth":               depth,
			"azimuth":             float64((i * 37) % 360),
			"dip":                 float64(45 + (i*7)%45),
			"diameterMm":          float64(76 + (i%4)*13),
			"coreDiameter":        e.pick(coreDiameters, i),
			"notes":               fmt.Sprintf("Demo borehole %02d: exploration hole with assay and geology review notes.", i+1),
			"state":               e.pick(boreholeStates, i),
			"projectId":           e.id("identity", "project", demoProjectKey(i%e.count(6))),
		}
		id, err := e.ensure("mines", "borehole", demoBoreholeKey(i), fields)
		if err != nil {
			return err
		}
		boreholeIDs = append(boreholeIDs, id)
	}

	// Logs (with inline mineralization entries; hooks create log_mineralization rows).
	logCount := e.count(20)
	logIDs := make([]string, 0, logCount)
	for i := 0; i < logCount; i++ {
		boreholeID := boreholeIDs[i%len(boreholeIDs)]
		mineralA := mineralIDs[i%len(mineralIDs)]
		mineralB := mineralIDs[(i+1)%len(mineralIDs)]
		meterFrom := float64((i % 8) * 6)
		meterTo := meterFrom + 6
		fields := map[string]any{
			"boreholeId":    boreholeID,
			"sequence":      i + 1,
			"run":           (i % 5) + 1,
			"meterFrom":     meterFrom,
			"meterTo":       meterTo,
			"rockIds":       []string{rockIDs[i%len(rockIDs)]},
			"veinletIds":    []string{veinletIDs[i%len(veinletIDs)]},
			"alterationIds": []string{alterationIDs[i%len(alterationIDs)]},
			"colorIds":      []string{colorIDs[i%len(colorIDs)]},
			"mineralizationEntries": e.json([]map[string]any{
				{"mineralId": mineralA, "level": e.pick([]string{"v", "l", "h"}, i)},
				{"mineralId": mineralB, "level": e.pick([]string{"v-l", "l-h"}, i)},
			}),
			"recovery":            float64(80 + i%18),
			"rqd":                 float64(60 + i%35),
			"box":                 fmt.Sprintf("%02d", (i%20)+1),
			"drillingDate":        e.date(i),
			"drillerId":           demoUserID(e, i%userCount),
			"assistantDrillerIds": []string{demoUserID(e, (i+1)%userCount)},
			"expertIds":           []string{demoUserID(e, (i+2)%userCount)},
		}
		id, err := e.ensure("mines", "log", demoLogKey(i), fields)
		if err != nil {
			return err
		}
		logIDs = append(logIDs, id)
	}

	// Drillings, lines, stops.
	drillingCount := e.count(8)
	drillingIDs := make([]string, 0, drillingCount)
	for i := 0; i < drillingCount; i++ {
		b1 := boreholeIDs[(i*2)%len(boreholeIDs)]
		b2 := boreholeIDs[(i*2+1)%len(boreholeIDs)]
		l1 := logIDs[(i*2)%len(logIDs)]
		l2 := logIDs[(i*2+1)%len(logIDs)]
		id, err := e.ensure("mines", "drilling", demoDrillingKey(i), map[string]any{
			"name":                fmt.Sprintf("DEMO-%s-DR-%04d", e.orgTag, i+1),
			"reportDate":          e.date(i),
			"equipment":           e.pick([]string{"Rig A", "Rig B", "Rig C"}, i),
			"shiftType":           e.pick([]string{"day", "night"}, i),
			"drillerId":           demoUserID(e, i%userCount),
			"assistantDrillerIds": []string{demoUserID(e, (i+1)%userCount)},
			"boreholeIds":         []string{b1, b2},
			"logIds":              []string{l1, l2},
			"notes":               fmt.Sprintf("Demo drilling campaign %02d", i+1),
		})
		if err != nil {
			return err
		}
		drillingIDs = append(drillingIDs, id)
	}
	lineCount := e.count(16)
	for i := 0; i < lineCount; i++ {
		drillingID := drillingIDs[i%len(drillingIDs)]
		boreholeID := boreholeIDs[i%len(boreholeIDs)]
		start := float64((i % 6) * 10)
		_, err := e.ensure("mines", "drilling_line", fmt.Sprintf("drilling-line-%03d", i), map[string]any{
			"drillingId": drillingID,
			"boreholeId": boreholeID,
			"meterStart": start,
			"meterEnd":   start + 25,
		})
		if err != nil {
			return err
		}
	}
	stopCount := e.count(10)
	stopTypes := []string{"WEATHER_CONDITIONS", "BLAST_OPERATION", "FUEL_SHORTAGE"}
	for i := 0; i < stopCount; i++ {
		_, err := e.ensure("mines", "stop", fmt.Sprintf("stop-%03d", i), map[string]any{
			"drillingId":  drillingIDs[i%len(drillingIDs)],
			"stopType":    e.pick(stopTypes, i),
			"startTime":   float64((i % 8) + 1),
			"endTime":     float64((i % 8) + 2),
			"description": fmt.Sprintf("Demo stop %02d: operational delay", i+1),
		})
		if err != nil {
			return err
		}
	}

	// Samples: even indices are planned drilling samples in process for assays;
	// odd indices are surface samples.
	sampleCount := e.count(20)
	sampleIDs := make([]string, 0, sampleCount)
	plannedSampleIDs := make([]string, 0, sampleCount/2+1)
	for i := 0; i < sampleCount; i++ {
		drillingSample := i%2 == 0
		fields := map[string]any{
			"code":       fmt.Sprintf("DEMO-%s-S-%04d", e.orgTag, i+1),
			"reportDate": e.date(i),
			"state":      "in_process",
			"attachmentIds": []string{
				e.id("maps", "attachment", fmt.Sprintf("attachment-%03d", i%e.count(10))),
			},
			"elementIds": []string{elementIDs[i%len(elementIDs)], elementIDs[(i+1)%len(elementIDs)]},
			"notes":      fmt.Sprintf("Demo sample %02d for assay benchmark", i+1),
		}
		if drillingSample {
			fields["samplingTypeId"] = drillingTypeID
			fields["logId"] = logIDs[(i/2)%len(logIDs)]
			fields["coreFraction"] = e.pick([]string{"full", "half", "quarter"}, i)
		} else {
			fields["samplingTypeId"] = surfaceTypeID
			fields["originId"] = originIDs[i%len(originIDs)]
			fields["place"] = fmt.Sprintf("Demo Pit %02d", (i%7)+1)
			fields["latitude"] = 35.20 + float64(i%10)*0.02
			fields["longitude"] = 51.00 + float64(i%10)*0.03
			fields["state"] = e.pick([]string{"draft", "submitted", "completed"}, i)
		}
		id, err := e.ensure("mines", "sample", demoSampleKey(i), fields)
		if err != nil {
			return err
		}
		sampleIDs = append(sampleIDs, id)
		if drillingSample {
			plannedSampleIDs = append(plannedSampleIDs, id)
		}
	}

	// Batches: received batches hold assay results; other statuses are display data.
	batchCount := e.count(6)
	batchIDs := make([]string, 0, batchCount)
	for i := 0; i < batchCount; i++ {
		state := "received"
		if i%3 == 1 {
			state = e.pick([]string{"draft", "submitted", "sent"}, i)
		} else if i%3 == 2 {
			state = "completed"
		}
		sampleStart := 0
		if len(plannedSampleIDs) > 0 {
			sampleStart = (i * len(plannedSampleIDs)) / batchCount
		}
		attached := make([]string, 0, 3)
		for j := 0; j < 3 && len(plannedSampleIDs) > 0; j++ {
			attached = append(attached, plannedSampleIDs[(sampleStart+j)%len(plannedSampleIDs)])
		}
		elements := []string{elementIDs[i%len(elementIDs)], elementIDs[(i+1)%len(elementIDs)]}
		companyID := e.id("identity", "company", demoCompanyKey(i%e.count(4)))
		id, err := e.ensure("mines", "batch", demoBatchKey(i), map[string]any{
			"code":                  fmt.Sprintf("DEMO-%s-BATCH-%04d", e.orgTag, i+1),
			"reportDate":            e.date(i + 30),
			"laboratory":            fmt.Sprintf("Demo Laboratory %02d", (i%3)+1),
			"laboratoryId":          companyID,
			"companyId":             companyID,
			"elementIds":            elements,
			"analysisAttachmentIds": []string{e.id("maps", "attachment", fmt.Sprintf("attachment-%03d", i%e.count(10)))},
			"sampleIds":             attached,
			"state":                 state,
			"notes":                 fmt.Sprintf("Demo analysis batch %02d", i+1),
		})
		if err != nil {
			return err
		}
		batchIDs = append(batchIDs, id)
	}

	// The batch hooks create sample_results rows for attached samples (zeros).
	// Fill deterministic assay values on those rows instead of adding duplicate
	// result rows for the same sample/batch/element combination.
	if err := fillDemoAssayValues(e, batchIDs, unitIDs); err != nil {
		return err
	}

	// Mark a subset of assayed samples completed after their results exist.
	for i, sampleID := range plannedSampleIDs {
		if i%3 == 0 {
			_ = e.update("mines", "sample", sampleID, map[string]any{"state": "completed"})
		}
	}

	e.note("seeded demo mines catalogs, boreholes, drillings, logs, samples, batches, and assay results")
	return nil
}

func fillDemoAssayValues(e *env, batchIDs []string, unitIDs []string) error {
	if len(batchIDs) == 0 {
		return nil
	}
	db, err := e.db()
	if err != nil {
		return nil
	}
	schema := engineAppSchema(e, "mines")
	if schema == "" {
		schema = "mines"
	}
	rows, err := db.Pool().Query(e.ctx,
		fmt.Sprintf(`SELECT id FROM %s.%s WHERE org_id = $1 AND batch_id = ANY($2) AND deleted = false ORDER BY id`,
			quoteIdent(schema), quoteIdent("sample_results")),
		e.orgID, batchIDs)
	if err != nil {
		return fmt.Errorf("mines.sample_results lookup: %w", err)
	}
	var ids []string
	for rows.Next() {
		var id string
		if err := rows.Scan(&id); err != nil {
			rows.Close()
			return err
		}
		ids = append(ids, id)
	}
	rows.Close()
	if err := rows.Err(); err != nil {
		return err
	}
	for i, id := range ids {
		value := float64(10+(i*7)%180) / 10
		var unitID any
		if len(unitIDs) > 0 {
			unitID = unitIDs[i%len(unitIDs)]
		}
		if _, err := db.Pool().Exec(e.ctx,
			fmt.Sprintf(`UPDATE %s.%s SET value = $1, unit_id = COALESCE(unit_id, $2) WHERE id = $3`,
				quoteIdent(schema), quoteIdent("sample_results")),
			value, unitID, id); err != nil {
			return fmt.Errorf("mines.sample_results value update: %w", err)
		}
	}
	return nil
}
