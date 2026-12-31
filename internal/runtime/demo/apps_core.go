package demo

import (
	"context"
	"fmt"
	"os"
	"strings"

	"kaizengo/internal/platform/workflow"
	"kaizengo/internal/runtime/engine"
)

type passwordSetter interface {
	SetPassword(ctx context.Context, userID, password string) error
}

func seedAuth(e *env) error {
	raw, ok := e.host.Lookup("auth")
	if !ok {
		e.note("auth service unavailable; skipped demo credentials")
		return nil
	}
	setter, ok := raw.(passwordSetter)
	if !ok {
		e.note("auth service does not expose password changes; skipped demo credentials")
		return nil
	}
	n := e.factor * 2
	if max := e.count(8); n > max {
		n = max
	}
	set := 0
	for i := 0; i < n; i++ {
		userID := demoUserID(e, i)
		if userID == "" {
			continue
		}
		exists, err := credentialExists(e, userID)
		if err != nil {
			return err
		}
		if exists {
			e.existing++
			continue
		}
		if err := setter.SetPassword(e.ctx, userID, "demo12345"); err != nil {
			return fmt.Errorf("auth.set-password user %02d: %w", i+1, err)
		}
		e.created++
		set++
	}
	if set > 0 {
		e.note(fmt.Sprintf("demo users 01-%02d can sign in with password demo12345", n))
	} else {
		e.note("demo user credentials already present")
	}
	return nil
}

func credentialExists(e *env, userID string) (bool, error) {
	db, err := e.db()
	if err != nil {
		return false, nil
	}
	schema := engineAppSchema(e, "auth")
	if schema == "" {
		schema = "auth"
	}
	var exists bool
	err = db.Pool().QueryRow(e.ctx, fmt.Sprintf(
		`SELECT EXISTS (SELECT 1 FROM %s.%s WHERE user_id = $1)`,
		quoteIdent(schema), quoteIdent("credentials")), userID).Scan(&exists)
	return exists, err
}

func seedPreferences(e *env) error {
	db, err := e.db()
	if err != nil {
		e.note("postgres unavailable; skipped preferences rows")
		return nil
	}
	schema := strings.TrimSpace(engineAppSchema(e, "preferences"))
	if schema == "" {
		schema = "preferences"
	}
	count := e.count(4)
	locales := []string{"en", "fa", "en", "en"}
	menus := []string{"top", "side", "top", "top"}
	themes := []string{"modern-dark", "modern-light", "modern-dark", "modern-light"}
	inserted := 0
	for i := 0; i < count; i++ {
		userID := demoUserID(e, i)
		if userID == "" {
			continue
		}
		tag, err := db.Pool().Exec(e.ctx, fmt.Sprintf(`
			INSERT INTO %s.%s (org_id, user_id, locale, menu_display, theme, updated_at)
			VALUES ($1, $2, $3, $4, $5, now())
			ON CONFLICT (org_id, user_id) DO NOTHING`,
			quoteIdent(schema), quoteIdent("user_preferences")),
			e.orgID, userID, locales[i%len(locales)], menus[i%len(menus)], themes[i%len(themes)])
		if err != nil {
			return fmt.Errorf("preferences.user_preferences %02d: %w", i+1, err)
		}
		if tag.RowsAffected() > 0 {
			e.created++
			inserted++
		} else {
			e.existing++
		}
	}
	if inserted > 0 {
		e.note(fmt.Sprintf("seeded %d preference rows", inserted))
	} else {
		e.note("preference rows already present")
	}
	return nil
}

func engineAppSchema(e *env, appName string) string {
	if e == nil || e.host == nil {
		return ""
	}
	if app, ok := engine.AppFromHost(e.host, appName); ok {
		if spec := app.Spec(); strings.TrimSpace(spec.Schema) != "" {
			return spec.Schema
		}
	}
	if raw := strings.TrimSpace(os.Getenv("KaizenGo_" + strings.ToUpper(appName) + "_SCHEMA")); raw != "" {
		return raw
	}
	return ""
}

func quoteIdent(name string) string {
	return `"` + strings.ReplaceAll(name, `"`, `""`) + `"`
}

