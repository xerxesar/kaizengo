package demo

import "fmt"

const demoFormDefinition = `{"pages":[{"name":"page1","elements":[{"type":"text","name":"company","title":"Company"},{"type":"comment","name":"notes","title":"Notes"}]}]}`

func demoFormKey(i int) string { return fmt.Sprintf("form-%03d", i) }

func seedForms(e *env) error {
	forms := e.count(3)
	formIDs := make([]string, 0, forms)
	kinds := []string{"website", "service", "custom"}
	titles := []string{"Demo Website Intake", "Demo Service Request", "Demo Custom Survey"}
	for i := 0; i < forms; i++ {
		id, err := e.ensure("forms", "question_form", demoFormKey(i), map[string]any{
			"name":        fmt.Sprintf("demo-%s-form-%02d", e.orgTag, i+1),
			"title":       fmt.Sprintf("%s %02d", e.pick(titles, i), i+1),
			"kind":        e.pick(kinds, i),
			"description": "Seeded demo form for assistant benchmarking",
			"currency":    e.pick([]string{"IRR", "USD"}, i),
			"active":      i%4 != 3,
			"definition":  demoFormDefinition,
		})
		if err != nil {
			return err
		}
		formIDs = append(formIDs, id)
	}

	responses := e.count(20)
	statuses := []string{"draft", "sent", "answered", "approved", "rejected"}
	companies := []string{"Acme Mining", "BlueRock Ltd", "Caspian Metals", "Delta Works", "Eastern Minerals"}
	for i := 0; i < responses; i++ {
		formID := formIDs[i%len(formIDs)]
		status := e.pick(statuses, i)
		fields := map[string]any{
			"formId":          formID,
			"title":           fmt.Sprintf("Demo Response %02d — %s", i+1, e.pick(companies, i)),
			"customerCompany": e.pick(companies, i),
			"customerName":    fmt.Sprintf("%s %s", e.pick(demoFirstNames, i), e.pick(demoLastNames, i)),
			"customerPhone":   fmt.Sprintf("+98-912-555-%04d", i+1),
			"customerEmail":   fmt.Sprintf("customer%02d@example.test", i+1),
			"customerNote":    fmt.Sprintf("Demo submission note %02d for benchmark response review.", i+1),
			"status":          status,
			"total":           1000 + (i%20)*500,
			"answers":         e.json(map[string]any{"company": e.pick(companies, i), "notes": fmt.Sprintf("Demo customer answer %02d", i+1)}),
			"calculations":    e.json(map[string]any{"price_est": 1000 + (i%20)*500}),
		}
		if status == "approved" {
			fields["approvedAt"] = e.datetime(i)
		}
		if _, err := e.ensure("forms", "response", fmt.Sprintf("response-%03d", i), fields); err != nil {
			return err
		}
	}

	assets := e.count(3)
	for i := 0; i < assets; i++ {
		_, err := e.ensure("forms", "form_asset", fmt.Sprintf("asset-%03d", i), map[string]any{
			"formId":   formIDs[i%len(formIDs)],
			"fileName": fmt.Sprintf("demo-form-asset-%02d.png", i+1),
			"mimeType": "image/png",
			"size":     2048 + i*128,
			"fileId":   e.id("storage", "file", demoFileKey(i)),
			"content":  "ZGVtbyBhc3NldA==",
		})
		if err != nil {
			return err
		}
	}
	e.note("seeded demo question forms, responses, and assets")
	return nil
}

func demoWebsiteSiteKey(i int) string        { return fmt.Sprintf("site-%03d", i) }
func demoWebsiteCategoryKey(i int) string    { return fmt.Sprintf("category-%03d", i) }
func demoWebsiteTagKey(i int) string         { return fmt.Sprintf("tag-%03d", i) }
func demoWebsiteContentTypeKey(i int) string { return fmt.Sprintf("content-type-%03d", i) }
func demoWebsiteEntryKey(i int) string       { return fmt.Sprintf("entry-%03d", i) }
func demoWebsitePageKey(i int) string        { return fmt.Sprintf("page-%03d", i) }

