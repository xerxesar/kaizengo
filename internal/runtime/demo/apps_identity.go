package demo

import (
	"fmt"
)

var (
	demoFirstNames = []string{
		"Jahan", "Ali", "Sara", "Reza", "Mina", "Omid", "Leila", "Hamed",
		"Neda", "Kaveh", "Parisa", "Arash", "Shirin", "Babak", "Maryam", "Farhad",
		"Golnaz", "Darius", "Yasaman", "Navid", "Roya", "Sohrab", "Tara", "Vahid",
	}
	demoLastNames = []string{
		"Doran", "Rezaei", "Karimi", "Ahmadi", "Hosseini", "Mousavi", "Sadeghi", "Amiri",
		"Rahimi", "Nouri", "Farahani", "Zamani", "Ebrahimi", "Shirazi", "Tehrani", "Kazemi",
		"Naseri", "Jafari", "Moradi", "Ghasemi", "Akbari", "Salehi", "Yousefi", "Rostami",
	}
	demoCompanyNames = []string{
		"Aurora Mining", "Basalt Resources", "Caspian Minerals", "Delta Exploration",
		"Eastern Ore", "Frontier Metals", "Granite Works", "Horizon Energy",
	}
	demoSiteNames = []string{
		"North Pit", "South Pit", "West Ridge", "East Valley", "Central Yard", "River Plant",
		"Highland Camp", "Copper Flat", "Iron Pass", "Quartz Hill", "Silver Creek", "Gold Basin",
	}
	demoProjectNames = []string{
		"Alpha Exploration", "Beta Development", "Gamma Resource", "Delta Feasibility",
		"North Block", "South Extension", "West Drilling", "East Anomaly",
	}
	demoUnitNames = []string{
		"Exploration Division", "Operations Division", "Finance Department", "HSE Department",
		"Information Technology", "Human Resources", "Geology Team", "Drilling Team",
		"Assay Laboratory", "Maintenance Team", "Logistics Team", "Planning Team",
	}
)

func demoUserKey(i int) string    { return fmt.Sprintf("user-%03d", i) }
func demoCompanyKey(i int) string { return fmt.Sprintf("company-%03d", i) }
func demoSiteKey(i int) string    { return fmt.Sprintf("site-%03d", i) }
func demoProjectKey(i int) string { return fmt.Sprintf("project-%03d", i) }
func demoOrgUnitKey(i int) string { return fmt.Sprintf("org-unit-%03d", i) }
func demoUserID(e *env, i int) string {
	if e.count(8) == 0 {
		return ""
	}
	return e.id("identity", "user", demoUserKey(i%e.count(8)))
}

func seedIdentity(e *env) error {
	// Organization units (departments + teams under the first department).
	unitCount := e.count(4)
	unitIDs := make([]string, 0, unitCount)
	for i := 0; i < unitCount; i++ {
		parentID := ""
		// Keep existing two tiers; teams reference a root department while still
		// using the single org_unit model.
		typeName := "department"
		if i >= 2 {
			typeName = "team"
			if len(unitIDs) > 0 {
				parentID = unitIDs[0]
			}
		}
		fields := map[string]any{
			"name": e.pick(demoUnitNames, i) + " " + e.seq(i),
			"type": typeName,
		}
		if parentID != "" {
			fields["parentId"] = parentID
		}
		id, err := e.ensure("identity", "org_unit", demoOrgUnitKey(i), fields)
		if err != nil {
			return err
		}
		unitIDs = append(unitIDs, id)
	}

	// Companies.
	companyCount := e.count(4)
	companyIDs := make([]string, 0, companyCount)
	for i := 0; i < companyCount; i++ {
		name := fmt.Sprintf("Demo %s %s", e.pick(demoCompanyNames, i), e.seq(i))
		slug := fmt.Sprintf("demo-%s-co-%02d", e.orgTag, i+1)
		id, err := e.ensure("identity", "company", demoCompanyKey(i), map[string]any{
			"name":  name,
			"slug":  slug,
			"color": e.pick([]string{"#2563eb", "#059669", "#d97706", "#9333ea", "#db2777"}, i),
		})
		if err != nil {
			return err
		}
		companyIDs = append(companyIDs, id)
	}

	// Sites.
	siteCount := e.count(6)
	siteIDs := make([]string, 0, siteCount)
	siteTypes := []string{"field", "plant", "warehouse", "office", "field", "other"}
	for i := 0; i < siteCount; i++ {
		companyID := companyIDs[i%len(companyIDs)]
		name := fmt.Sprintf("Demo %s %s", e.pick(demoSiteNames, i), e.seq(i))
		id, err := e.ensure("identity", "site", demoSiteKey(i), map[string]any{
			"name":      name,
			"type":      e.pick(siteTypes, i),
			"companyId": companyID,
			"address":   fmt.Sprintf("Demo block %d, sector %d", i+1, (i%4)+1),
			"color":     e.pick([]string{"#059669", "#0ea5e9", "#f59e0b", "#64748b"}, i),
		})
		if err != nil {
			return err
		}
		siteIDs = append(siteIDs, id)
	}

	// Projects.
	projectCount := e.count(6)
	projectStatuses := []string{"active", "active", "planned", "on_hold", "done", "cancelled"}
	for i := 0; i < projectCount; i++ {
		companyID := companyIDs[i%len(companyIDs)]
		code := fmt.Sprintf("DEMO-%s-PRJ-%04d", e.orgTag, i+1)
		siteRefs := []string{siteIDs[i%len(siteIDs)]}
		if len(siteIDs) > 1 {
			siteRefs = append(siteRefs, siteIDs[(i+1)%len(siteIDs)])
		}
		_, err := e.ensure("identity", "project", demoProjectKey(i), map[string]any{
			"name":      fmt.Sprintf("Demo %s %s", e.pick(demoProjectNames, i), e.seq(i)),
			"code":      code,
			"status":    e.pick(projectStatuses, i),
			"companyId": companyID,
			"siteIds":   siteRefs,
			"color":     e.pick([]string{"#7c3aed", "#0ea5e9", "#f97316", "#14b8a6"}, i),
		})
		if err != nil {
			return err
		}
	}

	// Users.
	userCount := e.count(8)
	userStatuses := []string{"active", "active", "active", "active", "invited", "suspended"}
	userIDs := make([]string, 0, userCount)
	for i := 0; i < userCount; i++ {
		first := e.pick(demoFirstNames, i*3+1)
		last := e.pick(demoLastNames, i*5+2)
		email := fmt.Sprintf("demo.user%s@acme.example", e.seq(i))
		id, err := e.ensure("identity", "user", demoUserKey(i), map[string]any{
			"name":   first + " " + last,
			"email":  email,
			"status": e.pick(userStatuses, i),
		})
		if err != nil {
			return err
		}
		userIDs = append(userIDs, id)
	}

	// Memberships: each demo user belongs to a team/department.
	membershipCount := e.count(16)
	for i := 0; i < membershipCount; i++ {
		userID := userIDs[i%len(userIDs)]
		unitID := unitIDs[i%len(unitIDs)]
		role := e.pick([]string{"member", "holder", "lead"}, i)
		_, err := e.ensure("identity", "membership", fmt.Sprintf("membership-%03d", i), map[string]any{
			"userId":        userID,
			"orgUnitId":     unitID,
			"role":          role,
			"effectiveFrom": e.datetime(i),
			"effectiveTo":   e.datetime(i + 365),
		})
		if err != nil {
			return err
		}
	}
	e.note("seeded demo org units, companies, sites, projects, users, memberships")
	return nil
}