func seedHome(e *env) error {
	db, err := e.db()
	if err != nil {
		e.note("postgres unavailable; skipped home inbox rows")
		return nil
	}
	store, err := workflow.OpenStore(e.ctx, db.Pool())
	if err != nil {
		e.note("workflow store unavailable; skipped home inbox rows")
		return nil
	}
	notifications := e.count(20)
	statuses := []string{"normal", "info", "warning", "critical"}
	kinds := []string{"notify", "duty", "workflow", "system"}
	for i := 0; i < notifications; i++ {
		id := e.id("home", "notification", fmt.Sprintf("notification-%03d", i))
		exists, err := notificationExists(e, "workflow_notification", id)
		if err != nil {
			return err
		}
		if exists {
			e.existing++
			continue
		}
		runIdx := i % e.count(8)
		reqID := demoPurchaseRequestID(e, i%15)
		if err := store.Notify(e.ctx, workflow.Notification{
			ID:        id,
			OrgID:     e.orgID,
			UserID:    e.userID,
			RunID:     demoRunID(e, runIdx),
			StepKey:   "inventoryQc",
			Kind:      e.pick(kinds, i),
			Status:    e.pick(statuses, i),
			Audience:  "role:admin",
			Message:   fmt.Sprintf("Demo notification %02d: purchase request approval status update", i+1),
			Links:     []workflow.RecordLink{{App: "procure", Model: "purchase_request", ID: reqID, Label: fmt.Sprintf("Demo Purchase Request %02d", (i%15)+1)}},
			Read:      i%3 == 0,
			CreatedAt: e.nowOffset(i),
		}); err != nil {
			return fmt.Errorf("home.notification %02d: %w", i+1, err)
		}
		e.created++
	}
	mails := e.count(12)
	subjects := []string{
		"Demo weekly mining progress report",
		"Purchase request awaiting approval",
		"Assay batch ready for review",
		"Site safety inspection summary",
		"Monthly inventory reconciliation",
	}
	for i := 0; i < mails; i++ {
		id := e.id("home", "mail", fmt.Sprintf("mail-%03d", i))
		exists, err := notificationExists(e, "workflow_mail", id)
		if err != nil {
			return err
		}
		if exists {
			e.existing++
			continue
		}
		if err := store.SaveMail(e.ctx, workflow.Mail{
			ID:        id,
			OrgID:     e.orgID,
			UserID:    e.userID,
			RunID:     demoRunID(e, i%e.count(8)),
			Subject:   fmt.Sprintf("%s #%02d", e.pick(subjects, i), i+1),
			Body:      fmt.Sprintf("This is a seeded demo mail body for benchmark scenario %02d. It references borehole BHN-%04d and purchase request PR-%02d.", i+1, (i%15)+1, (i%15)+1),
			Read:      i%2 == 0,
			CreatedAt: e.nowOffset(i + 3),
		}); err != nil {
			return fmt.Errorf("home.mail %02d: %w", i+1, err)
		}
		e.created++
	}
	e.note("seeded demo home inbox notifications and mail")
	return nil
}

func seedAI(e *env) error {
	sessions := e.count(8)
	for i := 0; i < sessions; i++ {
		messages := e.json([]map[string]any{
			{"role": "user", "content": fmt.Sprintf("Show me borehole BH-%04d details", (i%15)+1)},
			{"role": "assistant", "content": fmt.Sprintf("Demo session %02d response about sample status and assay results.", i+1)},
		})
		_, err := e.ensure("ai", "session", fmt.Sprintf("session-%03d", i), map[string]any{
			"title":        fmt.Sprintf("Demo AI session %02d — mining data review", i+1),
			"messages":     messages,
			"messageCount": 2,
		})
		if err != nil {
			return err
		}
	}
	memories := e.count(12)
	keys := []string{"preferred_language", "report_style", "favorite_site", "default_currency", "review_style"}
	for i := 0; i < memories; i++ {
		_, err := e.ensure("ai", "memory", fmt.Sprintf("memory-%03d", i), map[string]any{
			"key":   fmt.Sprintf("demo.%s.%02d", e.pick(keys, i), i+1),
			"value": fmt.Sprintf("Demo memory value %02d for assistant personalization benchmarking.", i+1),
		})
		if err != nil {
			return err
		}
	}
	e.note("seeded demo AI sessions and memories")
	return nil
}

