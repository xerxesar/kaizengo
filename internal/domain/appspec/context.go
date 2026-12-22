package appspec

import (
	"fmt"
	"strings"
)

// Default context fields every model carries unless disabled via
// `context: {disable: [...]}` in app.yaml:
//
//	createdAt     builtin column (always stored; see below)
//	modifiedAt    alias of the builtin updated_at column
//	organization  alias of the builtin orgId column (the tenant id)
//	company       injected companyId column
//	project       injected projectId column
//	site          injected siteId column
//
// createdAt/organization are backed by the engine's builtin columns, so
// disabling them only hides the GraphQL alias; the columns themselves stay
// (every table needs org_id + timestamps for tenancy). modifiedAt disable
// hides the alias for updatedAt. company/project/site are real injected
// fields and are fully removed when disabled.
var ContextFieldNames = []string{"createdAt", "modifiedAt", "organization", "company", "project", "site"}

// InjectedContextFields maps a context name to the stored field it injects.
var InjectedContextFields = map[string]string{
	"company": "companyId",
	"project": "projectId",
	"site":    "siteId",
}

// CanonicalContextName normalizes aliases (orgId→organization, updatedAt→modifiedAt).
func CanonicalContextName(name string) string {
	switch strings.TrimSpace(name) {
	case "org", "orgId", "organizationId":
		return "organization"
	case "updatedAt":
		return "modifiedAt"
	default:
		return strings.TrimSpace(name)
	}
}

// ContextDisabled reports whether a default context field is disabled on the model.
func (m ModelSpec) ContextDisabled(name string) bool {
	want := CanonicalContextName(name)
	for _, d := range m.Context.Disable {
		if CanonicalContextName(d) == want {
			return true
		}
	}
	return false
}

// HasContextField reports whether the model carries the named context field
// (injected field present, or builtin-backed and not disabled).
func (m ModelSpec) HasContextField(name string) bool {
	if m.ContextDisabled(name) {
		return false
	}
	if field, injected := InjectedContextFields[CanonicalContextName(name)]; injected {
		_, ok := fieldByName(m, field)
		return ok
	}
	return true
}

func fieldByName(m ModelSpec, name string) (FieldSpec, bool) {
	for _, f := range m.Fields {
		if f.Name == name {
			return f, true
		}
	}
	return FieldSpec{}, false
}

// applyContextDefaults injects companyId/projectId/siteId (indexed plain
// strings) when enabled and not already declared — apps that declare proper
// many2one relations for them keep their own declaration. Validation of the
// org→company→site/project hierarchy itself lives in app hooks, so the
// injected columns carry no FK and never fail on apps without those models.
func (m *ModelSpec) applyContextDefaults() {
	if m.Virtual {
		// Virtual models are code-backed (RegisterModel): no table, no injected columns.
		return
	}
	for ctxName, fieldName := range InjectedContextFields {
		if m.ContextDisabled(ctxName) {
			continue
		}
		if _, ok := fieldByName(*m, fieldName); ok {
			continue
		}
		// Also accept a declaration under the bare context name (company:).
		if _, ok := fieldByName(*m, ctxName); ok {
			continue
		}
		m.Fields = append(m.Fields, FieldSpec{
			Name: fieldName, Type: TypeString, Indexed: true,
		})
	}
}

// ValidateContext checks disable names are known context fields.
func (m ModelSpec) ValidateContext() error {
	for _, d := range m.Context.Disable {
		name := CanonicalContextName(d)
		ok := false
		for _, n := range ContextFieldNames {
			if n == name {
				ok = true
				break
			}
		}
		if !ok {
			return fmt.Errorf("model %s: unknown context field %q (want one of %s)", m.Name, d, strings.Join(ContextFieldNames, ", "))
		}
	}
	return nil
}
