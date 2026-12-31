package demo

import "fmt"

func demoRoleKey(i int) string { return fmt.Sprintf("role-%03d", i) }
func demoRoleID(e *env, i int) string {
	return e.id("permissions", "role", demoRoleKey(i))
}

func seedPermissions(e *env) error {
	roleDefs := []struct{ name, label string }{
		{"demo_geologist", "Demo Geologist"},
		{"demo_driller", "Demo Driller"},
		{"demo_buyer", "Demo Buyer"},
		{"demo_reviewer", "Demo Reviewer"},
		{"demo_viewer", "Demo Viewer"},
	}
	roleIDs := make([]string, 0, len(roleDefs))
	for i, def := range roleDefs {
		id, err := e.ensure("permissions", "role", demoRoleKey(i), map[string]any{
			"name":        def.name,
			"label":       def.label,
			"description": "Demo benchmark role for " + def.label,
			"active":      true,
		})
		if err != nil {
			return err
		}
		roleIDs = append(roleIDs, id)
	}

	userCount := e.count(8)
	assignments := e.count(16)
	for i := 0; i < assignments; i++ {
		userID := demoUserID(e, i%userCount)
		roleID := roleIDs[i%len(roleIDs)]
		_, err := e.ensure("permissions", "user_role", fmt.Sprintf("user-role-%03d", i), map[string]any{
			"userId": userID,
			"roleId": roleID,
		})
		if err != nil {
			return err
		}
	}

	aclCount := e.count(2)
	resources := []string{"mines.boreholes", "mines.samples", "procure.purchaseRequests", "website.pages"}
	for i := 0; i < aclCount; i++ {
		roleID := roleIDs[i%len(roleIDs)]
		_, err := e.ensure("permissions", "acl_entry", fmt.Sprintf("acl-%03d", i), map[string]any{
			"name":     fmt.Sprintf("demo_acl_%s_%02d", e.orgTag, i+1),
			"roleId":   roleID,
			"effect":   "allow",
			"resource": resources[i%len(resources)],
			"kind":     "query",
			"actions":  e.json([]string{"read"}),
			"fields":   e.json("*"),
			"domain":   "[]",
			"priority": 100,
			"active":   true,
		})
		if err != nil {
			return err
		}
	}
	e.note("seeded demo roles, user role assignments, and ACL entries")
	return nil
}