func seedHelloSpec(e *env) error {
	topics := e.count(4)
	tagCount := e.count(8)
	topicIDs := make([]string, 0, topics)
	tagIDs := make([]string, 0, tagCount)
	for i := 0; i < topics; i++ {
		id, err := e.ensure("hellospec", "topic", fmt.Sprintf("topic-%03d", i), map[string]any{
			"name": fmt.Sprintf("Demo Topic %s %02d", e.orgTag, i+1),
		})
		if err != nil {
			return err
		}
		topicIDs = append(topicIDs, id)
	}
	for i := 0; i < tagCount; i++ {
		id, err := e.ensure("hellospec", "tag", fmt.Sprintf("tag-%03d", i), map[string]any{
			"name": fmt.Sprintf("Demo Tag %s %02d", e.orgTag, i+1),
		})
		if err != nil {
			return err
		}
		tagIDs = append(tagIDs, id)
	}
	greetings := e.count(50)
	moods := []string{"happy", "neutral", "formal"}
	messages := []string{
		"Hello, welcome to the KaizenGo demo workspace",
		"Hello, please review the latest borehole progress",
		"Hello, the assay results are ready for inspection",
		"Hello, purchase request approval is pending",
		"Hello, the weekly operations report was published",
	}
	for i := 0; i < greetings; i++ {
		tagRefs := []string{tagIDs[i%len(tagIDs)]}
		if len(tagIDs) > 1 {
			tagRefs = append(tagRefs, tagIDs[(i+1)%len(tagIDs)])
		}
		_, err := e.ensure("hellospec", "greeting", fmt.Sprintf("greeting-%03d", i), map[string]any{
			"message":      fmt.Sprintf("%s (demo %02d)", e.pick(messages, i), i+1),
			"mood":         e.pick(moods, i),
			"internalNote": fmt.Sprintf("Seeded benchmark greeting %02d", i+1),
			"topicId":      topicIDs[i%len(topicIDs)],
			"tagIds":       tagRefs,
		})
		if err != nil {
			return err
		}
	}
	e.note("seeded demo topics, tags, and greetings")
	return nil
}

func seedInventory(e *env) error {
	count := e.count(25)
	kinds := []string{"product", "product", "service"}
	units := []string{"pcs", "kg", "box", "L", "hr", "set"}
	items := []string{
		"Safety Helmet", "Drill Bit Set", "Core Tray", "Sample Bag", "PPE Gloves",
		"Geological Hammer", "Assay Reagent", "Water Pump", "Diesel Fuel", "Survey Pick",
		"Core Marker", "Field Notebook", "GPS Unit", "Camp Stove", "Solar Charger",
		"Drilling Mud", "PVC Casing", "Core Box", "Safety Boots", "First Aid Kit",
		"Field Radio", "Sample Tag", "Lithium Battery", "Tent", "Transport Truck",
	}
	for i := 0; i < count; i++ {
		name := fmt.Sprintf("Demo %s %s", e.pick(items, i), e.seq(i))
		_, err := e.ensure("inventory", "catalog_item", demoCatalogItemKey(i), map[string]any{
			"code":        fmt.Sprintf("DEMO-%s-CAT-%04d", e.orgTag, i+1),
			"name":        name,
			"kind":        e.pick(kinds, i),
			"unit":        e.pick(units, i),
			"description": fmt.Sprintf("Seeded demo catalog item %02d for procurement benchmarks.", i+1),
			"active":      i%9 != 0,
		})
		if err != nil {
			return err
		}
	}
	drafts := e.count(8)
	for i := 0; i < drafts; i++ {
		_, err := e.ensure("inventory", "receipt_draft", fmt.Sprintf("receipt-draft-%03d", i), map[string]any{
			"requestId": demoPurchaseRequestID(e, i%15),
			"title":     fmt.Sprintf("Demo Receipt Draft %02d for purchase order", i+1),
		})
		if err != nil {
			return err
		}
	}
	e.note("seeded demo inventory catalog and receipt drafts")
	return nil
}

func demoCatalogItemKey(i int) string { return fmt.Sprintf("catalog-item-%03d", i) }

func seedBilling(e *env) error {
	count := e.count(12)
	for i := 0; i < count; i++ {
		_, err := e.ensure("billing", "invoice_draft", fmt.Sprintf("invoice-draft-%03d", i), map[string]any{
			"requestId": demoPurchaseRequestID(e, i%15),
			"title":     fmt.Sprintf("Demo Invoice Draft %02d for purchase order", i+1),
			"amount":    500 + (i%12)*1250,
		})
		if err != nil {
			return err
		}
	}
	e.note("seeded demo invoice drafts")
	return nil
}