func demoPublishedContentKey(i int) string { return fmt.Sprintf("published-%03d", i) }
func seedWebsite(e *env) error {
	sites := e.count(1)
	siteIDs := make([]string, 0, sites)
	siteTitles := []string{
		"Demo Mining Journal", "Demo Operations Handbook", "Demo Supplier Portal",
		"Demo Geology Notes", "Demo ESG Report",
	}
	for i := 0; i < sites; i++ {
		slug := fmt.Sprintf("demo-%s-site-%02d", e.orgTag, i+1)
		id, err := e.ensure("website", "site", demoWebsiteSiteKey(i), map[string]any{
			"name":          fmt.Sprintf("Demo Website %02d", i+1),
			"slug":          slug,
			"domain":        fmt.Sprintf("%s.demo.example.test", slug),
			"rootMode":      false,
			"title":         e.pick(siteTitles, i),
			"description":   "Seeded demo website for content and publishing benchmarks",
			"defaultLocale": "en",
			"locales":       e.json([]string{"en"}),
			"active":        true,
			"devMode":       false,
			"theme":         e.json(map[string]any{"primaryColor": "#2563eb"}),
			"seoDefaults":   e.json(map[string]any{"titleTemplate": "%s | Demo Site"}),
		})
		if err != nil {
			return err
		}
		siteIDs = append(siteIDs, id)
	}

	categoryIDs := make([][]string, len(siteIDs))
	tagIDs := make([][]string, len(siteIDs))
	for s, siteID := range siteIDs {
		cats := []string{"News", "Guides", "Engineering"}
		for c, name := range cats {
			key := fmt.Sprintf("category-%03d-%03d", s, c)
			id, err := e.ensure("website", "category", key, map[string]any{
				"siteId":      siteID,
				"name":        name,
				"slug":        fmt.Sprintf("%s-%02d", toSlug(name), c+1),
				"description": "Demo category " + name,
				"sortOrder":   c,
				"active":      true,
			})
			if err != nil {
				return err
			}
			categoryIDs[s] = append(categoryIDs[s], id)
		}
		tags := []string{"Drilling", "Geology", "Safety", "Logistics"}
		for t, name := range tags {
			key := fmt.Sprintf("tag-%03d-%03d", s, t)
			id, err := e.ensure("website", "tag", key, map[string]any{
				"siteId": siteID,
				"name":   name,
				"slug":   fmt.Sprintf("%s-%02d", toSlug(name), t+1),
				"active": true,
			})
			if err != nil {
				return err
			}
			tagIDs[s] = append(tagIDs[s], id)
		}
	}

	typeDefs := []struct{ name, title string }{
		{"article", "Article"},
		{"case_study", "Case Study"},
		{"news", "News"},
	}
	contentTypes := make([]string, 0, len(typeDefs))
	for i, def := range typeDefs {
		id, err := e.ensure("website", "content_type", demoWebsiteContentTypeKey(i), map[string]any{
			"name":        fmt.Sprintf("demo_%s_%s", def.name, e.orgTag),
			"title":       def.title,
			"description": "Seeded content type " + def.title,
			"schema":      e.json(map[string]any{"fields": []map[string]any{{"name": "body", "type": "richtext"}}}),
			"active":      true,
		})
		if err != nil {
			return err
		}
		contentTypes = append(contentTypes, id)
	}

	entryTitles := []string{
		"Exploration Update", "Drilling Campaign Summary", "Geology Field Notes",
		"Safety Bulletin", "Supply Chain Report", "Processing Plant Upgrade",
		"Assay Quality Review", "Community Engagement", "Environmental Monitoring",
		"Annual Production Outlook",
	}
	entryIDs := make([]string, 0, e.count(20))
	statuses := []string{"draft", "in_review", "approved", "scheduled", "published", "archived"}
	for i := 0; i < e.count(20); i++ {
		siteIdx := i % len(siteIDs)
		status := e.pick(statuses, i)
		fields := map[string]any{
			"siteId":      siteIDs[siteIdx],
			"typeId":      contentTypes[i%len(contentTypes)],
			"locale":      "en",
			"slug":        fmt.Sprintf("demo-entry-%s-%02d", e.orgTag, i+1),
			"title":       fmt.Sprintf("Demo %s %02d", e.pick(entryTitles, i), i+1),
			"excerpt":     fmt.Sprintf("Seeded article excerpt %02d covering mining operations.", i+1),
			"data":        e.json(map[string]any{"body": map[string]any{"html": fmt.Sprintf("<p>Demo article body %02d.</p>", i+1)}}),
			"seo":         e.json(map[string]any{"title": fmt.Sprintf("Demo Entry %02d", i+1)}),
			"coverImage":  fmt.Sprintf("/files/demo-cover-%02d.jpg", (i%10)+1),
			"featured":    i%5 == 0,
			"status":      status,
			"categoryIds": []string{categoryIDs[siteIdx][i%len(categoryIDs[siteIdx])]},
			"tagIds":      []string{tagIDs[siteIdx][i%len(tagIDs[siteIdx])]},
		}
		if status == "scheduled" || status == "published" || status == "archived" {
			fields["publishAt"] = e.datetime(i)
		}
		if status == "published" || status == "archived" {
			fields["publishedAt"] = e.datetime(i - 1)
		}
		id, err := e.ensure("website", "content_entry", demoWebsiteEntryKey(i), fields)
		if err != nil {
			return err
		}
		entryIDs = append(entryIDs, id)
	}

	pageTitles := []string{"Home", "About", "Services", "Projects", "News", "Contact", "Careers", "Gallery", "Team", "FAQ"}
	pageIDs := make([]string, 0, e.count(10))
	for i := 0; i < e.count(10); i++ {
		siteIdx := i % len(siteIDs)
		status := e.pick(statuses, i+1)
		fields := map[string]any{
			"siteId":    siteIDs[siteIdx],
			"title":     fmt.Sprintf("Demo %s Page %02d", e.pick(pageTitles, i), i+1),
			"slug":      fmt.Sprintf("demo-page-%s-%02d", e.orgTag, i+1),
			"locale":    "en",
			"layout":    e.json(map[string]any{"schemaVersion": 1, "content": []map[string]any{{"type": "Hero", "props": map[string]any{"title": e.pick(pageTitles, i)}}}}),
			"excerpt":   fmt.Sprintf("Seeded demo page %02d.", i+1),
			"seo":       e.json(map[string]any{"title": e.pick(pageTitles, i)}),
			"status":    status,
			"showInNav": i%3 != 0,
			"sortOrder": i,
			"ssr":       i%4 == 0,
		}
		if status == "published" || status == "archived" {
			fields["publishedAt"] = e.datetime(i)
		}
		id, err := e.ensure("website", "page", demoWebsitePageKey(i), fields)
		if err != nil {
			return err
		}
		pageIDs = append(pageIDs, id)
	}

	for i := 0; i < e.count(15); i++ {
		isPage := i%2 == 0
		siteIdx := i % len(siteIDs)
		sourceID := ""
		kind := "entry"
		title := ""
		if isPage {
			kind = "page"
			sourceID = pageIDs[i%len(pageIDs)]
			title = fmt.Sprintf("Demo Page Snapshot %02d", i+1)
		} else {
			sourceID = entryIDs[i%len(entryIDs)]
			title = fmt.Sprintf("Demo Entry Snapshot %02d", i+1)
		}
		_, err := e.ensure("website", "published_content", demoPublishedContentKey(i), map[string]any{
			"siteId":        siteIDs[siteIdx],
			"kind":          kind,
			"sourceId":      sourceID,
			"locale":        "en",
			"translationId": sourceID,
			"path":          fmt.Sprintf("/demo/%s/%02d", kind, i+1),
			"title":         title,
			"excerpt":       "Seeded published content excerpt",
			"body":          e.json(map[string]any{"html": fmt.Sprintf("<p>Published demo content %02d.</p>", i+1)}),
			"seo":           e.json(map[string]any{"title": title}),
			"authorName":    "Demo Author",
			"categories":    e.json([]string{"News"}),
			"tags":          e.json([]string{"Drilling"}),
			"featured":      i%4 == 0,
			"showInNav":     isPage && i%3 == 0,
			"sortOrder":     i,
			"ssr":           false,
			"version":       1,
			"publishedBy":   e.userID,
			"publishedAt":   e.datetime(i),
			"active":        true,
		})
		if err != nil {
			return err
		}
	}

	for i := 0; i < e.count(4); i++ {
		siteIdx := i % len(siteIDs)
		statusCode := 301
		if i%2 == 1 {
			statusCode = 302
		}
		_, err := e.ensure("website", "redirect", fmt.Sprintf("redirect-%03d", i), map[string]any{
			"siteId":     siteIDs[siteIdx],
			"fromPath":   fmt.Sprintf("/old-demo-%02d", i+1),
			"toPath":     fmt.Sprintf("/demo/page/%02d", i+1),
			"statusCode": statusCode,
			"active":     true,
		})
		if err != nil {
			return err
		}
	}
	e.note("seeded demo websites, taxonomy, content entries, pages, published content, and redirects")
	return nil
}

func toSlug(value string) string {
	out := make([]rune, 0, len(value))
	for _, r := range value {
		switch {
		case r >= 'a' && r <= 'z':
			out = append(out, r)
		case r >= 'A' && r <= 'Z':
			out = append(out, r+('a'-'A'))
		case r >= '0' && r <= '9':
			out = append(out, r)
		default:
			out = append(out, '-')
		}
	}
	return string(out)
}