func seedMaps(e *env) error {
	count := e.count(10)
	shapes := []string{"circle", "square", "triangle", "diamond", "cross", "pin"}
	kinds := []string{"points", "points", "image"}
	for i := 0; i < count; i++ {
		kind := e.pick(kinds, i)
		data := ""
		if kind == "points" {
			data = e.json(map[string]any{
				"type": "FeatureCollection",
				"features": []map[string]any{{
					"type": "Feature",
					"geometry": map[string]any{
						"type":        "Point",
						"coordinates": []float64{51.30 + float64(i)*0.01, 35.70 + float64(i)*0.01},
					},
					"properties": map[string]any{"name": fmt.Sprintf("Demo Point %02d", i+1)},
				}},
			})
		} else {
			data = fmt.Sprintf("/files/demo-map-%02d.png", i+1)
		}
		_, err := e.ensure("maps", "attachment", fmt.Sprintf("attachment-%03d", i), map[string]any{
			"mapKey":     fmt.Sprintf("demo-map-%s-%02d", e.orgTag, i+1),
			"name":       fmt.Sprintf("Demo Map Layer %02d", i+1),
			"kind":       kind,
			"format":     e.pick([]string{"geojson", "png", "json"}, i),
			"sourceName": fmt.Sprintf("demo-layer-%02d", i+1),
			"data":       data,
			"pointCount": (i%7 + 1),
			"north":      35.85 + float64(i)*0.01,
			"south":      35.60,
			"east":       51.55 + float64(i)*0.01,
			"west":       51.20,
			"color":      e.pick([]string{"#2563eb", "#059669", "#ea580c", "#9333ea"}, i),
			"opacity":    0.7,
			"shape":      e.pick(shapes, i),
			"visible":    i%5 != 0,
			"sequence":   i + 1,
		})
		if err != nil {
			return err
		}
	}
	e.note("seeded demo map attachments")
	return nil
}

func demoBucketKey(i int) string { return fmt.Sprintf("bucket-%03d", i) }
func demoFolderKey(i int) string { return fmt.Sprintf("folder-%03d", i) }
func demoFileKey(i int) string   { return fmt.Sprintf("file-%03d", i) }

func demoBucketName(e *env, i int) string {
	return fmt.Sprintf("demo-%s-%02d", e.orgTag, i+1)
}

func seedStorage(e *env) error {
	buckets := e.count(2)
	bucketIDs := make([]string, 0, buckets)
	bucketNames := make([]string, 0, buckets)
	for i := 0; i < buckets; i++ {
		name := demoBucketName(e, i)
		id, err := e.ensure("storage", "bucket", demoBucketKey(i), map[string]any{
			"name":        name,
			"displayName": fmt.Sprintf("Demo Bucket %02d", i+1),
			"description": "Seeded benchmark storage bucket",
			"isDefault":   i == 0,
		})
		if err != nil {
			return err
		}
		bucketIDs = append(bucketIDs, id)
		bucketNames = append(bucketNames, name)
	}
	folders := e.count(4)
	folderIDs := make([]string, 0, folders)
	folderPaths := make([]string, 0, folders)
	for i := 0; i < folders; i++ {
		bucketIdx := i % len(bucketIDs)
		path := fmt.Sprintf("demo-%s-folder-%02d", e.orgTag, i+1)
		id, err := e.ensure("storage", "folder", demoFolderKey(i), map[string]any{
			"bucketId":    bucketIDs[bucketIdx],
			"bucketName":  bucketNames[bucketIdx],
			"name":        fmt.Sprintf("Demo Folder %02d", i+1),
			"path":        path,
			"description": "Seeded benchmark folder",
		})
		if err != nil {
			return err
		}
		folderIDs = append(folderIDs, id)
		folderPaths = append(folderPaths, path)
	}
	files := e.count(10)
	mimeTypes := []string{"application/pdf", "image/png", "text/csv", "application/json", "text/plain"}
	for i := 0; i < files; i++ {
		bucketIdx := i % len(bucketIDs)
		folderIdx := i % len(folderIDs)
		ext := e.pick([]string{"pdf", "png", "csv", "json", "txt"}, i)
		_, err := e.ensure("storage", "file", demoFileKey(i), map[string]any{
			"key":           fmt.Sprintf("demo/%s/file-%02d.%s", e.orgTag, i+1, ext),
			"bucket":        bucketNames[bucketIdx],
			"folderId":      folderIDs[folderIdx],
			"folderPath":    folderPaths[folderIdx],
			"app":           "demo",
			"name":          fmt.Sprintf("demo-file-%02d.%s", i+1, ext),
			"mimeType":      e.pick(mimeTypes, i),
			"size":          1024 * (i + 1),
			"etag":          fmt.Sprintf("demo-etag-%s-%02d", e.orgTag, i+1),
			"visibility":    e.pick([]string{"private", "public"}, i),
			"metadata":      e.json(map[string]any{"demo": true, "index": i + 1}),
			"ownerApp":      "mines",
			"ownerModel":    "borehole",
			"ownerRecordId": demoBoreholeID(e, i%20),
		})
		if err != nil {
			return err
		}
	}
	e.note("seeded demo storage buckets, folders, and file metadata")
	return nil
}
